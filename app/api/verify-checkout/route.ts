import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { resolveUserFromRequest } from '@/lib/entitlement-server'
import { getSubscriptionPeriodEndDate } from '@/lib/stripe-shape'

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    if (!supabase) return NextResponse.json({ error: 'Service unavailable' }, { status: 503 })
    const user = await resolveUserFromRequest(request, supabase)
    if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    const { sessionId } = await request.json().catch(() => ({}))
    if (typeof sessionId !== 'string' || !sessionId.startsWith('cs_') || sessionId.length > 255) {
      return NextResponse.json({ error: 'Invalid checkout session' }, { status: 400 })
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] })
    if (session.client_reference_id !== user.id || (session.metadata?.supabase_user_id && session.metadata.supabase_user_id !== user.id)) {
      return NextResponse.json({ error: 'Checkout session not found' }, { status: 404 })
    }
    const sub = session.subscription
    const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
    if (session.mode !== 'subscription' || session.status !== 'complete' ||
      !['paid', 'no_payment_required'].includes(session.payment_status) ||
      !sub || typeof sub === 'string' || !customerId ||
      (typeof sub.customer === 'string' ? sub.customer : sub.customer.id) !== customerId ||
      (sub.metadata.supabase_user_id && sub.metadata.supabase_user_id !== user.id) ||
      !['active', 'trialing'].includes(sub.status)) {
      return NextResponse.json({ success: false, error: 'Subscription is not ready' }, { status: 409 })
    }
    const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null
    const periodEnd = getSubscriptionPeriodEndDate(sub)?.toISOString() ?? null
    if (sub.status === 'trialing' && (!trialEnd || Date.parse(trialEnd) <= Date.now())) {
      return NextResponse.json({ success: false, error: 'Subscription is not ready' }, { status: 409 })
    }
    const admin = getSupabaseAdmin()
    const { error } = await admin.from('profiles').upsert({
      id: user.id,
      ...(user.email ? { email: user.email.toLowerCase() } : {}),
      plan: 'pro',
      subscription_status: sub.status,
      trial_active: sub.status === 'trialing',
      trial_end: trialEnd,
      current_period_end: periodEnd,
      stripe_customer_id: customerId,
      stripe_subscription_id: sub.id,
      has_used_trial: true,
      cancel_at_period_end: sub.cancel_at_period_end,
    }, { onConflict: 'id' })
    if (error) throw error
    return NextResponse.json({
      success: true,
      profile: { email: user.email ?? '' },
      subscription: { status: sub.status, trialEnd },
    })
  } catch {
    console.error('[verify-checkout] Verification failed')
    return NextResponse.json({ error: 'Unable to verify checkout' }, { status: 500 })
  }
}
