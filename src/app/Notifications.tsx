import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useApp } from './AppContext'
import { supabase } from '@/lib/supabase'
import { notificationService } from '@/services/notifications'
import { eventService } from '@/services/events'
import { matrimonyService } from '@/services/matrimony'
import { communityService } from '@/services/community'

type Ctx = { unread: number; unreadMessages: number; refresh: () => Promise<void>; version: number }
const NotificationsCtx = createContext<Ctx>({ unread: 0, unreadMessages: 0, refresh: async () => {}, version: 0 })

/** Dispatched after a conversation is marked read so badges update immediately. */
export const MESSAGES_READ_EVENT = 'km:messages-read'

/** Unread badge kept fresh via Supabase Realtime, with focus refresh as a fallback. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session } = useApp()
  const userId = session?.user?.id
  const [unread, setUnread] = useState(0)
  const [unreadMessages, setUnreadMessages] = useState(0)
  const [version, setVersion] = useState(0)

  const refreshMessages = useCallback(async () => {
    if (!userId) return setUnreadMessages(0)
    const [matrimony,community]=await Promise.all([matrimonyService.unreadTotal().catch(()=>0),communityService.unread().catch(()=>0)])
    setUnreadMessages(matrimony+community)
  }, [userId])
  const refresh = useCallback(async () => {
    if (!userId) {
      setUnread(0)
      setUnreadMessages(0)
      return
    }
    const [n] = await Promise.all([notificationService.unreadCount(), refreshMessages()])
    setUnread(n)
  }, [userId, refreshMessages])

  useEffect(() => {
    // Never carry one account's counts into another.
    setUnread(0)
    setUnreadMessages(0)
    void refresh()
    if (!userId) return
    // Fallback reminder trigger (idempotent server function) when pg_cron is not enabled.
    const last = Number(localStorage.getItem('km.reminders') ?? 0)
    if (Date.now() - last > 15 * 60 * 1000) {
      localStorage.setItem('km.reminders', String(Date.now()))
      void eventService.nudgeReminders().catch(() => {})
    }
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => {
        setVersion((v) => v + 1)
        void refresh()
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_events', filter: `user_id=eq.${userId}` }, () => {
        void refreshMessages()
      })
      .subscribe()
    const onRead = () => void refreshMessages()
    window.addEventListener(MESSAGES_READ_EVENT, onRead)
    const onFocus = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onFocus)
    const timer = setInterval(() => void refresh(), 120000)
    return () => {
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener(MESSAGES_READ_EVENT, onRead)
      clearInterval(timer)
    }
  }, [userId, refresh, refreshMessages])

  return <NotificationsCtx.Provider value={{ unread, unreadMessages, refresh, version }}>{children}</NotificationsCtx.Provider>
}

export const useNotifications = () => useContext(NotificationsCtx)
