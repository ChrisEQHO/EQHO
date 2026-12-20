'use server'

import { stripe } from '@/lib/stripe'
import { resolvePortalConfiguration } from '@/lib/billing-portal'
import { assertCustomerOwner, getOwnedSubscription } from '@/lib/stripe-ownership'
import { CANONICAL_ORIGIN } from '@/lib/utils/site-url'
import { createClient } from '@/lib/supabase/server'
import type { ProfileSubscription, SubscriptionStatus } from '@/lib/subscription-types'

/**
 * Get the current user's subscription status from profiles table
 */
export async function getSubscription(): Promise<ProfileSubscription | null> {
  const supabase = await createClient()
  if (!supabase) return null

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data, error } = await supabase
    .from('profiles')
    .select('id, stripe_customer_id, subscription_status, stripe_subscription_id, trial_end, current_period_end, cancel_at_period_end')
    .eq('id', user.id)
    .single()

  if (error && error.code !== 'PGRST116') {
    console.error('Error fetching profile subscription:', error)
    return null
  }

  // If no profile exists, return a default free subscription
  if (!data) {
    return {
      id: user.id,
      stripe_customer_id: null,
      subscription_status: 'free',
      stripe_subscription_id: null,
      trial_end: null,
      current_period_end: null,
    }
  }

  let cancelAtPeriodEnd = data.cancel_at_period_end === true
  if (data.stripe_subscription_id) {
    try {
      const subscription = await getOwnedSubscription(stripe, data.stripe_subscription_id, user)
      cancelAtPeriodEnd = subscription.cancel_at_period_end
    } catch { /* show cached status if Stripe is unavailable */ }
  }
  return {
    ...data,
    cancel_at_period_end: cancelAtPeriodEnd,
    subscription_status: (data.subscription_status as SubscriptionStatus) || 'free',
  }
}

/**
 * Create a Stripe Customer Portal session for subscription management
 */
export async function createCustomerPortalSession(): Promise<{ url: string | null; error: string | null }> {
  const supabase = await createClient()
  if (!supabase) {
    return { url: null, error: 'Supabase not configured' }
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { url: null, error: 'Not authenticated' }
  }

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', user.id)
      .single()

    if (!profile?.stripe_customer_id) {
      return { url: null, error: 'No active subscription found' }
    }

    await assertCustomerOwner(stripe, profile.stripe_customer_id, user)
    const baseUrl = CANONICAL_ORIGIN

    const session = await stripe.billingPortal.sessions.create({
      customer: profile.stripe_customer_id,
      configuration: await resolvePortalConfiguration(stripe),
      return_url: `${baseUrl}/billing`,
    })

    return { url: session.url, error: null }
  } catch (err) {
    console.error('Error creating portal session:', err)
    return { url: null, error: 'Failed to create portal session' }
  }
}

/**
 * Cancel the current subscription (at period end)
 */
export async function cancelSubscription(): Promise<{ success: boolean; error: string | null }> {
  const supabase = await createClient()
  if (!supabase) {
    return { success: false, error: 'Supabase not configured' }
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { success: false, error: 'Not authenticated' }
  }

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('stripe_subscription_id')
      .eq('id', user.id)
      .single()

    if (!profile?.stripe_subscription_id) {
      return { success: false, error: 'No active subscription found' }
    }

    await getOwnedSubscription(stripe, profile.stripe_subscription_id, user)
    await stripe.subscriptions.update(profile.stripe_subscription_id, {
      cancel_at_period_end: true,
    })

    return { success: true, error: null }
  } catch (err) {
    console.error('Error canceling subscription:', err)
    return { success: false, error: 'Failed to cancel subscription' }
  }
}

/**
 * Resume a canceled subscription (before period ends)
 */
export async function resumeSubscription(): Promise<{ success: boolean; error: string | null }> {
  const supabase = await createClient()
  if (!supabase) {
    return { success: false, error: 'Supabase not configured' }
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { success: false, error: 'Not authenticated' }
  }

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('stripe_subscription_id')
      .eq('id', user.id)
      .single()

    if (!profile?.stripe_subscription_id) {
      return { success: false, error: 'No subscription found' }
    }

    await getOwnedSubscription(stripe, profile.stripe_subscription_id, user)
    await stripe.subscriptions.update(profile.stripe_subscription_id, {
      cancel_at_period_end: false,
    })

    return { success: true, error: null }
  } catch (err) {
    console.error('Error resuming subscription:', err)
    return { success: false, error: 'Failed to resume subscription' }
  }
}

