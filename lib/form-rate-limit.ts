import { getProtectedEnv } from '@/lib/qa-server-env'
import 'server-only'
import { createHmac } from 'node:crypto'
import { getSupabaseAdmin } from '@/lib/supabase/admin'

const rules = {
  contact: { max: 5, seconds: 3600 },
  creator_ip: { max: 10, seconds: 3600 },
  creator_email: { max: 3, seconds: 3600 },
} as const
type Scope = keyof typeof rules
export type QuotaResult = 'allowed' | 'limited' | 'unavailable'

export async function consumeFormQuota(scope: Scope, identity: string): Promise<QuotaResult> {
  const key = getProtectedEnv('SUPABASE_SERVICE_ROLE_KEY')
  if (!key || !identity) return 'unavailable'
  try {
    // Never persist the IP address, email, or user ID as plaintext.
    const bucket = createHmac('sha256', key).update(scope + ':' + identity.trim().toLowerCase()).digest('hex')
    const rule = rules[scope]
    const {data,error} = await getSupabaseAdmin().rpc('consume_eqho_form_quota', {
      p_scope: scope, p_bucket: bucket, p_max: rule.max, p_window_seconds: rule.seconds,
    })
    if (error || typeof data !== 'boolean') return 'unavailable'
    return data ? 'allowed' : 'limited'
  } catch { return 'unavailable' }
}

// Vercel populates this header from the actual incoming connection, unlike
// arbitrary client-provided forwarding chains. Other environments must set a
// trusted proxy header or share one conservative fallback bucket.
export function formIp(request: Request): string {
  return request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}
