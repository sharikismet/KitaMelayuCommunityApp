/**
 * Authentication service — Supabase Auth.
 * Screens use this module only; authorization is enforced server-side by RLS.
 */
import { registrationMetadata, validEmailCode, type RegistrationDetails } from '@/lib/registration'
import type { User } from '@supabase/supabase-js'
import { appUrl, friendlyError, supabase } from '@/lib/supabase'
import {stopNativePushForLogout,resumePushAfterLogout} from '@/lib/pushRegistration'

export type Role = 'member' | 'verified_rep' | 'moderator' | 'admin'

export type SessionUser = {
  id: string
  name: string
  nameParts?: {firstName:string;middleNames:string;surname:string}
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
  const display=name ?? (user.user_metadata?.full_name as string | undefined) ?? 'Member'
  const details=user.user_metadata?.registration_details
  const firstName=typeof details?.first_name==='string'?details.first_name.trim():''
  const middleNames=typeof details?.middle_names==='string'?details.middle_names.trim():''
  const surname=typeof details?.surname==='string'?details.surname.trim():''
  const nameParts=firstName&&surname&&[firstName,middleNames,surname].filter(Boolean).join(' ')===display.trim()?{firstName,middleNames,surname}:undefined
  return {
    id: user.id,
    email: user.email ?? '',
    name: display,
    ...(nameParts?{nameParts}:{}),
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
  async signUp(name: string, email: string, password: string, details?: RegistrationDetails): Promise<boolean> {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name, ...(details ? registrationMetadata(details) : {}) }, emailRedirectTo: appUrl() },
    })
    if (error) throw friendlyError(error)
    // Supabase returns a user with no identities when the email is already registered.
    if (data.user && data.user.identities?.length === 0) throw new Error('An account with this email already exists. Try signing in.')
    authService.clearGuest()
    return !!data.session
  },

  async verifyEmail(email: string, token: string) {
    if (!validEmailCode(token)) throw new Error('Enter the 6- or 8-digit code from your email.')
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
    try {
      if (scope === 'local') {
        await stopNativePushForLogout().catch(()=>{})
        authService.clearGuest()
      }
      const { error } = await supabase.auth.signOut({ scope })
      if (error) throw friendlyError(error, 'We could not sign you out. Check your connection and try again.')
    } finally { if(scope==='local')resumePushAfterLogout() }
  },

  /** Read-only preflight. Never deletes files or queues cleanup. */
  async accountDeletionBlocker(): Promise<string|null> {
    const check = await supabase.rpc('account_deletion_check')
    if (check.error) throw friendlyError(check.error)
    return typeof check.data === 'string' ? check.data : null
  },

  async accountStorageReadiness(): Promise<{owned:number;queued:number;eligible:number;review:number;active_avatar:boolean}> {
    const {data,error}=await supabase.rpc('my_account_storage_readiness')
    if(error)throw friendlyError(error)
    if(!data||typeof data.active_avatar!=='boolean'||!['owned','queued','eligible','review'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0))throw new Error('Could not verify storage readiness.')
    return data
  },

  async queueDetachedAccountUploads(userId:string):Promise<number> {
    const {data,error}=await supabase.rpc('queue_my_account_detached_uploads',{_expected_user:userId,_confirm:'QUEUE DETACHED FILES'})
    if(error)throw friendlyError(error)
    return Number(data)
  },

  async detachAccountAvatar(userId:string):Promise<boolean> {
    const {data,error}=await supabase.rpc('detach_my_account_avatar',{_expected_user:userId,_confirm:'REMOVE PROFILE PHOTO'})
    if(error)throw friendlyError(error)
    return data===true
  },

  /** Database transaction only. Never remove Storage bytes before account deletion. */
  async deleteAccount(userId: string) {
    const blocker = await authService.accountDeletionBlocker()
    if (blocker) throw new Error(blocker)
    const { error } = await supabase.rpc('delete_my_account_confirmed', { _expected_user: userId })
    if (error) throw friendlyError(error)
    // The account is already deleted; a failed sign-out must not report deletion failure.
    // Let the caller clear its matching session; never sign out a newly switched account.
  },
}
