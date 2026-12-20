import type Stripe from 'stripe'
import { assertCustomerOwner } from '@/lib/stripe-ownership'

type User = { id: string; email?: string | null; email_confirmed_at?: string | null }

// Stripe deduplicates concurrent customer creation. Persist the link before
// checkout, so subsequent requests always address the same billing customer.
export async function getCheckoutCustomer(
  stripe: Stripe, user: User, linked: string | null, save: (id: string) => Promise<string>,
): Promise<string> {
  if (linked) {
    await assertCustomerOwner(stripe, linked, user)
    return linked
  }
  // Recover a customer from a previous interrupted profile write.
  const found = await stripe.customers.search({ query: "metadata['supabase_user_id']:'" + user.id + "'", limit: 10 })
  if (found.data.length > 1 || found.has_more) throw new Error('Multiple billing customers; contact support')
  const customer = found.data[0] ?? await stripe.customers.create({
    email: user.email ?? undefined,
    metadata: { supabase_user_id: user.id },
  }, { idempotencyKey: 'eqho-customer-v1-' + user.id })
  await assertCustomerOwner(stripe, customer.id, user)
  const id = await save(customer.id)
  if (id !== customer.id) await assertCustomerOwner(stripe, id, user)
  return id
}

// Session list is newest-first. Ignore one-off store transactions and refuse
// another attempt while a recently completed subscription session settles.
export async function getExistingCheckout(stripe: Stripe, customer: string, userId: string) {
  let latestId: string | null = null
  const recent = Math.floor(Date.now() / 1000) - 120
  for await (const session of stripe.checkout.sessions.list({ customer, limit: 100 })) {
    if (session.mode !== 'subscription') continue
    const owner = session.client_reference_id ?? session.metadata?.supabase_user_id
    if (owner !== userId || (session.metadata?.supabase_user_id && session.metadata.supabase_user_id !== userId)) continue
    latestId ??= session.id
    if (session.status === 'open' && session.url) return { latestId, openUrl: session.url, pendingCompletion: false }
    if (session.status === 'complete' && latestId === session.id) {
      const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
      if (subscriptionId) {
        const subscription = await stripe.subscriptions.retrieve(subscriptionId)
        if (!['canceled', 'incomplete_expired'].includes(subscription.status))
          return { latestId, openUrl: null, pendingCompletion: true }
      } else if (session.created >= recent) return { latestId, openUrl: null, pendingCompletion: true }
    }
  }
  return { latestId, openUrl: null, pendingCompletion: false }
}

export function checkoutIdempotencyKey(customer: string, price: string, latest: string | null, hasUsedTrial: boolean) {
  // New key only when a prior checkout becomes a different lifecycle attempt.
  return ['eqho-checkout-v1', customer, price, latest ?? 'initial', hasUsedTrial ? 'paid' : 'trial'].join(':')
}
