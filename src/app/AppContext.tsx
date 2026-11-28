import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { translate, type Locale, type MessageKey } from '@/i18n/locales'
import { authService, type Session } from '@/services/auth'

type Theme = 'dark' | 'light'

type AppState = {
  theme: Theme
  setTheme: (t: Theme) => void
  locale: Locale
  setLocale: (l: Locale) => void
  t: (key: MessageKey) => string
  session: Session | null
  setSession: (s: Session | null) => void
  onboarded: boolean
  completeOnboarding: () => void
  signOut: () => Promise<void>
}

const Ctx = createContext<AppState | null>(null)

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
  const [session, setSessionState] = useState<Session | null>(() => authService.getSession())

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#080808' : '#faf7f0')
  }, [theme])

  const setTheme = useCallback((t: Theme) => {
    localStorage.setItem('km.theme', t)
    setThemeState(t)
  }, [])
  const setLocale = useCallback((l: Locale) => {
    localStorage.setItem('km.locale', l)
    document.documentElement.lang = l
    setLocaleState(l)
  }, [])
  const completeOnboarding = useCallback(() => {
    localStorage.setItem('km.onboarded', '1')
    setOnboarded(true)
  }, [])
  const setSession = useCallback((s: Session | null) => setSessionState(s), [])
  const signOut = useCallback(async () => {
    await authService.signOut()
    setSessionState(null)
  }, [])

  const value = useMemo<AppState>(
    () => ({
      theme,
      setTheme,
      locale,
      setLocale,
      t: (key) => translate(locale, key),
      session,
      setSession,
      onboarded,
      completeOnboarding,
      signOut,
    }),
    [theme, setTheme, locale, setLocale, session, setSession, onboarded, completeOnboarding, signOut],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp must be used inside AppProvider')
  return v
}
