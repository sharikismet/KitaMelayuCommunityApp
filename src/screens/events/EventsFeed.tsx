import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CalendarDays, ChevronLeft, ChevronRight, LayoutList, Plus, Search, ShieldCheck, Ticket } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { eventService, CATEGORIES, type KitaEvent } from '@/services/events'
import { associationService, canOrganize } from '@/services/associations'
import { DISTRICTS } from '@/data/districts'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { fromIso, todayColombo, TZ } from '@/lib/colombo'
import { Page } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Chip, EmptyState, ErrorState, Eyebrow, Skeleton } from '@/components/ui/primitives'
import { cn } from '@/lib/asset'
import { EventCard, EventRow } from './shared'

const isStaff = (roles?: string[]) => !!roles?.some((r) => r === 'moderator' || r === 'admin')

export function EventsFeed() {
  const { session } = useApp()
  const uid = session?.user?.id
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming')
  const [district, setDistrict] = useState('')
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [month, setMonth] = useState(() => todayColombo().slice(0, 7))
  const [day, setDay] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setQ(query), 300)
    return () => clearTimeout(t)
  }, [query])

  const organizer = useAsync(async () => (uid ? (await associationService.mine(uid)).some((m) => m.membership.status === 'active' && canOrganize(m.membership.role) && m.association.status === 'approved') : false), [uid])
  const featured = useAsync(() => eventService.featured(), [])

  const range = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
    return { from: `${month}-01T00:00:00+05:30`, to: `${next}-01T00:00:00+05:30` }
  }, [month])

  const list = useAsync(
    () =>
      view === 'calendar'
        ? eventService.list({ scope: 'upcoming', from: new Date(range.from).toISOString(), to: new Date(range.to).toISOString(), q, district, category, limit: 200 })
        : eventService.list({ scope, q, district, category }),
    [view, scope, q, district, category, range.from],
  )
  const covers = useMedia([...(list.data ?? []), ...(featured.data ?? [])].map((e) => e.cover_path))
  const shown = view === 'calendar' && day ? (list.data ?? []).filter((e) => fromIso(e.starts_at).date === day) : list.data ?? []

  return (
    <div className="pt-safe">
      <Page className="pt-8 lg:pt-12">
        <Eyebrow>Kita Events</Eyebrow>
        <h1 className="mt-2 text-[1.85rem] font-semibold">Gatherings & occasions</h1>

        <div className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {session?.kind === 'user' && (
            <Link to="/events/mine">
              <Button size="sm" variant="outline" block icon={<Ticket className="size-3.5" />}>
                My events
              </Button>
            </Link>
          )}
          {organizer.data && (
            <Link to="/events/new">
              <Button size="sm" block icon={<Plus className="size-3.5" />}>
                Create event
              </Button>
            </Link>
          )}
          {isStaff(session?.user?.roles) && (
            <Link to="/events/moderation">
              <Button size="sm" variant="outline" block icon={<ShieldCheck className="size-3.5" />}>
                Event approvals
              </Button>
            </Link>
          )}
        </div>
      </Page>

      {(featured.data?.length ?? 0) > 0 && (
        <section className="mt-8">
          <Page>
            <h2 className="mb-4 text-[1.05rem] font-semibold">Featured</h2>
          </Page>
          <div className="no-scrollbar mx-auto flex max-w-3xl snap-x gap-4 overflow-x-auto px-5 lg:px-8">
            {featured.data!.map((e) => (
              <EventCard key={e.id} e={e} cover={covers[e.cover_path ?? '']} className="w-72 shrink-0 snap-start" />
            ))}
          </div>
        </section>
      )}

      <Page className="mt-8 pb-14">
        <label className="flex h-[3.25rem] items-center gap-3 rounded-2xl border border-gunmetal bg-carbon px-4 focus-within:border-gold/50">
          <Search className="size-4 text-silver" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search events, venues or organisers" aria-label="Search events" className="w-full bg-transparent text-[0.95rem] outline-none placeholder:text-silver/70" />
        </label>

        <div className="mt-4 flex items-center gap-2">
          <div className="flex rounded-pill border border-gunmetal p-0.5" role="tablist" aria-label="View">
            {(['list', 'calendar'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} aria-label={v === 'list' ? 'List view' : 'Calendar view'} onClick={() => setView(v)} className={cn('grid h-8 w-10 place-items-center rounded-pill transition-colors', view === v ? 'bg-gold/15 text-gold' : 'text-silver')}>
                {v === 'list' ? <LayoutList className="size-4" /> : <CalendarDays className="size-4" />}
              </button>
            ))}
          </div>
          {view === 'list' && (
            <>
              <Chip active={scope === 'upcoming'} onClick={() => setScope('upcoming')}>
                Upcoming
              </Chip>
              <Chip active={scope === 'past'} onClick={() => setScope('past')}>
                Past
              </Chip>
            </>
          )}
          <select value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="District" className="h-9 min-w-0 flex-1 rounded-pill border border-gunmetal bg-carbon px-3 text-[0.78rem] text-pearl outline-none focus:border-gold/50">
            <option value="">All districts</option>
            {DISTRICTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
        <div className="no-scrollbar -mx-5 mt-3 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          <Chip active={!category} onClick={() => setCategory('')}>
            All
          </Chip>
          {CATEGORIES.map((c) => (
            <Chip key={c.id} active={category === c.id} onClick={() => setCategory(category === c.id ? '' : c.id)}>
              {c.label}
            </Chip>
          ))}
        </div>

        {view === 'calendar' && <MonthGrid month={month} setMonth={(m) => { setMonth(m); setDay(null) }} events={list.data ?? []} day={day} setDay={setDay} />}

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {list.loading && [0, 1].map((i) => <Skeleton key={i} className="h-72 rounded-card" />)}
          {list.error && (
            <div className="sm:col-span-2">
              <ErrorState message={list.error.message} onRetry={list.reload} />
            </div>
          )}
          {!list.loading && !list.error && shown.length === 0 && (
            <div className="sm:col-span-2">
              <EmptyState
                icon={<CalendarDays className="size-5" strokeWidth={1.5} />}
                title={view === 'calendar' ? (day ? 'Nothing on this day' : 'No events this month') : scope === 'past' ? 'No past events yet' : 'No upcoming events'}
                body={q || district || category ? 'Try a different search or filter.' : 'Events published by verified associations will appear here.'}
              />
            </div>
          )}
          {!list.loading &&
            (view === 'calendar' ? shown.map((e) => <div key={e.id} className="sm:col-span-2"><EventRow e={e} cover={covers[e.cover_path ?? '']} /></div>) : shown.map((e) => <EventCard key={e.id} e={e} cover={covers[e.cover_path ?? '']} />))}
        </div>
        <p className="mt-6 text-center text-[0.7rem] text-silver">All times are shown in Sri Lanka time.</p>
      </Page>
    </div>
  )
}

