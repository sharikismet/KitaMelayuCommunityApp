import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useApp } from './AppContext'
import { nativePlugins } from '@/lib/nativeDevice'
import { Splash } from '@/screens/Splash'

/** Top-level route: plays the splash once per launch and routes recovery links. */
export function Root() {
  const [splash, setSplash] = useState(() => !sessionStorage.getItem('km.splashed'))
  const { ready, recovery } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const currentPath = useRef(location.pathname)
  currentPath.current = location.pathname
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [location.pathname, ready])
  useEffect(() => {
    const app = nativePlugins()?.App
    if (!app) return
    let disposed = false
    const handle = app.addListener('backButton', ({ canGoBack }) => {
      if (disposed) return
      const path = currentPath.current
      if (canGoBack && Number(window.history.state?.idx ?? 0) > 0) navigate(-1)
      else if (path !== '/' && !path.startsWith('/auth/') && path !== '/welcome') navigate('/', { replace: true })
      else if (path.startsWith('/auth/') && path !== '/auth/login') navigate('/auth/login', { replace: true })
    })
    void handle.catch(() => {})
    return () => { disposed = true; void handle.then(h => h.remove()).catch(() => {}) }
  }, [navigate])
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
