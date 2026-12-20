import { describe,it,expect,vi,beforeEach } from 'vitest'
import type Stripe from 'stripe'
import { shouldVerifyBilling } from './entitlement-refresh'
import { listAllR2Pages } from './r2-pagination'
import { resolvePortalConfiguration } from './billing-portal'
import { checkoutIdempotencyKey, getCheckoutCustomer, getExistingCheckout } from './subscription-checkout'
import { consumeFormQuota, formIp } from './form-rate-limit'
const mocks=vi.hoisted(()=>({owner:vi.fn(),rpc:vi.fn()}))
vi.mock('@/lib/stripe-ownership',()=>({assertCustomerOwner:mocks.owner}))
vi.mock('@/lib/supabase/admin',()=>({getSupabaseAdmin:()=>({rpc:mocks.rpc})}))
vi.mock('server-only',()=>({}))
async function* iter<T>(values:T[]){yield* values}
const asStripe=(x:unknown)=>x as Stripe
const user={id:'test-user',email:'test@example.invalid'}
beforeEach(()=>{vi.clearAllMocks();mocks.owner.mockResolvedValue(undefined)})
describe('missed subscription notifications',()=>{
 const now=new Date('2026-12-20T00:00:00Z')
 const linked={stripe_customer_id:'cus_example',stripe_subscription_id:'sub_example'}
 it.each(['active','trialing','canceled','past_due'] as const)('rechecks expired %s',status=>expect(shouldVerifyBilling({...linked,subscription_status:status,current_period_end:'2026-12-19T00:00:00Z'},now)).toBe(true))
 it('skips current billing, unlinked records, or unrelated states',()=>{
  expect(shouldVerifyBilling({...linked,subscription_status:'active',current_period_end:'2027-01-01T00:00:00Z'},now)).toBe(false)
  expect(shouldVerifyBilling({subscription_status:'trialing'},now)).toBe(false)
  expect(shouldVerifyBilling({...linked,subscription_status:'free'},now)).toBe(false)
 })
})
describe('R2 continuation tokens',()=>{
 it('loads all pages',async()=>{
  const fetch=vi.fn().mockResolvedValueOnce({IsTruncated:true,NextContinuationToken:'next',Contents:[{Key:'a'}]}).mockResolvedValueOnce({IsTruncated:false,Contents:[{Key:'b'}]})
  expect((await listAllR2Pages(fetch)).flatMap(p=>p.Contents)).toEqual([{Key:'a'},{Key:'b'}])
  expect(fetch.mock.calls).toEqual([[undefined],['next']])
 })
 it('refuses a truncated page without a token',async()=>{await expect(listAllR2Pages(async()=>({IsTruncated:true,$metadata:{}}))).rejects.toThrow('Incomplete')})
 it('refuses a repeated token',async()=>{await expect(listAllR2Pages(async()=>({IsTruncated:true,NextContinuationToken:'same',$metadata:{}}))).rejects.toThrow('Incomplete')})
})
describe('checkout safety',()=>{
 it('uses existing verified linked customer without a new payment customer',async()=>{
  expect(await getCheckoutCustomer(asStripe({}),user,'cus_old',vi.fn())).toBe('cus_old')
  expect(mocks.owner).toHaveBeenCalledWith(expect.anything(),'cus_old',user)
 })
 it('creates customers with a stable idempotency key and persists the link',async()=>{
  const create=vi.fn().mockResolvedValue({id:'cus_new'})
  const save=vi.fn().mockResolvedValue('cus_new')
  const stripe=asStripe({customers:{search:vi.fn().mockResolvedValue({data:[],has_more:false}),create}})
  expect(await getCheckoutCustomer(stripe,user,null,save)).toBe('cus_new')
  expect(create).toHaveBeenCalledWith(expect.objectContaining({metadata:{supabase_user_id:user.id}}),{idempotencyKey:'eqho-customer-v1-test-user'})
  expect(save).toHaveBeenCalledWith('cus_new')
 })
 it('recovers an interrupted customer link without creating a customer',async()=>{
  const create=vi.fn();const stripe=asStripe({customers:{search:vi.fn().mockResolvedValue({data:[{id:'cus_recovered'}],has_more:false}),create}})
  expect(await getCheckoutCustomer(stripe,user,null,vi.fn().mockResolvedValue('cus_recovered'))).toBe('cus_recovered')
  expect(create).not.toHaveBeenCalled()
 })
 it('rejects multiple candidate billing customers',async()=>{
  const stripe=asStripe({customers:{search:vi.fn().mockResolvedValue({data:[{},{}],has_more:false})}})
  await expect(getCheckoutCustomer(stripe,user,null,vi.fn())).rejects.toThrow('Multiple')
 })
 it('reuses the correct open subscription session, ignoring one-off and other-user sessions',async()=>{
  const stripe=asStripe({checkout:{sessions:{list:()=>iter([{id:'cs_store',mode:'payment',status:'open',url:'store'},{id:'cs_other',mode:'subscription',status:'open',url:'other',client_reference_id:'other'},{id:'cs_right',mode:'subscription',status:'open',url:'https://checkout.stripe.com/test',client_reference_id:user.id}])}}})
  expect(await getExistingCheckout(stripe,'cus',user.id)).toEqual({latestId:'cs_right',openUrl:'https://checkout.stripe.com/test',pendingCompletion:false})
 })
 it('blocks a completed checkout whose subscription is active, even if started hours earlier',async()=>{
  const stripe=asStripe({checkout:{sessions:{list:()=>iter([{mode:'subscription',id:'cs_complete',status:'complete',client_reference_id:user.id,subscription:'sub',created:1}])}},subscriptions:{retrieve:vi.fn().mockResolvedValue({status:'active'})}})
  expect((await getExistingCheckout(stripe,'cus',user.id)).pendingCompletion).toBe(true)
 })
 it('makes repeat retry keys stable but changes them for a new lifecycle attempt',()=>{
  const initial=checkoutIdempotencyKey('cus','price',null,false)
  expect(initial).toEqual(checkoutIdempotencyKey('cus','price',null,false))
  expect(initial).not.toEqual(checkoutIdempotencyKey('cus','price','cs_expired',false))
 })
})
describe('customer portal',()=>{
 it('selects EQHO configuration over generic default',async()=>{
  const stripe=asStripe({billingPortal:{configurations:{list:()=>iter([{id:'bpc_default',is_default:true},{id:'bpc_eqho',metadata:{eqho_portal:'eqho-player-v1'}}])}}})
  expect(await resolvePortalConfiguration(stripe)).toBe('bpc_eqho')
 })
 it('accepts the existing default and rejects no configuration',async()=>{
  expect(await resolvePortalConfiguration(asStripe({billingPortal:{configurations:{list:()=>iter([{id:'bpc_default',is_default:true}])}}}))).toBe('bpc_default')
  await expect(resolvePortalConfiguration(asStripe({billingPortal:{configurations:{list:()=>iter([])}}}))).rejects.toThrow('not configured')
 })
})
describe('form rate limits',()=>{
 it('hashes identity and enforces backend denial',async()=>{
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','test-key')
  mocks.rpc.mockResolvedValue({data:false,error:null})
  expect(await consumeFormQuota('contact','test-user')).toBe('limited')
  expect(mocks.rpc).toHaveBeenCalledWith('consume_eqho_form_quota',{p_scope:'contact',p_bucket:expect.stringMatching(/^[a-f0-9]{64}$/),p_max:5,p_window_seconds:3600})
  vi.unstubAllEnvs()
 })
 it('fails safely if quota service is down',async()=>{
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','test-key');mocks.rpc.mockResolvedValue({data:null,error:{message:'unavailable'}})
  expect(await consumeFormQuota('creator_email','someone@example.invalid')).toBe('unavailable')
  vi.unstubAllEnvs()
 })
 it('ignores untrusted forwarding headers',()=>expect(formIp(new Request('https://example.invalid',{headers:{'x-forwarded-for':'1.2.3.4'}}))).toBe('unknown'))
})
