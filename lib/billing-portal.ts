import type Stripe from 'stripe'
export const EQHO_PORTAL_CONFIGURATION = 'eqho-player-v1'

// Prefer the explicitly configured, least-privilege EQHO portal. Existing
// installations with a default Stripe configuration remain compatible.
export async function resolvePortalConfiguration(stripe: Stripe): Promise<string> {
  let fallback: string | undefined
  for await (const config of stripe.billingPortal.configurations.list({active:true,limit:100})) {
    if (config.metadata?.eqho_portal === EQHO_PORTAL_CONFIGURATION) return config.id
    if (config.is_default) fallback = config.id
  }
  if (!fallback) throw new Error('Billing portal not configured')
  return fallback
}
