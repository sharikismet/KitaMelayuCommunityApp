import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Bookmark, Ticket } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { eventService } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { formatRange } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { EventCover, EventRow } from './shared'

export function MyEvents() {
  return (
    <GuestGate title="My events" body="Sign in to see your registrations and saved events.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { session } = useApp()
  const uid = session?.user?.id ?? ''
  const [params, setParams] = useSearchParams()
  const [tab, setTabState] = useState<'registrations' | 'saved'>(params.get('tab') === 'saved' ? 'saved' : 'registrations')
  const setTab = (t: 'registrations' | 'saved') => {
    setTabState(t)
    setParams(t === 'saved' ? { tab: 'saved' } : {}, { replace: true })
  }
  const regs = useAsync(() => eventService.myRegistrations(uid), [uid])
  const saved = useAsync(() => (tab === 'saved' ? eventService.saved(uid) : Promise.resolve([])), [uid, tab])
  const covers = useMedia([...(regs.data ?? []).map((r) => r.event.cover_path), ...(saved.data ?? []).map((e) => e.cover_path)])
  const now = Date.now()
  const upcoming = (regs.data ?? []).filter((r) => new Date(r.event.end_at ?? r.event.starts_at).getTime() >= now)
  const past = (regs.data ?? []).filter((r) => new Date(r.event.end_at ?? r.event.starts_at).getTime() < now)

  return (
    <>
      <PageHeader title="My events & tickets" />
      <Page className="py-6 pb-14">
        <div className="flex gap-2">
          <Chip active={tab === 'registrations'} onClick={() => setTab('registrations')}>
            Registrations
          </Chip>
          <Chip active={tab === 'saved'} onClick={() => setTab('saved')}>
            Saved
          </Chip>
        </div>
        <div className="mt-5 flex flex-col gap-3">
          {tab === 'registrations' && (
            <>
              {regs.loading && <Skeleton className="h-32 rounded-card" />}
              {regs.error && <ErrorState message={regs.error.message} onRetry={regs.reload} />}
              {regs.data?.length === 0 && (
                <EmptyState icon={<Ticket className="size-5" strokeWidth={1.5} />} title="No registrations yet" body="Events you register for appear here with your ticket." action={<Link to="/events"><Button variant="outline">Discover events</Button></Link>} />
              )}
              {[...upcoming, ...past].map(({ reg, event: e }) => (
                <Link key={e.id} to={reg.status === 'confirmed' ? `/events/${e.id}/ticket` : `/events/${e.id}`}>
                  <Card className="flex gap-4 p-3 transition-colors hover:border-gold/40">
                    <EventCover e={e} url={covers[e.cover_path ?? '']} rounded="rounded-2xl" className="size-20 shrink-0" />
                    <div className="min-w-0 flex-1 py-1">
                      <p className="line-clamp-1 font-medium">{e.title}</p>
                      <p className="mt-0.5 text-xs text-silver">{formatRange(e.starts_at, e.end_at)}</p>
                      <p className="mt-2 text-[0.65rem] uppercase tracking-[0.16em] text-gold">
                        {e.status === 'cancelled' ? 'Event cancelled' : reg.checked_in_at ? 'Attended' : reg.status === 'confirmed' ? 'Ticket ready' : 'Waiting list'}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </>
          )}
          {tab === 'saved' && (
            <>
              {saved.loading && <Skeleton className="h-32 rounded-card" />}
              {saved.error && <ErrorState message={saved.error.message} onRetry={saved.reload} />}
              {saved.data?.length === 0 && !saved.loading && <EmptyState icon={<Bookmark className="size-5" strokeWidth={1.5} />} title="No saved events" body="Tap the bookmark on any event to keep it here." />}
              {saved.data?.map((e) => <EventRow key={e.id} e={e} cover={covers[e.cover_path ?? '']} />)}
            </>
          )}
        </div>
      </Page>
    </>
  )
}
