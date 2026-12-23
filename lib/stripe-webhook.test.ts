import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const mock = vi.hoisted(() => ({
  constructEvent: vi.fn(), retrieve: vi.fn(), lookup: vi.fn(), update: vi.fn(), filters: vi.fn(), result: vi.fn(),
}))
vi.mock('@/lib/stripe', () => ({ stripe: { webhooks: { constructEvent: mock.constructEvent }, subscriptions: { retrieve: mock.retrieve } } }))
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => ({
  from: () => {
    const read = { eq: vi.fn(() => read), maybeSingle: mock.lookup }
    const write = { eq: vi.fn((...args: unknown[]) => { mock.filters(...args); return write }), is: vi.fn((...args: unknown[]) => { mock.filters(...args); return write }), select: mock.result }
    return { select: () => read, update: (...args: unknown[]) => { mock.update(...args); return write } }
  },
}) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
import { POST } from '@/app/api/webhooks/stripe/route'
const user = 'test-user'
const current = { id: 'sub_current', customer: 'cus_owner', status: 'active', metadata: { supabase_user_id: user }, trial_start: 100, trial_end: 200, items: { data: [{current_period_end: 400}] }, cancel_at_period_end: true }
const profile = { id: user, subscription_status: 'trialing', updated_at: '2026-12-20T00:00:00Z', last_stripe_event_id: null }
function dispatch(type: string, object: unknown, id = 'evt_test') {
  mock.constructEvent.mockReturnValue({ type, data: { object }, id, livemode: true })
  return POST(new NextRequest('https://example.com/api/webhooks/stripe', { method: 'POST', body: '{}', headers: { 'stripe-signature': 'test' } }))
}
beforeEach(() => {
  vi.resetAllMocks()
  mock.lookup.mockResolvedValue({ data: profile, error: null })
  mock.retrieve.mockResolvedValue(current)
  mock.result.mockResolvedValue({ data: [{ id: user }], error: null })
})
describe('Stripe lifecycle webhook reconciliation', () => {
  it('uses actual active state when a stale cancellation event arrives', async () => {
    expect((await dispatch('customer.subscription.deleted', { ...current, status: 'canceled' })).status).toBe(200)
    expect(mock.update).toHaveBeenCalledWith(expect.objectContaining({ subscription_status: 'active', plan: 'pro', trial_active: false, cancel_at_period_end: true, current_period_end: new Date(400000).toISOString() }))
    expect(mock.filters).toHaveBeenCalledWith('stripe_subscription_id', 'sub_current')
    expect(mock.filters).toHaveBeenCalledWith('updated_at', profile.updated_at)
  })
  it('does not change a subscription for one-off invoice failures', async () => {
    expect((await dispatch('invoice.payment_failed', {customer: 'cus_owner'})).status).toBe(200)
    expect(mock.update).not.toHaveBeenCalled()
  })
  it('ignores an old subscription with no current profile link', async () => {
    mock.lookup.mockResolvedValue({ data: null, error: null })
    expect((await dispatch('customer.subscription.deleted', { ...current, id: 'sub_old' })).status).toBe(200)
    expect(mock.retrieve).not.toHaveBeenCalled()
  })
  it('synchronizes a renewal with the current period and cancel flag', async () => {
    expect((await dispatch('invoice.paid', { customer: 'cus_owner', parent: { subscription_details: {subscription: 'sub_current'} } })).status).toBe(200)
    expect(mock.update).toHaveBeenCalledWith(expect.objectContaining({ subscription_status: 'active', cancel_at_period_end: true, current_period_end: new Date(400000).toISOString() }))
  })
  it('records a genuine cancellation', async () => {
    mock.retrieve.mockResolvedValue({ ...current, status: 'canceled' })
    expect((await dispatch('customer.subscription.deleted', current)).status).toBe(200)
    expect(mock.update).toHaveBeenCalledWith(expect.objectContaining({ subscription_status: 'canceled', plan: 'none' }))
  })
  it('retries if a concurrent update changed the profile', async () => {
    mock.result.mockResolvedValue({ data: [], error: null })
    expect((await dispatch('customer.subscription.updated', current)).status).toBe(500)
  })
  it('rejects a mismatched subscription owner', async () => {
    mock.retrieve.mockResolvedValue({ ...current, metadata: { supabase_user_id: 'other' } })
    expect((await dispatch('customer.subscription.updated', current)).status).toBe(500)
    expect(mock.update).not.toHaveBeenCalled()
  })
  it('ignores the last handled event id', async () => {
    mock.lookup.mockResolvedValue({ data: {...profile, last_stripe_event_id: 'evt_test'}, error: null })
    expect((await dispatch('customer.subscription.updated', current)).status).toBe(200)
    expect(mock.retrieve).not.toHaveBeenCalled()
  })
})

