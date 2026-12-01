import { rootsService } from './roots'
/**
 * Authentication service — Supabase Auth.
 * Screens use this module only; authorization is enforced server-side by RLS.
 */
import type { User } from '@supabase/supabase-js'
import { appUrl, friendlyError, supabase } from '@/lib/supabase'
import { removeFolder } from './matrimony'
import { communityService } from './community'

export type Role = 'member' | 'verified_rep' | 'moderator' | 'admin'

export type SessionUser = {
  id: string
  name: string
  email: string
  emailVerified: boolean
  roles: Role[]
  /** Highest role, for display. */
  role: Role
}

export type Session = { kind: 'user'; user: SessionUser } | { kind: 'guest'; user?: undefined }

export class EmailNotConfirmedError extends Error {
  constructor(public email: string) {
    super('Please verify your email before signing in.')
  }
}

const RANK: Role[] = ['member', 'verified_rep', 'moderator', 'admin']
const GUEST_KEY = 'km.guest'

export async function loadRoles(userId: string): Promise<Role[]> {
  const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId)
  if (error) return ['member']
  const roles = (data ?? []).map((r) => r.role as Role)
  return roles.length ? roles : ['member']
}

export function toSessionUser(user: User, roles: Role[], name?: string): SessionUser {
  const role = [...roles].sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0] ?? 'member'
  return {
    id: user.id,
    email: user.email ?? '',
    name: name ?? (user.user_metadata?.full_name as string | undefined) ?? 'Member',
    emailVerified: !!user.email_confirmed_at,
    roles,
    role,
  }
}

export const authService = {
  isGuest: () => localStorage.getItem(GUEST_KEY) === '1',

  continueAsGuest(): Session {
    localStorage.setItem(GUEST_KEY, '1')
    return { kind: 'guest' }
  },

  clearGuest() {
    localStorage.removeItem(GUEST_KEY)
  },

  async signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      if (/email not confirmed/i.test(error.message)) throw new EmailNotConfirmedError(email)
      throw friendlyError(error)
    }
    authService.clearGuest()
  },

  /** Returns true when a session was created immediately (confirmation disabled). */
  async signUp(name: string, email: string, password: string): Promise<boolean> {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name }, emailRedirectTo: appUrl() },
    })
    if (error) throw friendlyError(error)
    // Supabase returns a user with no identities when the email is already registered.
    if (data.user && data.user.identities?.length === 0) throw new Error('An account with this email already exists. Try signing in.')
    authService.clearGuest()
    return !!data.session
  },

  async verifyEmail(email: string, token: string) {
    if (!/^\d{6}$/.test(token)) throw new Error('Enter the 6-digit code from your email.')
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
    if (error) throw friendlyError(error)
  },

  async resendVerification(email: string) {
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: appUrl() } })
    if (error) throw friendlyError(error)
  },

  async requestPasswordReset(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: appUrl({ flow: 'recovery' }) })
    if (error) throw friendlyError(error)
  },

  async updatePassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw friendlyError(error)
  },

  /**
   * Ends the session. 'local' revokes this device's session on the server and
   * clears it from storage; 'others' revokes every other device's session.
   * Throws if Supabase could not complete the request (the session is kept).
   */
  async signOut(scope: 'local' | 'others' = 'local') {
    if (scope === 'local') authService.clearGuest()
    const { error } = await supabase.auth.signOut({ scope })
    if (error) throw friendlyError(error, 'We could not sign you out. Check your connection and try again.')
  },

  /**
   * Checks server-side safeguards first (e.g. organisation ownership), then removes the member's
   * files — including private matrimonial photographs and any pending identity document — and
   * finally deletes the account via a server-side function.
   */
  async deleteAccount(userId: string) {
    const check = await supabase.rpc('account_deletion_check')
    if (check.error) throw friendlyError(check.error)
    if (check.data) throw new Error(check.data as string)
    const { data: mp } = await supabase.from('matrimony_profiles').select('public_id').eq('user_id', userId).maybeSingle()
    if (mp?.public_id) {
      for (const bucket of ['matrimony-photos', 'matrimony-verification']) await removeFolder(bucket, mp.public_id as string)
    }
    // Kita Roots: files of the member's own trees are queued server-side, deleted and confirmed first.
    await rootsService.prepareAccountDeletion()
    const communityPaths = await communityService.prepareAccountDeletion()
    await communityService.removePaths(communityPaths)
    for (const bucket of ['avatars', 'member-documents']) {
      const { data } = await supabase.storage.from(bucket).list(userId, { limit: 1000 })
      if (data?.length) await supabase.storage.from(bucket).remove(data.map((f) => `${userId}/${f.name}`))
    }
    const { error } = await supabase.rpc('delete_my_account')
    if (error) throw friendlyError(error)
    await supabase.auth.signOut({ scope: 'local' })
  },
}
