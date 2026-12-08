import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from './AppContext'
import { supabase } from '@/lib/supabase'
import { notificationService } from '@/services/notifications'
import { eventService } from '@/services/events'
import { matrimonyService } from '@/services/matrimony'
import { communityService } from '@/services/community'
import {showDeviceNotification,nativePlugins,FIRST_LAUNCH_PERMISSIONS_EVENT} from '@/lib/nativeDevice'
import {cancelPushRegistration,syncPushForAccount} from '@/lib/pushRegistration'

type Ctx = { unread: number; unreadMessages: number; refresh: () => Promise<void>; version: number }
const NotificationsCtx = createContext<Ctx>({ unread: 0, unreadMessages: 0, refresh: async () => {}, version: 0 })

/** Dispatched after a conversation is marked read so badges update immediately. */
export const MESSAGES_READ_EVENT = 'km:messages-read'

/** Unread badge kept fresh via Supabase Realtime, with focus refresh as a fallback. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session } = useApp()
  const userId = session?.user?.id
  // Account boundaries remount the notification scope and its private screen state.
  return <AccountNotifications key={userId ?? 'guest'} userId={userId}>{children}</AccountNotifications>
}

function AccountNotifications({userId,children}:{userId:string|undefined;children:ReactNode}) {
  const [unread, setUnread] = useState(0)
  const [unreadMessages, setUnreadMessages] = useState(0)
  const [version, setVersion] = useState(0)
  const notificationRequest = useRef(0)
  const messageRequest = useRef(0)
  const active = useRef(false)

  const refreshMessages = useCallback(async () => {
    if (!active.current || !userId) return
    const ticket=++messageRequest.current
    const [matrimony,community]=await Promise.all([matrimonyService.unreadTotal().catch(()=>0),communityService.unread().catch(()=>0)])
    if(active.current && ticket===messageRequest.current) setUnreadMessages(matrimony+community)
  }, [userId])
  const refresh = useCallback(async () => {
    if (!active.current || !userId) return
    const ticket=++notificationRequest.current
    const [n] = await Promise.all([notificationService.unreadCount().catch(()=>0), refreshMessages()])
    if(active.current && ticket===notificationRequest.current) setUnread(n)
  }, [userId, refreshMessages])

  useEffect(()=>{
    if(!userId||!nativePlugins()?.PushNotifications)return
    const sync=()=>{if(document.visibilityState==='visible')void syncPushForAccount(userId).catch(()=>{})}
    // Silent account registration; first-launch permissions are independent of sign-in.
    const startup=setTimeout(sync,600)
    document.addEventListener('visibilitychange',sync)
    window.addEventListener('online',sync)
    window.addEventListener(FIRST_LAUNCH_PERMISSIONS_EVENT,sync)
    const refreshTimer=setInterval(sync,5*60*1000)
    return()=>{clearTimeout(startup);clearInterval(refreshTimer);document.removeEventListener('visibilitychange',sync);window.removeEventListener('online',sync);window.removeEventListener(FIRST_LAUNCH_PERMISSIONS_EVENT,sync);cancelPushRegistration()}
  },[userId])

  useEffect(() => {
    active.current=true
    // Never carry one account's counts into another.
    setUnread(0)
    setUnreadMessages(0)
    void refresh()
    if (!userId) return () => { active.current=false; ++notificationRequest.current; ++messageRequest.current }
    // Fallback reminder trigger (idempotent server function) when pg_cron is not enabled.
    const last = Number(localStorage.getItem('km.reminders') ?? 0)
    if (Date.now() - last > 15 * 60 * 1000) {
      localStorage.setItem('km.reminders', String(Date.now()))
      void eventService.nudgeReminders().catch(() => {})
    }
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (payload) => {
        if (!active.current) return
        if(payload?.eventType==='INSERT'&&payload.new?.user_id===userId&&document.visibilityState==='visible')void showDeviceNotification(payload.new.kind).catch(()=>{})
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
      active.current=false
      ++notificationRequest.current
      ++messageRequest.current
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener(MESSAGES_READ_EVENT, onRead)
      clearInterval(timer)
    }
  }, [userId, refresh, refreshMessages])

  return <NotificationsCtx.Provider value={{ unread, unreadMessages, refresh, version }}>{children}</NotificationsCtx.Provider>
}

export const useNotifications = () => useContext(NotificationsCtx)
