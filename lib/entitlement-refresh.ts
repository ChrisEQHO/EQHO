import type { SubscriptionStatus } from '@/lib/subscription-types'
export type CachedBilling = {
  subscription_status?: SubscriptionStatus | null
  current_period_end?: string | null
  trial_end?: string | null
  stripe_subscription_id?: string | null
  stripe_customer_id?: string | null
}
export function shouldVerifyBilling(profile: CachedBilling | null, now: Date): boolean {
  if (!profile?.stripe_subscription_id || !profile.stripe_customer_id) return false
  const status = profile.subscription_status
  if (status !== 'active' && status !== 'trialing' && status !== 'canceled' && status !== 'past_due') return false
  const boundary = status === 'trialing' ? profile.trial_end ?? profile.current_period_end : profile.current_period_end
  const end = Date.parse(boundary ?? '')
  return !Number.isFinite(end) || end <= now.getTime()
}
