import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ensureUserProfile } from '@/lib/ensure-user-profile'

// Legacy compatibility endpoint: never trust a caller-supplied account ID or email.
export async function POST() {
  const supabase = await createClient()
  if (!supabase) return NextResponse.json({ error: 'Service unavailable' }, { status: 503 })
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const result = await ensureUserProfile({
    userId: user.id,
    email: user.email,
    fullName: typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '',
  })
  return NextResponse.json({ success: result.ok, action: result.action }, { status: result.ok ? 200 : 500 })
}
