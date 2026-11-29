import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { CheckCircle2, Download, Search, ShieldAlert, Undo2, UserCheck, XCircle } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { eventService, type Attendee, type KitaEvent } from '@/services/events'
import { associationService, canOrganize } from '@/services/associations'
import { formatRange, formatTime } from '@/lib/colombo'
import { downloadFile } from '@/lib/ics'
import { parseTicket } from '@/lib/qr'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { QrScanner } from '@/components/ui/QrScanner'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'

type Result = { ok: boolean; title: string; detail?: string }

export function EventManage() {
  return (
    <GuestGate title="Attendance" body="Sign in as an organiser to manage attendance.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id ?? ''
  const [event, setEvent] = useState<KitaEvent | null>(null)
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [attendees, setAttendees] = useState<Attendee[] | null>(null)
  const [error, setError] = useState<string>()
  const [tab, setTab] = useState<'checkin' | 'attendees'>('checkin')
  const [code, setCode] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [checking, setChecking] = useState(false)
  const [filter, setFilter] = useState('')

  const loadAttendees = useCallback(async () => {
    try {
      setAttendees(await eventService.attendees(id))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])

  useEffect(() => {
    ;(async () => {
      try {
        const e = await eventService.get(id)
        setEvent(e)
        if (!e) return setAllowed(false)
        const m = await associationService.membership(e.association_id, uid)
        const ok = m?.status === 'active' && canOrganize(m.role)
        setAllowed(ok)
        if (ok) await loadAttendees()
      } catch (err) {
        setError((err as Error).message)
      }
    })()
  }, [id, uid, loadAttendees])

  const submitCode = useCallback(
    async (raw: string) => {
      const ticket = parseTicket(raw)
      if (!ticket) return setResult({ ok: false, title: 'Not a Kita ticket', detail: 'Check the code and try again.' })
      setChecking(true)
      try {
        const r = await eventService.checkIn(id, ticket)
        if (r.result === 'checked_in') {
          setResult({ ok: true, title: `Welcome, ${r.name ?? 'guest'}`, detail: `Checked in at ${formatTime(r.checked_in_at)}` })
          navigator.vibrate?.(80)
        } else {
          setResult({ ok: false, title: 'Ticket already used', detail: `${r.name ?? 'This ticket'} checked in at ${formatTime(r.checked_in_at)}` })
          navigator.vibrate?.([60, 60, 60])
        }
        setCode('')
        void loadAttendees()
      } catch (e) {
        setResult({ ok: false, title: 'Not admitted', detail: (e as Error).message })
      } finally {
        setChecking(false)
      }
    },
    [id, loadAttendees],
  )

  const manual = (e: FormEvent) => {
    e.preventDefault()
    void submitCode(code)
  }

  const toggle = async (a: Attendee) => {
    try {
      await eventService.setCheckIn(id, a.user_id, !a.checked_in_at)
      toast(a.checked_in_at ? 'Check-in undone' : `${a.full_name} checked in`)
      void loadAttendees()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const exportCsv = () => {
    if (!attendees || !event) return
    const rows = [['Name', 'Status', 'Registered', 'Checked in'], ...attendees.map((a) => [a.full_name, a.status, a.registered_at, a.checked_in_at ?? ''])]
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    downloadFile(`attendees-${event.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`, csv, 'text/csv')
  }

  const stats = useMemo(() => {
    const list = attendees ?? []
    return { confirmed: list.filter((a) => a.status === 'confirmed').length, waiting: list.filter((a) => a.status === 'waitlisted').length, inside: list.filter((a) => a.checked_in_at).length }
  }, [attendees])
  const shown = (attendees ?? []).filter((a) => a.full_name.toLowerCase().includes(filter.trim().toLowerCase()))

  if (allowed === false)
    return (
      <>
        <PageHeader title="Attendance" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Organisers only" body="Registrations and check-in are managed by the owner, president and event organisers of the event’s organisation." />
        </Page>
      </>
    )

  return (
    <>
      <PageHeader title="Attendance" />
      <Page className="py-6 pb-14">
        {error && <ErrorState message={error} />}
        {(!event || allowed === null) && !error && <Skeleton className="h-96 rounded-card" />}
        {event && allowed && (
          <>
            <Link to={`/events/${event.id}`} className="block">
              <p className="font-medium">{event.title}</p>
              <p className="text-xs text-silver">{formatRange(event.starts_at, event.end_at)}</p>
            </Link>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center">
              {[
                [`${stats.confirmed}${event.capacity ? `/${event.capacity}` : ''}`, 'Confirmed'],
                [stats.waiting, 'Waiting'],
                [stats.inside, 'Checked in'],
              ].map(([n, l]) => (
                <Card key={String(l)} className="py-3">
                  <p className="font-display text-xl font-semibold">{n}</p>
                  <p className="text-[0.6rem] uppercase tracking-[0.16em] text-silver">{l}</p>
                </Card>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <Chip active={tab === 'checkin'} onClick={() => setTab('checkin')}>
                Check-in
              </Chip>
              <Chip active={tab === 'attendees'} onClick={() => setTab('attendees')}>
                Attendees
              </Chip>
            </div>

            {tab === 'checkin' && (
              <div className="mt-5 flex flex-col gap-5">
                {event.status !== 'approved' ? (
                  <p className="text-sm text-silver">Check-in is available once the event is published{event.status === 'cancelled' ? ' — this event was cancelled' : ''}.</p>
                ) : (
                  <>
                    <QrScanner onCode={submitCode} paused={checking} />
                    {result && (
                      <Card className={cn('flex items-start gap-3 p-4', result.ok ? 'border-gold/50' : 'border-red-400/40')} role="status">
                        {result.ok ? <CheckCircle2 className="size-6 shrink-0 text-gold" /> : <XCircle className="size-6 shrink-0 text-red-300" />}
                        <div>
                          <p className="font-medium">{result.title}</p>
                          {result.detail && <p className="text-sm text-silver">{result.detail}</p>}
                        </div>
                      </Card>
                    )}
                    <form onSubmit={manual} className="flex items-end gap-2">
                      <Field className="flex-1" label="Ticket code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" />
                      <Button type="submit" loading={checking} disabled={!code.trim()} className="mb-0.5">
                        Check in
                      </Button>
                    </form>
                  </>
                )}
              </div>
            )}

            {tab === 'attendees' && (
              <div className="mt-5">
                <div className="flex items-center gap-2">
                  <label className="flex h-11 flex-1 items-center gap-2 rounded-2xl border border-gunmetal bg-carbon px-3">
                    <Search className="size-4 text-silver" />
                    <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find attendee" aria-label="Find attendee" className="w-full bg-transparent text-sm outline-none" />
                  </label>
                  <Button size="sm" variant="outline" icon={<Download className="size-3.5" />} onClick={exportCsv} disabled={!attendees?.length}>
                    CSV
                  </Button>
                </div>
                <Card className="mt-4 divide-y divide-gunmetal">
                  {attendees === null && <Skeleton className="m-4 h-24" />}
                  {attendees?.length === 0 && <EmptyState title="No registrations yet" />}
                  {shown.map((a) => (
                    <div key={a.user_id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{a.full_name}</p>
                        <p className="text-[0.68rem] text-silver">{a.status === 'waitlisted' ? 'Waiting list' : a.checked_in_at ? `Checked in ${formatTime(a.checked_in_at)}` : 'Confirmed'}</p>
                      </div>
                      {a.status === 'confirmed' && a.user_id !== uid && event.status === 'approved' && (
                        <Button size="sm" variant={a.checked_in_at ? 'ghost' : 'outline'} icon={a.checked_in_at ? <Undo2 className="size-3.5" /> : <UserCheck className="size-3.5" />} onClick={() => toggle(a)}>
                          {a.checked_in_at ? 'Undo' : 'Check in'}
                        </Button>
                      )}
                    </div>
                  ))}
                </Card>
              </div>
            )}
          </>
        )}
      </Page>
    </>
  )
}
