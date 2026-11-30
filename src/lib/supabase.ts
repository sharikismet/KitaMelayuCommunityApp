import { createClient } from '@supabase/supabase-js'
import { projectId } from '../../utils/supabase/info'

/**
 * Browser Supabase client. Uses only the public anon key; every read and
 * write is authorized by Row Level Security on the server.
 *
 * PKCE flow keeps auth redirects as `?code=` query params, which coexist with
 * the app's hash router (implicit flow would collide with `#/routes`).
 */
// The deployment experiment must never silently fall back to the live database.
const liveUrl = `https://${projectId}.supabase.co`
const stagingUrl = import.meta.env.VITE_STAGING_SUPABASE_URL?.trim()
const stagingKey = import.meta.env.VITE_STAGING_SUPABASE_PUBLIC_KEY?.trim()
if (stagingUrl && new URL(stagingUrl).origin === new URL(liveUrl).origin) {
  throw new Error('The deployment-test branch must use a separate Supabase project.')
}
if (!!stagingUrl !== !!stagingKey) {
  throw new Error('Configure both staging Supabase URL and public key.')
}
export const supabase = createClient(stagingUrl || 'https://kita-staging-unconfigured.invalid', stagingKey || 'not-configured', {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'km.deployment-test.auth',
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