function MonthGrid({ month, setMonth, events, day, setDay }: { month: string; setMonth: (m: string) => void; events: KitaEvent[]; day: string | null; setDay: (d: string | null) => void }) {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7 // Monday-first
  const byDay = new Map<string, number>()
  for (const e of events) {
    const d = fromIso(e.starts_at).date
    byDay.set(d, (byDay.get(d) ?? 0) + 1)
  }
  const today = todayColombo()
  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1))
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  const title = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00+05:30`))
  return (
    <div className="mt-6 rounded-card border border-gunmetal bg-carbon p-4">
      <div className="mb-3 flex items-center justify-between">
        <button onClick={() => shift(-1)} aria-label="Previous month" className="grid size-9 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
          <ChevronLeft className="size-4" />
        </button>
        <p className="font-display text-sm font-semibold">{title}</p>
        <button onClick={() => shift(1)} aria-label="Next month" className="grid size-9 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[0.62rem] uppercase tracking-[0.12em] text-silver">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }).map((_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: days }).map((_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`
          const count = byDay.get(d) ?? 0
          return (
            <button
              key={d}
              onClick={() => setDay(day === d ? null : d)}
              aria-label={`${d}${count ? `, ${count} events` : ''}`}
              aria-pressed={day === d}
              className={cn(
                'relative flex aspect-square flex-col items-center justify-center rounded-xl text-[0.82rem] normal-case tracking-normal transition-colors',
                day === d ? 'bg-gold text-on-gold' : count ? 'text-pearl hover:bg-gold/10' : 'text-silver/70 hover:bg-pearl/5',
                d === today && day !== d && 'ring-1 ring-gold/50',
              )}
            >
              {i + 1}
              {count > 0 && <span className={cn('absolute bottom-1.5 size-1 rounded-full', day === d ? 'bg-on-gold' : 'bg-gold')} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
