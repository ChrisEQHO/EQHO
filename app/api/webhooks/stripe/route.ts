import { isAuditQA } from '@/lib/qa-environment'
import { getProtectedEnv } from '@/lib/qa-server-env'
import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ANALYTICS_EVENTS } from '@/lib/analytics/events'
import type { SupabaseClient } from '@supabase/supabase-js'
import type Stripe from 'stripe'
import { getInvoiceSubscriptionId, getSubscriptionPeriodEndDate } from '@/lib/stripe-shape'

// Lazy module-scope binding. The real client is created on first property
// access (at request time) rather than at module load, so `next build` never
// runs `createClient(...)` during "Collecting page data". All handlers below
// keep using `supabaseAdmin.from(...)` unchanged.
const supabaseAdmin = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getSupabaseAdmin() as unknown as Record<string | symbol, unknown>
    const value = client[prop]
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(client) : value
  },
})

// Per-profile idempotency. Stripe retries deliver the same event id more than
// once and events can arrive out of order; we store the last handled event id on
// the profile and skip a re-delivery of that exact event. Returns true when the
// event has already been applied to this profile and should be ignored.
async function isDuplicateEvent(profileId: string, eventId: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from('profiles')
    .select('last_stripe_event_id')
    .eq('id', profileId)
    .maybeSingle()
  if (data?.last_stripe_event_id === eventId) {
    console.log('[WEBHOOK] Duplicate event, skipping:', eventId, 'for profile:', profileId)
    return true
  }
  return false
}

