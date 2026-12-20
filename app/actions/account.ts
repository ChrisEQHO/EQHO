'use server'

import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { POST as deleteAccountRoute } from '@/app/api/account/delete/route'
import { CANONICAL_ORIGIN } from '@/lib/utils/site-url'

/** The legacy web action uses the same authenticated deletion path as the app. */
export async function deleteAccount(): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await deleteAccountRoute(new NextRequest(CANONICAL_ORIGIN + '/api/account/delete', { method: 'POST' }))
    return await response.json()
  } catch {
    return { success: false, error: 'Account deletion could not be completed. Please retry or contact support.' }
  }
}

export async function signOutUser(): Promise<{ success: boolean; error?: string }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    return { success: false, error: 'Missing Supabase configuration' }
  }

  try {
    const cookieStore = await cookies()
    
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Ignore cookie setting errors
          }
        },
      },
    })

    await supabase.auth.signOut()
    
    console.log('[v0] User signed out successfully')
    return { success: true }
  } catch (error) {
    console.error('[v0] Sign out error:', error)
    return { success: false, error: 'An unexpected error occurred' }
  }
}
