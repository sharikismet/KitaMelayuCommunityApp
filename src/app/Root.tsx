import { useCallback, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { useApp } from './AppContext'
import { Splash } from '@/screens/Splash'

/** Top-level route: plays the splash once per launch and routes recovery links. */
export function Root() {
  const [splash, setSplash] = useState(() => !sessionStorage.getItem('km.splashed'))
  const { ready, recovery } = useApp()
  const location = useLocation()
  const done = useCallback(() => {
    sessionStorage.setItem('km.splashed', '1')
    setSplash(false)
  }, [])
  return (
    <>
      {recovery && ready && location.pathname !== '/auth/reset' ? <Navigate to="/auth/reset" replace /> : ready ? <Outlet /> : <div className="min-h-dvh bg-obsidian" />}
      {(splash || !ready) && <Splash onDone={done} />}
    </>
  )
}

/** Guards the main app: onboarding first, then sign-in or guest. */
export function RequireSession() {
  const { onboarded, session } = useApp()
  const location = useLocation()
  if (!onboarded && !session) return <Navigate to="/welcome" replace />
  if (!session) return <Navigate to="/auth/login" replace state={{ from: location.pathname }} />
  if (session.user && !session.user.emailVerified) return <Navigate to="/auth/verify" replace state={{ email: session.user.email }} />
  return <Outlet />
}
