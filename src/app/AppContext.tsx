import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { translate, type Locale, type MessageKey } from '@/i18n/locales'
import { authService, loadRoles, toSessionUser, type Session } from '@/services/auth'
import { profileService, type Profile } from '@/services/profile'
import { supabase } from '@/lib/supabase'
import { clearMediaCache } from '@/lib/media'

type Theme = 'dark' | 'light'

type AppState = {
  theme: Theme
  setTheme: (t: Theme) => void
  locale: Locale
  setLocale: (l: Locale) => void
  t: (key: MessageKey) => string
  /** False until the persisted Supabase session has been restored. */
  ready: boolean
  session: Session | null
  profile: Profile | null
  avatarUrl: string | null
  setProfile: (p: Profile) => void
  refreshSession: () => Promise<void>
  enterGuest: () => void
  /** True after following a password-recovery link. */
  recovery: boolean
  clearRecovery: () => void
  onboarded: boolean
  completeOnboarding: () => void
  signOut: () => Promise<void>
}

const Ctx = createContext<AppState | null>(null)

// Device-level UI preferences (not account data) stay on the device.
function stored<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) || fallback
  } catch {
    return fallback
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => stored<Theme>('km.theme', 'dark'))
  const [locale, setLocaleState] = useState<Locale>(() => stored<Locale>('km.locale', 'en'))
  const [onboarded, setOnboarded] = useState(() => stored<string>('km.onboarded', '') === '1')
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfileState] = useState<Profile | null>(null)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [recovery, setRecovery] = useState(() => new URLSearchParams(window.location.search).get('flow') === 'recovery')
  const userIdRef = useRef<string | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#080808' : '#faf7f0')
  }, [theme])

  const setProfile = useCallback((p: Profile) => {
    setProfileState(p)
    setSession((s) => (s?.kind === 'user' ? { ...s, user: { ...s.user, name: p.full_name } } : s))
    void profileService.avatarUrl(p.avatar_path).then(setAvatarUrl)
  }, [])

  const hydrate = useCallback(
    async (user: User | null) => {
      if (!user) {
        userIdRef.current = null
        setProfileState(null)
        setAvatarUrl(null)
        setSession(authService.isGuest() ? { kind: 'guest' } : null)
        return
      }
      userIdRef.current = user.id
      const [roles, prof] = await Promise.all([loadRoles(user.id), profileService.get(user.id).catch(() => null)])
      setSession({ kind: 'user', user: toSessionUser(user, roles, prof?.full_name) })
      if (prof) {
        setProfile(prof)
        if (prof.locale && prof.locale !== stored<Locale>('km.locale', 'en')) {
          localStorage.setItem('km.locale', prof.locale)
          setLocaleState(prof.locale)
        }
      }
    },
    [setProfile],
  )

  useEffect(() => {
    let alive = true
    localStorage.removeItem('km.session') // legacy simulated session from the demo build
    supabase.auth.getSession().then(async ({ data }) => {
      await hydrate(data.session?.user ?? null)
      if (alive) setReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'INITIAL_SESSION') return
      // Defer Supabase calls out of the auth callback to avoid lock contention.
      setTimeout(() => {
        if (event === 'TOKEN_REFRESHED' && s?.user.id === userIdRef.current) return
        void hydrate(s?.user ?? null)
      }, 0)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [hydrate])

  const setTheme = useCallback((t: Theme) => {
    localStorage.setItem('km.theme', t)
    setThemeState(t)
  }, [])
  const setLocale = useCallback((l: Locale) => {
    localStorage.setItem('km.locale', l)
    document.documentElement.lang = l
    setLocaleState(l)
    if (userIdRef.current) void profileService.update(userIdRef.current, { locale: l }).catch(() => {})
  }, [])
  const completeOnboarding = useCallback(() => {
    localStorage.setItem('km.onboarded', '1')
    setOnboarded(true)
  }, [])
  const refreshSession = useCallback(async () => {
    const { data } = await supabase.auth.getUser()
    await hydrate(data.user)
  }, [hydrate])
  const enterGuest = useCallback(() => setSession(authService.continueAsGuest()), [])
  const clearRecovery = useCallback(() => {
    setRecovery(false)
    const url = new URL(window.location.href)
    url.searchParams.delete('flow')
    window.history.replaceState(null, '', url.toString())
  }, [])
  const signOut = useCallback(async () => {
    // Throws (leaving the session intact) if Supabase could not end it.
    await authService.signOut()
    userIdRef.current = null
    setSession(null)
    setProfileState(null)
    setAvatarUrl(null)
    clearMediaCache()
    localStorage.removeItem('km.reminders')
  }, [])

  const value = useMemo<AppState>(
    () => ({
      theme,
      setTheme,
      locale,
      setLocale,
      t: (key) => translate(locale, key),
      ready,
      session,
      profile,
      avatarUrl,
      setProfile,
      refreshSession,
      enterGuest,
      recovery,
      clearRecovery,
      onboarded,
      completeOnboarding,
      signOut,
    }),
    [theme, setTheme, locale, setLocale, ready, session, profile, avatarUrl, setProfile, refreshSession, enterGuest, recovery, clearRecovery, onboarded, completeOnboarding, signOut],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp must be used inside AppProvider')
  return v
}

export const initialsOf = (name?: string | null) =>
  name
    ? name
        .split(/\s+/)
        .filter(Boolean)
        .map((p) => p[0]!.toUpperCase())
        .slice(0, 2)
        .join('')
    : 'G'
