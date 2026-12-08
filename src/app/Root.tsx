import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useApp } from './AppContext'
import { subscribeNativeBack, nativeBackAction, exitNativeApp, requestFirstLaunchPermissions } from '@/lib/nativeDevice'
import { dismissTopSheet } from '@/components/ui/Sheet'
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
    return subscribeNativeBack(({ canGoBack }) => {
    const dialogs=document.querySelectorAll<HTMLDialogElement>('dialog[open]')
    const dialog=dialogs[dialogs.length-1]
    if(!dialog&&dismissTopSheet())return
    const action=nativeBackAction(currentPath.current,canGoBack,Number(window.history.state?.idx??0),!!dialog)
    if(action==='close'){dialog?.close();return}
    if(action==='exit'){void exitNativeApp().catch(()=>{});return}
    if(action==='history')navigate(-1)
    else navigate(action==='login'?'/auth/login':'/',{replace:true})
    })
  }, [navigate])
  useEffect(()=>{
    if(splash||!ready)return
    const timer=window.setTimeout(()=>void requestFirstLaunchPermissions().catch(()=>{}),350)
    return()=>window.clearTimeout(timer)
  },[splash,ready])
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
