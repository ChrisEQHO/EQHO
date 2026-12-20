import 'server-only'
import type Stripe from 'stripe'

type Account = { id: string; email?: string | null; email_confirmed_at?: string | null }
export function customerBelongsToUser(customer: Stripe.Customer | Stripe.DeletedCustomer, user: Account): boolean {
  if (customer.deleted) return false
  const owner = customer.metadata?.supabase_user_id
  if (owner) return owner === user.id
  // Legacy customers without metadata: only accept an exact verified auth email.
  return Boolean(user.email_confirmed_at && user.email && customer.email &&
    customer.email.toLowerCase() === user.email.toLowerCase())
}

export async function assertCustomerOwner(stripe: Stripe, id: string, user: Account) {
  const customer = await stripe.customers.retrieve(id)
  if (!customerBelongsToUser(customer, user)) throw new Error('Billing account could not be verified')
}

export async function getOwnedSubscription(stripe: Stripe, id: string, user: Account) {
  const subscription = await stripe.subscriptions.retrieve(id)
  const owner = subscription.metadata?.supabase_user_id
  if (owner && owner !== user.id) throw new Error('Subscription could not be verified')
  if (!owner) await assertCustomerOwner(stripe, typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id, user)
  return subscription
}
