// Server-only credential selection. Never fall back to production secrets in QA.
import 'server-only'
import { isAuditQA } from './qa-environment'

type ProtectedKey =
  | 'SUPABASE_SERVICE_ROLE_KEY'
  | 'STRIPE_SECRET_KEY'
  | 'STRIPE_PRICE_ID'
  | 'STRIPE_WEBHOOK_SECRET'
  | 'RESEND_API_KEY'
  | 'R2_ACCESS_KEY_ID'
  | 'R2_SECRET_ACCESS_KEY'

export function getProtectedEnv(key: ProtectedKey): string | undefined {
  if (!isAuditQA()) return process.env[key]
  switch (key) {
    case 'SUPABASE_SERVICE_ROLE_KEY':
      return process.env.EQHO_QA_SUPABASE_SERVICE_ROLE_KEY
    case 'STRIPE_SECRET_KEY': {
      const value = process.env.EQHO_QA_STRIPE_SECRET_KEY
      return value && /^(sk_test_|rk_test_)/.test(value) ? value : undefined
    }
    case 'STRIPE_PRICE_ID':
      return 'price_1Uoeuw6yaJE1pvIcxXSlW4SO'
    case 'STRIPE_WEBHOOK_SECRET':
      return process.env.EQHO_QA_STRIPE_WEBHOOK_SECRET
    // Until dedicated integrations are provisioned, fail closed: no customer
    // email, no access to the production R2 bucket, even for reads.
    default:
      return undefined
  }
}
