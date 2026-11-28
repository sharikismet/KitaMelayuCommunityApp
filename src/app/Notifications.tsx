import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useApp } from './AppContext'
import { supabase } from '@/lib/supabase'
import { notificationService } from '@/services/notifications'

type Ctx = { unread: number; refresh: () => Promise<void>; version: number }
const NotificationsCtx = createContext<Ctx>({ unread: 0, refresh: async () => {}, version: 0 })

/** Unread badge kept fresh via Supabase Realtime, with focus refresh as a fallback. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session } = useApp()
  const userId = session?.user?.id
  const [unread, setUnread] = useState(0)
  const [version, setVersion] = useState(0)

  const refresh = useCallback(async () => {
    if (!userId) return setUnread(0)
    setUnread(await notificationService.unreadCount())
  }, [userId])

  useEffect(() => {
    void refresh()
    if (!userId) return
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => {
        setVersion((v) => v + 1)
        void refresh()
      })
      .subscribe()
    const onFocus = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onFocus)
    const timer = setInterval(() => void refresh(), 120000)
    return () => {
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onFocus)
      clearInterval(timer)
    }
  }, [userId, refresh])

  return <NotificationsCtx.Provider value={{ unread, refresh, version }}>{children}</NotificationsCtx.Provider>
}

export const useNotifications = () => useContext(NotificationsCtx)
