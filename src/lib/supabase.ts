import { createClient } from '@supabase/supabase-js'
import { resolveBackend } from './backendConfig'

export const backendConfig = resolveBackend({environment:import.meta.env.VITE_KITA_ENV,url:import.meta.env.VITE_SUPABASE_URL,key:import.meta.env.VITE_SUPABASE_PUBLIC_KEY,mode:import.meta.env.MODE,dev:import.meta.env.DEV,releaseApproval:import.meta.env.VITE_KITA_RELEASE_APPROVAL})

/**
 * Browser Supabase client. Uses only the public anon key; every read and
 * write is authorized by Row Level Security on the server.
 *
 * PKCE flow keeps auth redirects as `?code=` query params, which coexist with
 * the app's hash router (implicit flow would collide with `#/routes`).
 */
export const supabase = createClient(backendConfig.url, backendConfig.key, {
  global: backendConfig.connected ? {} : {fetch: async () => { throw new Error('Backend offline or not configured.') }},
  auth: {
    flowType: 'pkce',
    persistSession: backendConfig.connected,
    autoRefreshToken: backendConfig.connected,
    detectSessionInUrl: backendConfig.connected,
    storageKey: backendConfig.storageKey,
  },
})

/** Absolute URL of the app root, used for email redirect links. */
export function appUrl(params?: Record<string, string>) {
  const url = new URL(window.location.origin + window.location.pathname)
  if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return url.toString()
}

type PgError = { code?: string; message?: string; status?: number } | null | undefined

/** Map Supabase/PostgREST errors to calm, human messages. */
export function friendlyError(error: PgError, fallback = 'Something went wrong. Please try again.'): Error {
  if (!error) return new Error(fallback)
  const msg = error.message ?? ''
  if (error.code === 'PGRST205' || error.code === 'PGRST202' || error.code === 'PGRST204' || error.code === '42703' || error.code === '42P01' || /schema cache/i.test(msg))
    return new Error('The community database is not set up yet. An administrator needs to apply the Supabase migrations.')
  if (error.code === '42501' || /row-level security|permission denied/i.test(msg)) return new Error('You do not have permission to do that.')
  if (/invalid login credentials/i.test(msg)) return new Error('Incorrect email or password.')
  if (/email not confirmed/i.test(msg)) return new Error('Please verify your email before signing in.')
  if (/rate limit|too many/i.test(msg) || error.status === 429) return new Error('Too many attempts. Please wait a minute and try again.')
  if (/token has expired|invalid.*otp|otp.*invalid/i.test(msg)) return new Error('That code is invalid or has expired. Request a new one.')
  if (/failed to fetch|network/i.test(msg)) return new Error('You appear to be offline. Check your connection.')
  return new Error(msg || fallback)
}
