// Shared by the Vercel build guard and server-only credential selector.
// Inspect only the JWT's declared project/role. Supabase verifies its signature
// when used. Never print a key or use a non-QA key as a fallback.
export const QA_DATABASE_REF = 'fjhfrbuymcpsrsdgbuvz'
export const QA_DATABASE_URL = `https://${QA_DATABASE_REF}.supabase.co`

export function matchesQaRole(key, role) {
  try {
    const parts = key.trim().split('.')
    if (parts.length !== 3) return false
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString())
    return payload.ref === QA_DATABASE_REF && payload.role === role
  } catch {
    return false
  }
}

export function selectQaServiceKey(preferred, legacy) {
  for (const candidate of [preferred, legacy]) {
    if (matchesQaRole(candidate, 'service_role')) return candidate.trim()
  }
  return undefined
}