export async function POST(request: NextRequest) {
  console.log('[WEBHOOK] ========== STRIPE WEBHOOK RECEIVED ==========')
  
  const body = await request.text()
  const signature = request.headers.get('stripe-signature')

  console.log('[WEBHOOK] Has signature:', !!signature)
  console.log('[WEBHOOK] Has STRIPE_WEBHOOK_SECRET:', !!getProtectedEnv('STRIPE_WEBHOOK_SECRET'))
  console.log('[WEBHOOK] Body length:', body.length)

  if (!signature) {
    console.error('[WEBHOOK] ERROR: Missing stripe-signature header')
    return NextResponse.json({ error: 'Missing signature' }, { status: 400 })
  }

  let event: Stripe.Event

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      getProtectedEnv('STRIPE_WEBHOOK_SECRET')!
    )
    console.log('[WEBHOOK] Signature verified successfully')
  } catch (err) {
    console.error('[WEBHOOK] ERROR: Signature verification failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  if (isAuditQA() && event.livemode) return NextResponse.json({ error: 'Live events are not accepted in QA' }, { status: 400 })

  console.log('[WEBHOOK] Event type:', event.type)
  console.log('[WEBHOOK] Event id:', event.id)
  console.log('[WEBHOOK] Event livemode:', event.livemode)

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, event.id)
        break
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription
        const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
        await syncLinkedSubscription(subscription.id, customerId, event.id)
        break
      }
      case 'invoice.paid':
      case 'invoice.payment_succeeded':
      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice
        const subscriptionId = getInvoiceSubscriptionId(invoice)
        const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id
        // A one-off invoice must never change a player's subscription.
        if (subscriptionId && customerId) await syncLinkedSubscription(subscriptionId, customerId, event.id)
        break
      }
      default:
        console.log(`[WEBHOOK] Unhandled event type: ${event.type}`)
    }

    console.log('[WEBHOOK] Handler completed successfully')
    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[WEBHOOK] ERROR: Handler failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 })
  }
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session, eventId: string) {
  console.log('[WEBHOOK] ========== CHECKOUT.SESSION.COMPLETED ==========')
  console.log('[WEBHOOK] WEBHOOK_RECEIVED: checkout.session.completed')
  console.log('[WEBHOOK] session.id:', session.id)

  // EQHO Music licence purchases (Phase 1: inert). The checkout route does not
  // create live sessions yet, so this branch should never fire in practice. It
  // exists so that when Phase 2 is enabled the webhook already recognises the
  // event kind and safely no-ops instead of misrouting it into the store
  // subscription/profile logic. It intentionally writes nothing — there is no
  // music purchase table in Phase 1 (see docs/eqho-music-architecture.md).
  if (session.metadata?.kind === 'music_licence_purchase') {
    console.log('[WEBHOOK] music_licence_purchase received (Phase 1 no-op). session:', session.id)
    return
  }

  // À-la-carte music-store purchases are one-off payments, not subscriptions.
  // Route them to the dedicated handler and skip the subscription/profile logic.
  if (session.mode === 'payment' || session.metadata?.kind === 'store_track_purchase') {
    await handleStorePurchaseCompleted(session)
    return
  }
  if (session.mode !== 'subscription') return
  if (session.status !== 'complete' || !['paid', 'no_payment_required'].includes(session.payment_status)) return
  const userId = session.client_reference_id || session.metadata?.supabase_user_id
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
  if (!userId || !customerId || !subscriptionId ||
    (session.metadata?.supabase_user_id && session.metadata.supabase_user_id !== userId)) {
    throw new Error('Subscription checkout has no verified account mapping')
  }
  if (await isDuplicateEvent(userId, eventId)) return
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  if ((typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id) !== customerId ||
    (subscription.metadata.supabase_user_id && subscription.metadata.supabase_user_id !== userId)) {
    throw new Error('Subscription checkout account mismatch')
  }
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.getUserById(userId)
  if (authError || !authData.user) throw new Error('Checkout account unavailable')
  const isPro = ['trialing', 'active'].includes(subscription.status)
  const { error } = await supabaseAdmin.from('profiles').upsert({
    id: userId,
    email: authData.user.email?.toLowerCase(),
    plan: isPro ? 'pro' : 'none',
    subscription_status: subscription.status,
    trial_active: subscription.status === 'trialing',
    trial_start: subscription.trial_start ? new Date(subscription.trial_start * 1000).toISOString() : null,
    trial_end: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
    ...(isPro || subscription.trial_start ? { has_used_trial: true } : {}),
    stripe_customer_id: customerId,
    stripe_subscription_id: subscriptionId,
    current_period_end: getSubscriptionPeriodEndDate(subscription)?.toISOString() ?? null,
    cancel_at_period_end: subscription.cancel_at_period_end,
    last_stripe_event_id: eventId,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' })
  if (error) throw error
}

async function handleStorePurchaseCompleted(session: Stripe.Checkout.Session) {
  console.log('[WEBHOOK] ========== STORE PURCHASE COMPLETED ==========')
  const purchaseId = session.metadata?.purchase_id
  const userId = session.metadata?.supabase_user_id || session.client_reference_id
  const trackId = session.metadata?.track_id
  const paymentIntentId =
    typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null
  const amountCents = session.amount_total ?? undefined

  console.log('[WEBHOOK] store purchase:', { purchaseId, userId, trackId, paymentIntentId, amountCents })

  if (!userId || !trackId) {
    console.error('[WEBHOOK] ERROR: store purchase missing userId/trackId; cannot grant.')
    return
  }

  // Only a paid session grants access. (payment_status is 'paid' for completed card payments.)
  if (session.payment_status && session.payment_status !== 'paid') {
    console.log('[WEBHOOK] store purchase not paid yet, payment_status:', session.payment_status)
    return
  }

  const completion = {
    status: 'completed' as const,
    stripe_payment_intent_id: paymentIntentId,
    stripe_checkout_session_id: session.id,
    ...(amountCents != null ? { amount_cents: amountCents } : {}),
    updated_at: new Date().toISOString(),
  }

  // Prefer updating the exact pending row we created; fall back to (user, track).
  let updatedOk = false
  if (purchaseId) {
    const { data, error } = await supabaseAdmin
      .from('store_purchases')
      .update(completion)
      .eq('id', purchaseId)
      .select('id')
    if (error) {
      console.error('[WEBHOOK] ERROR completing purchase by id:', error.message)
    } else if (data && data.length > 0) {
      updatedOk = true
      console.log('[WEBHOOK] SUCCESS: purchase completed by id:', purchaseId)
    }
  }

  if (!updatedOk) {
    // Fallback: complete the latest pending row for this user+track.
    const { data: pending } = await supabaseAdmin
      .from('store_purchases')
      .select('id')
      .eq('user_id', userId)
      .eq('track_id', trackId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (pending?.id) {
      const { error } = await supabaseAdmin.from('store_purchases').update(completion).eq('id', pending.id)
      if (error) {
        // A unique-violation here means a completed row already exists → already granted.
        console.log('[WEBHOOK] purchase completion fallback note:', error.message)
      } else {
        console.log('[WEBHOOK] SUCCESS: purchase completed via fallback for user/track')
      }
    } else {
      // No pending row (e.g. row lost) — insert a completed grant directly so the
      // paying user is never left without access.
      const { error } = await supabaseAdmin.from('store_purchases').insert({
        user_id: userId,
        track_id: trackId,
        ...completion,
        amount_cents: amountCents ?? 0,
        currency: (session.currency || 'gbp').toLowerCase(),
      })
      if (error) {
        console.log('[WEBHOOK] purchase insert-grant note (may already exist):', error.message)
      } else {
        console.log('[WEBHOOK] SUCCESS: inserted completed grant for user/track')
      }
    }
  }

  console.log('[WEBHOOK] ========== STORE PURCHASE HANDLER COMPLETE ==========')
}

// Lifecycle notifications can arrive late, duplicated or out of order. Only
// update the exact currently linked subscription, using Stripe's current state
// instead of the event snapshot. A concurrent profile write forces a retry.
async function syncLinkedSubscription(subscriptionId: string, customerId: string, eventId: string) {
  const { data: profile, error: fetchError } = await supabaseAdmin
    .from('profiles')
    .select('id, subscription_status, updated_at, last_stripe_event_id')
    .eq('stripe_subscription_id', subscriptionId)
    .eq('stripe_customer_id', customerId)
    .maybeSingle()
  if (fetchError) throw fetchError
  // A creation event may arrive before checkout completes, or a cancellation
  // may refer to an old subscription. Checkout establishes the account link.
  if (!profile || profile.last_stripe_event_id === eventId) return

  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  const actualCustomer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  if (actualCustomer !== customerId ||
      (subscription.metadata.supabase_user_id && subscription.metadata.supabase_user_id !== profile.id)) {
    throw new Error('Subscription lifecycle account mismatch')
  }

  const isPro = subscription.status === 'active' || subscription.status === 'trialing'
  const change = {
    plan: isPro ? 'pro' : 'none',
    subscription_status: subscription.status,
    trial_active: subscription.status === 'trialing',
    trial_start: subscription.trial_start ? new Date(subscription.trial_start * 1000).toISOString() : null,
    trial_end: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
    ...(isPro || subscription.trial_start ? { has_used_trial: true } : {}),
    current_period_end: getSubscriptionPeriodEndDate(subscription)?.toISOString() ?? null,
    cancel_at_period_end: subscription.cancel_at_period_end,
    last_stripe_event_id: eventId,
    updated_at: new Date().toISOString(),
  }
  let update = supabaseAdmin.from('profiles').update(change)
    .eq('id', profile.id)
    .eq('stripe_subscription_id', subscriptionId)
    .eq('stripe_customer_id', customerId)
  update = profile.updated_at == null ? update.is('updated_at', null) : update.eq('updated_at', profile.updated_at)
  update = profile.last_stripe_event_id == null ? update.is('last_stripe_event_id', null) : update.eq('last_stripe_event_id', profile.last_stripe_event_id)
  const { data, error } = await update.select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Subscription profile changed during sync; retry event')

  if (profile.subscription_status !== subscription.status) {
    if (isPro) await captureServer(profile.id, ANALYTICS_EVENTS.subscription_started, { plan: 'pro', reason: subscription.status })
    else if (subscription.status === 'canceled') await captureServer(profile.id, ANALYTICS_EVENTS.subscription_cancelled, { plan: 'pro' })
  }
}

