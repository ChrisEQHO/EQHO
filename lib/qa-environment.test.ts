import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { getProtectedEnv } from './qa-server-env'
import { QA_ORIGIN } from './qa-environment'
import { QA_DATABASE_REF, QA_DATABASE_URL } from './qa-db-credentials.mjs'

const fakeJwt = (ref: string, role: string) => 'test.' + Buffer.from(JSON.stringify({ref, role})).toString('base64url') + '.not-a-real-signature'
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
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', QA_DATABASE_URL)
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
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', QA_DATABASE_URL)
    const qaKey = fakeJwt(QA_DATABASE_REF, 'service_role')
    vi.stubEnv('EQHO_QA_SUPABASE_SERVICE_ROLE_KEY', qaKey)
    vi.stubEnv('EQHO_QA_STRIPE_SECRET_KEY', 'sk_test_placeholder')
    vi.stubEnv('EQHO_QA_STRIPE_WEBHOOK_SECRET', 'whsec_placeholder')
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBe(qaKey)
    expect(getProtectedEnv('STRIPE_SECRET_KEY')).toBe('sk_test_placeholder')
    expect(getProtectedEnv('STRIPE_WEBHOOK_SECRET')).toBe('whsec_placeholder')
    expect(getProtectedEnv('STRIPE_PRICE_ID')).toBe('price_1Uoeuw6yaJE1pvIcxXSlW4SO')
  })
  it('accepts the original variable name only if it contains the isolated QA service role', () => {
    vi.stubEnv('NEXT_PUBLIC_EQHO_AUDIT_QA', '1')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', QA_DATABASE_URL)
    vi.stubEnv('EQHO_QA_SUPABASE_SERVICE_ROLE_KEY', 'invalid')
    const qaKey = fakeJwt(QA_DATABASE_REF, 'service_role')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', qaKey)
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBe(qaKey)
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', fakeJwt('anwepskatdyggexkdqvt', 'service_role'))
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBeUndefined()
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', fakeJwt(QA_DATABASE_REF, 'anon'))
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBeUndefined()
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', qaKey)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://anwepskatdyggexkdqvt.supabase.co')
    expect(getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')).toBeUndefined()
  })
})
