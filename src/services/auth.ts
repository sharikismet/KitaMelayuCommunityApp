/**
 * Authentication service boundary.
 *
 * The app talks only to this interface. A demo implementation backed by
 * localStorage is used until Supabase is connected; swap `authService`
 * for a Supabase-backed implementation (supabase.auth.*) without changing
 * any screen. Authorization is always enforced server-side via RLS.
 */
export type Role = 'member' | 'moderator' | 'admin'

export type Session = {
  kind: 'user' | 'guest'
  user?: {
    id: string
    name: string
    email: string
    emailVerified: boolean
    role: Role
  }
}

export interface AuthService {
  getSession(): Session | null
  signIn(email: string, password: string): Promise<Session>
  signUp(name: string, email: string, password: string): Promise<Session>
  continueAsGuest(): Session
  verifyEmail(code: string): Promise<Session>
  requestPasswordReset(email: string): Promise<void>
  signOut(): Promise<void>
  deleteAccount(): Promise<void>
}

const KEY = 'km.session'
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms))

function persist(s: Session | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s))
  else localStorage.removeItem(KEY)
  return s
}

const demoAuth: AuthService = {
  getSession() {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? (JSON.parse(raw) as Session) : null
    } catch {
      return null
    }
  },
  async signIn(email, password) {
    await wait()
    if (!email.includes('@') || password.length < 8) throw new Error('Incorrect email or password.')
    return persist({
      kind: 'user',
      user: { id: 'demo-user', name: 'Rizwan Jainudeen', email, emailVerified: true, role: 'member' },
    })!
  },
  async signUp(name, email) {
    await wait()
    return persist({ kind: 'user', user: { id: 'demo-user', name, email, emailVerified: false, role: 'member' } })!
  },
  continueAsGuest() {
    return persist({ kind: 'guest' })!
  },
  async verifyEmail(code) {
    await wait()
    if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code from your email.')
    const s = demoAuth.getSession()
    if (!s?.user) throw new Error('Session expired. Please sign in again.')
    return persist({ ...s, user: { ...s.user, emailVerified: true } })!
  },
  async requestPasswordReset() {
    await wait()
  },
  async signOut() {
    persist(null)
  },
  async deleteAccount() {
    await wait(900)
    persist(null)
  },
}

export const authService: AuthService = demoAuth
