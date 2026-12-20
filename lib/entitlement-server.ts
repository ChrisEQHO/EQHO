import { getProtectedEnv } from '@/lib/qa-server-env'
// Server-only helpers that bridge an incoming request to the pure entitlement
// authority in `lib/entitlement.ts`. Used by `/api/entitlement` (the canonical
// check for the mobile client gate) and by the protected write APIs.
//
// Profiles are read with the SERVICE ROLE so the check works identically for
// cookie sessions (web) and Bearer tokens (Capacitor app), regardless of RLS.

import 'server-only'
import type { NextRequest } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import {
  evaluateEntitlement,
  getServerNow,
  isProductionRuntime,
  type EntitlementResult,
} from '@/lib/entitlement'
import type { SubscriptionStatus } from '@/lib/subscription-types'
import { stripe } from '@/lib/stripe'
import { getOwnedSubscription } from '@/lib/stripe-ownership'
import { getSubscriptionPeriodEndDate } from '@/lib/stripe-shape'
import { shouldVerifyBilling } from '@/lib/entitlement-refresh'

// Auth: cookie session (web) OR Bearer access token (mobile static export).
// Identical resolution to /api/r2 and /api/playlists/*.
export async function resolveUserFromRequest(
  request: NextRequest,
  supabase: SupabaseClient,
): Promise<User | null> {
  try {
    const { data: { user } } = await supabase.auth.getUser()
    if (user) return user
  } catch {
    /* fall through to bearer */
  }
  const authHeader = request.headers.get('authorization') || ''
  const token = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : ''
  if (token) {
    try {
      const { data: { user } } = await supabase.auth.getUser(token)
      if (user) return user
    } catch {
      /* invalid token */
    }
  }
  return null
}

function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return null
  return createServiceClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export interface EntitlementProfileRow {
  subscription_status: SubscriptionStatus | null
  current_period_end: string | null
  trial_end: string | null
  email: string | null
  stripe_subscription_id: string | null
  stripe_customer_id: string | null
  updated_at?: string | null
  last_stripe_event_id?: string | null
}

// Load the minimal profile fields the entitlement rule needs. Returns null if
// the profile can't be read; callers treat that as "no entitlement".
export async function loadEntitlementProfile(
  userId: string,
): Promise<EntitlementProfileRow | null> {
  const admin = getAdminClient()
  if (!admin) return null
  const { data, error } = await admin
    .from('profiles')
    .select('subscription_status, current_period_end, trial_end, email, stripe_subscription_id, stripe_customer_id, updated_at, last_stripe_event_id')
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    console.error('[v0][entitlement] profile load error:', error.message)
    return null
  }
  return (data as EntitlementProfileRow) ?? null
}

// The honest decision for a resolved user, using trusted server time. Callers
// that ENFORCE (write APIs) additionally gate on production; this function does
// not — it always reports the true evaluation so `/api/entitlement` and manual
// QA (`?now=` in non-prod) reflect reality.
export async function evaluateForUser(
  request: NextRequest,
  user: User,
): Promise<{ result: EntitlementResult; profile: EntitlementProfileRow | null }> {
  let profile = await loadEntitlementProfile(user.id)
  const now = getServerNow(request)
  const decide = (row: EntitlementProfileRow | null) => evaluateEntitlement({ now, profile: row, email: user.email ?? null })
  let result = decide(profile)

  // Verify stale linked billing state against Stripe, including a previously
  // paid account. Fresh billing state and admin access do not incur a request.
  // Never revoke a previously active account just because Stripe is unavailable.
  if (result.reason !== 'admin' && profile?.stripe_subscription_id && profile.stripe_customer_id &&
      shouldVerifyBilling(profile, now)) {
    const before = profile
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const sub = await Promise.race([
        getOwnedSubscription(stripe, profile.stripe_subscription_id, user),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Stripe check timed out')), 4000) }),
      ])
      const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
      if (customer === before.stripe_customer_id) {
        const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null
        const periodEnd = getSubscriptionPeriodEndDate(sub)?.toISOString() ?? null
        profile = { ...before, subscription_status: sub.status as SubscriptionStatus, current_period_end: periodEnd, trial_end: trialEnd }
        result = decide(profile)
        const admin = getAdminClient()
        if (admin && (before.subscription_status !== sub.status || before.current_period_end !== periodEnd || before.trial_end !== trialEnd)) {
          const pro = sub.status === 'active' || sub.status === 'trialing'
          let update = admin.from('profiles').update({
            subscription_status: sub.status, plan: pro ? 'pro' : 'none', trial_active: sub.status === 'trialing',
            trial_start: sub.trial_start ? new Date(sub.trial_start * 1000).toISOString() : null,
            trial_end: trialEnd, current_period_end: periodEnd, cancel_at_period_end: sub.cancel_at_period_end,
            ...(pro || sub.trial_start ? {has_used_trial:true} : {}), updated_at: new Date().toISOString(),
          }).eq('id', user.id).eq('stripe_subscription_id', sub.id).eq('stripe_customer_id', customer)
          update = before.updated_at == null ? update.is('updated_at', null) : update.eq('updated_at', before.updated_at)
          update = before.last_stripe_event_id == null ? update.is('last_stripe_event_id', null) : update.eq('last_stripe_event_id', before.last_stripe_event_id)
          const { data, error } = await update.select('id')
          if (error) console.warn('[entitlement] Verified billing state could not be cached')
          else if (!data?.length) {
            // A concurrent webhook won. Prefer the newly stored state.
            const current = await loadEntitlementProfile(user.id)
            if (current && current.updated_at !== before.updated_at) { profile = current; result = decide(current) }
          }
        }
      }
    } catch {
      console.warn('[entitlement] Could not verify stale Stripe subscription; preserving existing decision')
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  return { result, profile }
}

// Guard for protected WRITE APIs. Enforces only in production so the v0 preview
// and local dev stay fully usable while iterating.
export async function requirePlayerEntitlement(
  request: NextRequest,
  user: User,
): Promise<{ allowed: boolean; result: EntitlementResult }> {
  const { result } = await evaluateForUser(request, user)
  if (!isProductionRuntime()) return { allowed: true, result }
  return { allowed: result.allowed, result }
}

