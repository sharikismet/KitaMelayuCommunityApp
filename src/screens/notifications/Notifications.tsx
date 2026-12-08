import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Bell, BellRing, CheckCheck, X } from 'lucide-react'
import { useNotifications } from '@/app/Notifications'
import { useApp } from '@/app/AppContext'
import {registerPushDevice,disablePushDevice,pushRegistrationStatus} from '@/lib/pushRegistration'
import { notificationService, type AppNotification } from '@/services/notifications'
import { relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import {enableDeviceNotifications,nativePlugins} from '@/lib/nativeDevice'

export function Notifications() {
  return (
    <GuestGate title="Notifications" body="Sign in to receive Janazah alerts and updates on your submissions.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { refresh, version, unread } = useNotifications()
  const toast = useToast()
  const nav = useNavigate()
  const [items, setItems] = useState<AppNotification[] | null>(null)
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setError(undefined)
    notificationService
      .list()
      .then(setItems)
      .catch((e: Error) => setError(e.message))
  }, [version, attempt])

  const open = async (n: AppNotification) => {
    if (!n.read_at) {
      setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)) ?? null)
      void notificationService.markRead([n.id]).then(refresh)
    }
    if (n.link) nav(n.link)
  }
  const markAll = async () => {
    try {
      await notificationService.markRead()
      setItems((prev) => prev?.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })) ?? null)
      void refresh()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const remove = async (n: AppNotification) => {
    try {
      await notificationService.remove(n.id)
      setItems((prev) => prev?.filter((x) => x.id !== n.id) ?? null)
      void refresh()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        right={
          <Link to="/janazah/alerts" aria-label="Alert preferences" className="grid size-10 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-gold">
            <BellRing className="size-[1.1rem]" />
          </Link>
        }
      />
      <Page className="py-6 pb-14">
        {nativePlugins()?.PushNotifications&&<PushDeviceControls/>}
        {nativePlugins()?.LocalNotifications&&<Card className="mb-4 p-4"><p className="text-sm font-medium">Device notifications</p><p className="mt-1 text-xs text-silver">Allow private, generic device alerts for updates received while the app is connected. Background push is not configured yet.</p><Button className="mt-3" size="sm" variant="outline" onClick={async()=>{try{toast(await enableDeviceNotifications()?'Device notifications allowed':'Notifications not allowed. Check Android app settings.')}catch{toast('Could not request notification permission.')}}}>Enable device notifications</Button></Card>}
        {unread > 0 && (
          <div className="mb-4 flex justify-end">
            <Button size="sm" variant="ghost" icon={<CheckCheck className="size-3.5" />} onClick={markAll}>
              Mark all as read
            </Button>
          </div>
        )}
        {error && <ErrorState message={error} onRetry={() => setAttempt((a) => a + 1)} />}
        {!items && !error && <Skeleton className="h-64 rounded-card" />}
        {items && items.length === 0 && (
          <EmptyState
            icon={<Bell className="size-5" strokeWidth={1.5} />}
            title="No notifications"
            body="Updates on your submissions and Janazah alerts for your districts will appear here."
            action={
              <Link to="/janazah/alerts">
                <Button variant="outline" size="sm">
                  Choose districts
                </Button>
              </Link>
            }
          />
        )}
        {items && items.length > 0 && (
          <Card className="divide-y divide-gunmetal">
            {items.map((n) => (
              <div key={n.id} className={cn('flex items-start gap-3 px-4 py-4', !n.read_at && 'bg-gold/[0.035]')}>
                <span className={cn('mt-2 size-1.5 shrink-0 rotate-45', n.read_at ? 'bg-transparent' : 'bg-gold')} />
                <button onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                  <p className={cn('text-[0.9rem]', n.read_at ? 'text-pearl/80' : 'font-medium text-pearl')}>{n.title}</p>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-silver">{n.body}</p>}
                  <p className="mt-1 text-[0.65rem] text-silver">{relative(n.created_at)}</p>
                </button>
                <button onClick={() => remove(n)} aria-label="Dismiss" className="grid size-8 shrink-0 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </Card>
        )}
      </Page>
    </>
  )
}

function PushDeviceControls(){
 const uid=useApp().session?.user?.id
 const toast=useToast()
 const [registered,setRegistered]=useState<boolean|null>(null)
 const [busy,setBusy]=useState(false)
 useEffect(()=>{
  let active=true
  setRegistered(null)
  if(uid)void pushRegistrationStatus(uid).then(v=>{if(active)setRegistered(v)}).catch(()=>{})
  return()=>{active=false}
 },[uid])
 if(!uid)return null
 return <Card className="mb-4 p-4">
  <p className="text-sm font-medium">Background notifications (beta)</p>
  <p className="mt-1 text-xs text-silver">Register this device privately with your current account. Remote delivery is not yet enabled. {registered===null?'Registration status unavailable.':registered?'Device registered.':'Device not registered.'}</p>
  <div className="mt-3 flex flex-wrap gap-2">
   <Button type="button" size="sm" variant="outline" loading={busy} disabled={busy} onClick={async()=>{setBusy(true);try{await registerPushDevice(uid);setRegistered(true);toast('Device registered. Background delivery is not enabled yet.')}catch(e){toast((e as Error).message)}finally{setBusy(false)}}}>{registered?'Refresh registration':'Register device'}</Button>
   <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={async()=>{setBusy(true);try{await disablePushDevice(uid);setRegistered(false);toast('Device unregistered')}catch(e){toast((e as Error).message)}finally{setBusy(false)}}}>Unregister device</Button>
  </div>
 </Card>
}
