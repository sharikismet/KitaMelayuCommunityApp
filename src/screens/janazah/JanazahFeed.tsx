import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { BellRing, ClipboardList, Clock, FilePlus2, MapPin, Search, ShieldCheck } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { janazahService, RECENT_DAYS, type Janazah } from '@/services/janazah'
import { DISTRICTS } from '@/data/districts'
import { formatDate } from '@/lib/colombo'
import { Page } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, Chip, EmptyState, ErrorState, Eyebrow, Skeleton } from '@/components/ui/primitives'
import { canModerate, InnaLillah, prayerLine, VerifiedMark } from './shared'

export function JanazahFeed() {
  const { session } = useApp()
  const member = session?.kind === 'user'
  const [scope, setScope] = useState<'recent' | 'archive'>('recent')
  const [district, setDistrict] = useState('')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Janazah[]>([])
  const [page, setPage] = useState(0)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Debounce the name search.
  useEffect(() => {
    const t = setTimeout(() => setQ(query), 300)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    janazahService
      .list({ scope, district: district || undefined, q, page })
      .then((r) => {
        if (!alive) return
        setItems((prev) => (page === 0 ? r.items : [...prev, ...r.items]))
        setMore(r.more)
      })
      .catch((e: Error) => alive && setError(e))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [scope, district, q, page, attempt])

  const reset = (fn: () => void) => {
    setPage(0)
    fn()
  }

  return (
    <div className="pt-safe">
      <Page className="pt-8 lg:pt-12">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Eyebrow>Janazah</Eyebrow>
            <h1 className="mt-2 text-[1.85rem] font-semibold">Janazah announcements</h1>
          </div>
        </div>
        <InnaLillah className="mt-4" />
        <p className="text-xs text-silver">Indeed, to Allah we belong and to Him we shall return.</p>

        <div className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Link to={member ? '/janazah/new' : '/auth/login'} className="sm:flex-none">
            <Button size="sm" block icon={<FilePlus2 className="size-3.5" />}>
              Submit announcement
            </Button>
          </Link>
          {member && (
            <Link to="/janazah/mine">
              <Button size="sm" variant="outline" block icon={<ClipboardList className="size-3.5" />}>
                My submissions
              </Button>
            </Link>
          )}
          {member && (
            <Link to="/janazah/alerts">
              <Button size="sm" variant="outline" block icon={<BellRing className="size-3.5" />}>
                District alerts
              </Button>
            </Link>
          )}
          {canModerate(session) && (
            <Link to="/janazah/moderation">
              <Button size="sm" variant="outline" block icon={<ShieldCheck className="size-3.5" />}>
                Moderation
              </Button>
            </Link>
          )}
        </div>

        <label className="mt-6 flex h-[3.25rem] items-center gap-3 rounded-2xl border border-gunmetal bg-carbon px-4 focus-within:border-gold/50">
          <Search className="size-4 text-silver" />
          <input
            value={query}
            onChange={(e) => reset(() => setQuery(e.target.value))}
            placeholder="Search by name of the deceased"
            aria-label="Search by name"
            className="w-full bg-transparent text-[0.95rem] outline-none placeholder:text-silver/70"
          />
        </label>

        <div className="mt-4 flex items-center gap-3">
          <div className="flex gap-2" role="tablist" aria-label="Period">
            <Chip active={scope === 'recent'} onClick={() => reset(() => setScope('recent'))}>
              Recent
            </Chip>
            <Chip active={scope === 'archive'} onClick={() => reset(() => setScope('archive'))}>
              Archive
            </Chip>
          </div>
          <select
            value={district}
            onChange={(e) => reset(() => setDistrict(e.target.value))}
            aria-label="Filter by district"
            className="h-9 min-w-0 flex-1 rounded-pill border border-gunmetal bg-carbon px-4 text-[0.78rem] text-pearl outline-none focus:border-gold/50"
          >
            <option value="">All districts</option>
            {DISTRICTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
        <p className="mt-3 text-[0.7rem] text-silver">
          {scope === 'recent' ? `Published within the last ${RECENT_DAYS} days.` : `Memorial archive — published more than ${RECENT_DAYS} days ago.`} Times shown in Sri Lanka time.
        </p>

        <div className="mt-5 flex flex-col gap-3 pb-12">
          {error && <ErrorState message={error.message} onRetry={() => setAttempt((a) => a + 1)} />}
          {!error && items.map((j) => <JanazahListItem key={j.id} j={j} />)}
          {loading &&
            [0, 1, 2].map((i) => (
              <Card key={i} className="space-y-3 p-5">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-3/4" />
              </Card>
            ))}
          {!loading && !error && items.length === 0 && (
            <EmptyState
              icon={<Clock className="size-5" strokeWidth={1.5} />}
              title={q || district ? 'No matching announcements' : scope === 'recent' ? 'No recent announcements' : 'The archive is empty'}
              body={q || district ? 'Try another name or district.' : 'Verified Janazah announcements will appear here once published.'}
            />
          )}
          {more && !loading && (
            <Button variant="ghost" className="border border-gunmetal" onClick={() => setPage((p) => p + 1)}>
              Show more
            </Button>
          )}
        </div>
      </Page>
    </div>
  )
}

export function JanazahListItem({ j }: { j: Janazah }) {
  return (
    <Link to={`/janazah/${j.id}`} className="block">
      <Card className="p-5 transition-colors hover:border-gold/30">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display text-[1rem] font-medium text-pearl">{j.deceased_name}</p>
            <p className="mt-0.5 text-xs text-silver">
              {[j.age ? `Aged ${j.age}` : null, j.residential_area, j.district].filter(Boolean).join(' · ')}
            </p>
          </div>
          <VerifiedMark j={j} className="mt-1" />
        </div>
        <p className="mt-2 text-xs text-silver">Returned to Allah on {formatDate(j.date_of_death)}</p>
        <div className="mt-3 flex flex-col gap-1.5 border-t border-gunmetal pt-3 text-[0.8rem] text-silver">
          <span className="flex items-start gap-2">
            <Clock className="mt-0.5 size-3.5 shrink-0 text-gold" strokeWidth={1.6} /> Janazah prayer · {prayerLine(j)}
          </span>
          {j.mosque && (
            <span className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-gold" strokeWidth={1.6} /> {j.mosque}
            </span>
          )}
        </div>
      </Card>
    </Link>
  )
}
