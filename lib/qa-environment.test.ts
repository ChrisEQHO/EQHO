import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { getProtectedEnv } from './qa-server-env'
import { QA_ORIGIN } from './qa-environment'
import { getSiteOrigin } from './utils/site-url'

afterEach(() => vi.unstubAllEnvs())

describe('isolated audit environment', () => {
  it('leaves production credential selection and origin unchanged', () => {
    vi.stubEnv('NEXT_PUBLIC_EQHO_AUDIT_QA', '0')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'production-placeholder')
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_placeholder')
    vi.stubEnv('R2_ACCESS_KEY_ID', 'production-storage-placeholder')
    vi.stubEnv('EQHO_QA_SUPABASE_SERVICE_ROLE_KEY', 'qa-placeholder')
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBe('production-placeholder')
    expect(getProtectedEnv('STRIPE_SECRET_KEY')).toBe('sk_live_placeholder')
    expect(getProtectedEnv('R2_ACCESS_KEY_ID')).toBe('production-storage-placeholder')
    expect(getSiteOrigin()).toBe('https://www.eqho-player.com')
  })
  it('never falls back to live Supabase, Stripe, email, or storage credentials in QA', () => {
    vi.stubEnv('NEXT_PUBLIC_EQHO_AUDIT_QA', '1')
    for (const key of ['SUPABASE_SERVICE_ROLE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'RESEND_API_KEY', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const) {
      vi.stubEnv(key, 'live-placeholder')
      expect(getProtectedEnv(key)).toBeUndefined()
    }
    vi.stubEnv('EQHO_QA_STRIPE_SECRET_KEY', 'sk_live_placeholder')
    expect(getProtectedEnv('STRIPE_SECRET_KEY')).toBeUndefined()
    expect(getSiteOrigin()).toBe(QA_ORIGIN)
  })
  it('uses explicitly configured QA credentials and the sandbox price', () => {
    vi.stubEnv('NEXT_PUBLIC_EQHO_AUDIT_QA', '1')
    vi.stubEnv('EQHO_QA_SUPABASE_SERVICE_ROLE_KEY', 'qa-placeholder')
    vi.stubEnv('EQHO_QA_STRIPE_SECRET_KEY', 'sk_test_placeholder')
    vi.stubEnv('EQHO_QA_STRIPE_WEBHOOK_SECRET', 'whsec_placeholder')
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBe('qa-placeholder')
    expect(getProtectedEnv('STRIPE_SECRET_KEY')).toBe('sk_test_placeholder')
    expect(getProtectedEnv('STRIPE_WEBHOOK_SECRET')).toBe('whsec_placeholder')
    expect(getProtectedEnv('STRIPE_PRICE_ID')).toBe('price_1Uoeuw6yaJE1pvIcxXSlW4SO')
  })
})
