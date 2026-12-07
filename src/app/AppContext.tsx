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
  const generation = useRef(0)
  const avatarGeneration = useRef(0)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#080808' : '#faf7f0')
  }, [theme])

  // Invalidate synchronously, before deferring any Supabase calls. Never let
  // a previous account's profile, roles or signed media survive a transition.
  const begin = useCallback((id: string | null) => {
    const ticket = ++generation.current
    if (userIdRef.current !== id || id === null) {
      userIdRef.current = id
      ++avatarGeneration.current
      clearMediaCache()
      setProfileState(null)
      setAvatarUrl(null)
      setSession(null)
      localStorage.removeItem('km.reminders')
    }
    return ticket
  }, [])

  const setProfile = useCallback((p: Profile) => {
    if (p.id !== userIdRef.current) return
    const ticket = generation.current
    const avatarTicket = ++avatarGeneration.current
    setProfileState(p)
    setAvatarUrl(null)
    setSession((s) => (s?.kind === 'user' && s.user.id === p.id ? { ...s, user: { ...s.user, name: p.full_name } } : s))
    void profileService.avatarUrl(p.avatar_path).then((url) => {
      if (ticket === generation.current && avatarTicket === avatarGeneration.current && p.id === userIdRef.current) setAvatarUrl(url)
    }).catch(() => {})
  }, [])

  const hydrate = useCallback(
    async (user: User | null, ticket: number) => {
      if (ticket !== generation.current) return
      if (!user) {
        setSession(authService.isGuest() ? { kind: 'guest' } : null)
        setReady(true)
        return
      }
      const [roles, prof] = await Promise.all([
        loadRoles(user.id).catch((): Awaited<ReturnType<typeof loadRoles>> => ['member']),
        profileService.get(user.id).catch(() => null),
      ])
      if (ticket !== generation.current || userIdRef.current !== user.id) return
      setSession({ kind: 'user', user: toSessionUser(user, roles, prof?.full_name) })
      if (prof) {
        setProfile(prof)
        if (prof.locale && prof.locale !== stored<Locale>('km.locale', 'en')) {
          localStorage.setItem('km.locale', prof.locale)
          setLocaleState(prof.locale)
        }
      } else {
        ++avatarGeneration.current
        setProfileState(null)
        setAvatarUrl(null)
      }
      setReady(true)
    },
    [setProfile],
  )

  useEffect(() => {
    let alive = true
    localStorage.removeItem('km.session')
    const initialTicket = generation.current
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!alive || event === 'INITIAL_SESSION') return
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      else if (event === 'SIGNED_OUT' || (userIdRef.current && s?.user.id !== userIdRef.current)) setRecovery(false)
      if (event === 'TOKEN_REFRESHED' && s?.user.id === userIdRef.current) return
      const ticket = begin(s?.user.id ?? null)
      // Avoid calling Supabase APIs inside its auth callback.
      setTimeout(() => {
        if (alive && ticket === generation.current) void hydrate(s?.user ?? null, ticket)
      }, 0)
    })
    void supabase.auth.getSession().then(({ data }) => {
      if (!alive || initialTicket !== generation.current) return
      const user = data.session?.user ?? null
      return hydrate(user, begin(user?.id ?? null))
    }).catch(() => {
      if (alive && initialTicket === generation.current) setReady(true)
    })
    return () => {
      alive = false
      ++generation.current
      ++avatarGeneration.current
      sub.subscription.unsubscribe()
    }
  }, [begin, hydrate])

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
    const ticket = generation.current
    const { data, error } = await supabase.auth.getUser()
    if (ticket !== generation.current || error) return
    await hydrate(data.user, begin(data.user?.id ?? null))
  }, [begin, hydrate])
  const enterGuest = useCallback(() => {
    if (userIdRef.current) return
    begin(null)
    setSession(authService.continueAsGuest())
    setReady(true)
  }, [begin])
  const clearRecovery = useCallback(() => {
    setRecovery(false)
    const url = new URL(window.location.href)
    url.searchParams.delete('flow')
    window.history.replaceState(null, '', url.toString())
  }, [])
  const signOut = useCallback(async () => {
    // Throws (leaving the session intact) if Supabase could not end it.
    const ticket = generation.current
    await authService.signOut()
    if (ticket === generation.current) {
      begin(null)
      setRecovery(false)
      setReady(true)
    }
  }, [begin])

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
