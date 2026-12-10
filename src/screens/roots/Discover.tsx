import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Search, Sparkles, X } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { fullName, lifespan } from '@/lib/genealogy'
import { rootsService, type Person, type PublicRecord, type Suggestion } from '@/services/roots'
import { DirectorySearch } from './Directory'
import { CompareRecords, Reasons, RequestLinkSheet } from './records'
import { Note, RootsKeyed, useRun } from './shared'

export function DiscoverPage() {
  return (
    <RootsKeyed>
      <Discover />
    </RootsKeyed>
  )
}

function Discover() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'directory' ? 'directory' : params.get('tab') === 'search' ? 'search' : 'suggestions'
  return (
    <>
      <PageHeader title="Discover relatives" />
      <Page className="py-5 pb-16">
        <div className="mb-5 flex flex-wrap gap-2">
          <Chip active={tab === 'suggestions'} onClick={() => setParams({}, { replace: true })}>Potential matches</Chip>
          <Chip active={tab === 'search'} onClick={() => setParams({ tab: 'search' }, { replace: true })}>Search ancestors</Chip>
          <Chip active={tab === 'directory'} onClick={() => setParams({tab:'directory'},{replace:true})}>Search surnames</Chip>
        </div>
        <div className="mb-5"><Note>Search shared family branches, authorised historical ancestors and living adults who explicitly share their confirmed records. Private relatives and children remain hidden. A matching surname is a lead, not a confirmed relationship.</Note></div>
        {tab === 'suggestions' ? <Suggestions /> : tab==='directory'?<DirectorySearch key={params.get('surname')??''}/>:<SearchTab />}
      </Page>
    </>
  )
}

function Suggestions() {
  const q = useAsync(() => rootsService.suggestions(), [])
  const run = useRun()
  const [req, setReq] = useState<Suggestion | null>(null)
  const groups = useMemo(() => {
    const m = new Map<string, Suggestion[]>()
    for (const s of q.data ?? []) m.set(s.family_key, [...(m.get(s.family_key) ?? []), s])
    return [...m.values()]
  }, [q.data])
  if (q.loading && !q.data) return <Skeleton className="h-48" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  if (!groups.length)
    return <EmptyState icon={<Sparkles className="size-5" strokeWidth={1.5} />} title="No potential matches yet" body="As more families add discoverable ancestors, Kita Roots compares them with the deceased ancestors in trees you own and suggests possible matches here." />
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g, i) => (
        <section key={g[0].family_key} aria-label={`Potential relatives ${i + 1}`}>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">
            Another family · {g.length} possible shared ancestor{g.length === 1 ? '' : 's'}
          </h2>
          <div className="flex flex-col gap-3">
            {g.map((s) => (
              <Card key={s.id} gold={s.strength === 'strong'} className="flex flex-col gap-4 p-5">
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-silver">Potential matching historical record</p>
                <CompareRecords mine={s.mine} theirs={s.candidate} mineLabel={`Your record · ${s.mine.tree_name ?? ''}`} />
                <Reasons reasons={s.reasons} strength={s.strength} />
                <div className="flex flex-wrap gap-2">
                  {s.request_status && s.request_status !== 'declined' && s.request_status !== 'cancelled' ? (
                    <span className="text-xs text-gold">Connection request {s.request_status.replace('_', ' ')}</span>
                  ) : (
                    <Button size="sm" onClick={() => setReq(s)}>Request connection</Button>
                  )}
                  <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => run(() => rootsService.dismissSuggestion(s.id), 'Suggestion dismissed').then(q.reload)}>Not the same person</Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      ))}
      <RequestLinkSheet open={!!req} onClose={() => setReq(null)} candidate={req?.candidate ?? null} defaultFrom={req?.mine ?? null} onSent={q.reload} />
    </div>
  )
}

function SearchTab() {
  const [f, setF] = useState({ given_name: '', surname: '', alt: '', birth_year: '', death_year: '', village: '', district: '', birth_place: '' })
  const [res, setRes] = useState<PublicRecord[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [req, setReq] = useState<PublicRecord | null>(null)
  const own = useAsync(async () => {
    const trees = (await rootsService.trees()).filter((t) => t.role === 'owner')
    const all: Person[] = []
    for (const t of trees) all.push(...(await rootsService.tree(t.id)).persons.filter((p) => p.living_status === 'deceased').map((p) => ({ ...p, tree_name: t.name })))
    return all
  }, [])
  const search = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const { alt, ...rest } = f
      setRes(await rootsService.discover({ ...rest, alt_names: alt ? alt.split(',').map((s) => s.trim()) : [], birth_year: f.birth_year || null, death_year: f.death_year || null }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4 p-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Given name" value={f.given_name} onChange={set('given_name')} />
          <Field label="Surname" value={f.surname} onChange={set('surname')} />
        </div>
        <Field label="Other spellings" hint="Separate with commas" value={f.alt} onChange={set('alt')} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Birth year (approx.)" inputMode="numeric" value={f.birth_year} onChange={set('birth_year')} />
          <Field label="Death year (approx.)" inputMode="numeric" value={f.death_year} onChange={set('death_year')} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ancestral village or town" value={f.village} onChange={set('village')} />
          <Field label="District" value={f.district} onChange={set('district')} />
        </div>
        <Field label="Birthplace" value={f.birth_place} onChange={set('birth_place')} />
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button icon={<Search className="size-4" />} loading={busy} onClick={search}>Search discoverable ancestors</Button>
        <p className="text-[0.7rem] text-silver">A given name plus at least one more detail is required. Searches are limited to protect families’ records.</p>
      </Card>
      {res && res.length === 0 && <EmptyState title="No discoverable records matched" body="That doesn’t mean there is no connection — many families haven’t shared their ancestors yet. Try other spellings or fewer details." />}
      {res?.map((r) => (
        <Card key={r.id} className="flex flex-col gap-3 p-5">
          <div>
            <p className="font-medium">{fullName(r)}</p>
            <p className="text-xs text-silver">{lifespan({ ...r, living_status: 'deceased' })}{r.ancestral_village ? ` · ${r.ancestral_village}` : ''}{r.ancestral_district ? `, ${r.ancestral_district}` : ''}</p>
          </div>
          {r.reasons && <Reasons reasons={r.reasons} strength={r.strength} />}
          <Button size="sm" variant="outline" className="self-start" disabled={!own.data?.length} onClick={() => setReq(r)}>Request connection</Button>
          {own.data && !own.data.length && <p className="text-[0.7rem] text-silver">Add the matching deceased ancestor to a tree you own to request a connection.</p>}
        </Card>
      ))}
      <RequestLinkSheet open={!!req} onClose={() => setReq(null)} candidate={req} fromOptions={own.data ?? []} onSent={() => setRes(null)} />
    </div>
  )
}
