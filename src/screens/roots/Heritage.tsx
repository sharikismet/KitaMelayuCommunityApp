import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Archive, Clock, ExternalLink, FileText, Image as ImageIcon, MapPin, Mic, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Check, Segmented, Select } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useAsync } from '@/hooks/useAsync'
import { fmtDate, fullName } from '@/lib/genealogy'
import { ARCHIVE_TYPES, rootsService, type ArchiveItem, type EventRow, type Person, type PlaceRow, type TreeInfo } from '@/services/roots'
import { Note, ReportButton, RootsKeyed, TreeSelect, useRun, useTreePicker } from './shared'

function Shell({ title, icon, children, empty }: { title: string; icon: React.ReactNode; children: (tree: TreeInfo, persons: Person[]) => React.ReactNode; empty: string }) {
  const { trees, list, id, tree, setTree } = useTreePicker()
  const people = useAsync(() => (id ? rootsService.tree(id).then((t) => t.persons) : Promise.resolve([] as Person[])), [id])
  return (
    <>
      <PageHeader title={title} />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        {trees.loading && !trees.data && <Skeleton className="h-40" />}
        {trees.error && <ErrorState message={trees.error.message} onRetry={trees.reload} />}
        {trees.data && !list.length && <EmptyState icon={icon} title="No family trees yet" body={empty} />}
        <TreeSelect list={list} value={id} onChange={setTree} />
        {tree && children(tree, people.data ?? [])}
      </Page>
    </>
  )
}

const QUAL: [string, string][] = [['exact', 'Exact'], ['about', 'About'], ['before', 'Before'], ['after', 'After'], ['between', 'Range']]
const n = (s: string) => (s.trim() ? Number(s) : null)

function PeoplePicker({ persons, value, onChange }: { persons: Person[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('')
  const list = persons.filter((p) => fullName(p).toLowerCase().includes(q.toLowerCase())).slice(0, 30)
  return (
    <div className="rounded-2xl border border-gunmetal p-3">
      <p className="mb-2 text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">Family members</p>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search family members" className="mb-2 h-9 w-full rounded-xl border border-gunmetal bg-graphite px-3 text-sm outline-none" />
      <div className="max-h-40 overflow-y-auto">
        {list.map((p) => (
          <Check key={p.id} checked={value.includes(p.id)} onChange={(c) => onChange(c ? [...value, p.id] : value.filter((x) => x !== p.id))}>{fullName(p)}</Check>
        ))}
      </div>
    </div>
  )
}

// ================================================================= archive
export function ArchivePage() {
  return (
    <RootsKeyed>
      <Shell title="Family heritage archive" icon={<Archive className="size-5" strokeWidth={1.5} />} empty="Create a family tree to start a private heritage archive.">
        {(tree, persons) => <ArchiveBody key={tree.id} tree={tree} persons={persons} />}
      </Shell>
    </RootsKeyed>
  )
}

const KIND_ICON: Record<string, React.ReactNode> = { photo: <ImageIcon className="size-4" />, oral_history: <Mic className="size-4" /> }
const KINDS: [string, string][] = [['photo', 'Photograph'], ['letter', 'Letter'], ['document', 'Document'], ['biography', 'Biography'], ['memory', 'Written memory'], ['oral_history', 'Oral history'], ['other', 'Other']]

function ArchiveBody({ tree, persons }: { tree: TreeInfo; persons: Person[] }) {
  const [params] = useSearchParams()
  const q = useAsync(() => rootsService.archive(tree.id), [tree.id])
  const pending = useAsync(() => (tree.role === 'viewer' ? Promise.resolve([]) : rootsService.cleanupPending()), [tree.id])
  const run = useRun()
  const [kind, setKind] = useState('all')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<ArchiveItem | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const items = (q.data ?? []).filter((i) => kind === 'all' || i.kind === kind)
  useEffect(() => {
    const paths = (q.data ?? []).filter((i) => i.mime?.startsWith('image/')).map((i) => i.file_path)
    if (!paths.length) return
    let alive = true
    void rootsService.signedUrls(paths).then((u) => alive && setUrls(u))
    return () => {
      alive = false
    }
  }, [q.data])
  useEffect(() => {
    const want = params.get('item')
    if (want && q.data) setOpen(q.data.find((i) => i.id === want) ?? null)
  }, [params, q.data])
  const albums = useMemo(() => {
    const m = new Map<string, ArchiveItem[]>()
    for (const i of items) m.set(i.album || 'Unsorted', [...(m.get(i.album || 'Unsorted') ?? []), i])
    return [...m.entries()]
  }, [items])
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex flex-1 gap-2 overflow-x-auto">
          {[['all', 'All'], ...KINDS].map(([k, l]) => <Chip key={k} active={kind === k} onClick={() => setKind(k)}>{l}</Chip>)}
        </div>
        {tree.role !== 'viewer' && tree.status === 'active' && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Add to archive</Button>}
      </div>
      {q.loading && !q.data && <Skeleton className="h-40" />}
      {q.error && <ErrorState message={q.error.message} onRetry={q.reload} />}
      {q.data && !items.length && <EmptyState icon={<Archive className="size-5" strokeWidth={1.5} />} title="The archive is empty" body="Add historical photographs, letters, documents, biographies, written memories and oral history recordings." />}
      {albums.map(([album, list]) => (
        <section key={album}>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{album}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {list.map((i) => (
              <button key={i.id} onClick={() => setOpen(i)} className="group text-left">
                <Card className="h-full overflow-hidden transition-colors group-hover:border-gold/40">
                  <div className="grid aspect-[4/3] place-items-center bg-graphite text-gold">
                    {i.file_path && urls[i.file_path] ? <img src={urls[i.file_path]} alt={i.title} className="size-full object-cover" /> : KIND_ICON[i.kind] ?? <FileText className="size-5" />}
                  </div>
                  <div className="p-3">
                    <p className="truncate text-sm">{i.title}</p>
                    <p className="truncate text-[0.68rem] text-silver">{fmtDate(i.year, null, null, i.qual, i.year_to) || 'Undated'}{i.visibility === 'editors' ? ' · editors only' : ''}</p>
                  </div>
                </Card>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!!pending.data?.length && (
        <Card className="flex flex-col gap-2 p-4">
          <p className="text-sm">{pending.data.length} file{pending.data.length === 1 ? '' : 's'} waiting to be deleted</p>
          <p className="text-xs text-silver">Removed items are queued; a file is only marked deleted once storage confirms it is gone.</p>
          <Button size="sm" variant="outline" icon={<RefreshCw className="size-3.5" />} className="self-start" onClick={() => run(async () => { for (const p of pending.data!) await rootsService.retryCleanup(p.path) }, 'Retried').then(pending.reload)}>Retry deletion</Button>
        </Card>
      )}
      <Note>The archive is private to this tree’s collaborators. Files are shown through links that expire after 60 seconds. Please respect the privacy of people shown in photographs and recordings.</Note>
      <AddItemSheet open={adding} onClose={() => setAdding(false)} tree={tree} persons={persons} onDone={q.reload} />
      <ItemSheet item={open} onClose={() => setOpen(null)} tree={tree} persons={persons} onRemoved={() => { setOpen(null); q.reload(); pending.reload() }} />
    </>
  )
}

function ItemSheet({ item, onClose, tree, persons, onRemoved }: { item: ArchiveItem | null; onClose: () => void; tree: TreeInfo; persons: Person[]; onRemoved: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const run = useRun()
  useEffect(() => {
    setUrl(null)
    if (!item?.file_path) return
    let alive = true
    void rootsService.signedUrls([item.file_path]).then((u) => alive && setUrl(u[item.file_path!] ?? null))
    return () => {
      alive = false
    }
  }, [item])
  if (!item) return null
  const people = item.links.filter((l) => l.type === 'person').map((l) => persons.find((p) => p.id === l.id)).filter(Boolean) as Person[]
  return (
    <Sheet open onClose={onClose} title={item.title}>
      <div className="flex flex-col gap-4">
        {url && item.mime?.startsWith('image/') && <img src={url} alt={item.title} className="max-h-[50vh] w-full rounded-2xl object-contain" />}
        {url && item.mime?.startsWith('audio/') && <audio controls src={url} className="w-full" />}
        {url && item.mime === 'application/pdf' && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm text-gold"><ExternalLink className="size-4" /> Open document (link expires in 60 seconds)</a>}
        {item.description && <p className="text-sm text-silver">{item.description}</p>}
        {item.body && <p className="whitespace-pre-line text-sm leading-relaxed text-pearl">{item.body}</p>}
        <p className="text-xs text-silver">{[fmtDate(item.year, null, null, item.qual, item.year_to), item.place, `Added by ${item.contributor}`].filter(Boolean).join(' · ')}</p>
        {people.length > 0 && <p className="text-xs text-silver">Family members: {people.map(fullName).join(', ')}</p>}
        <div className="flex flex-wrap items-center gap-4">
          {tree.role !== 'viewer' && (
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => window.confirm('Remove this item and delete its file?') && run(async () => { const ok = await rootsService.removeArchiveItem(item.id); if (!ok) throw new Error('Item removed. The file is queued for deletion and will be retried.') }, 'Item removed').then(onRemoved)}>
              Remove
            </Button>
          )}
          <ReportButton type="archive" target={item.id} />
        </div>
      </div>
    </Sheet>
  )
}

function AddItemSheet({ open, onClose, tree, persons, onDone }: { open: boolean; onClose: () => void; tree: TreeInfo; persons: Person[]; onDone: () => void }) {
  const [v, setV] = useState({ kind: 'photo', title: '', album: '', description: '', body: '', year: '', qual: 'about', place: '', visibility: 'collaborators', consent: '' })
  const [living, setLiving] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [people, setPeople] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const needsFile = v.kind === 'photo' || v.kind === 'oral_history'
  const accept = v.kind === 'photo' ? 'image/jpeg,image/png,image/webp' : v.kind === 'oral_history' ? 'audio/mpeg,audio/mp4,audio/webm,audio/ogg' : Object.keys(ARCHIVE_TYPES).join(',')
  const save = async () => {
    setBusy(true)
    setError(undefined)
    try {
      if (needsFile && !file) throw new Error('Choose a file to upload.')
      if (living && !v.consent) throw new Error('Confirm that the living people shown have agreed.')
      await rootsService.addArchiveItem(
        tree.id,
        { kind: v.kind, title: v.title, album: v.album || null, description: v.description || null, body: v.body || null, year: n(v.year), qual: v.qual, place: v.place || null, visibility: v.visibility, depicts_living: living, consent_basis: living ? v.consent : null },
        people.map((id) => ({ type: 'person', id })),
        file,
      )
      onDone()
      onClose()
      setFile(null)
      setPeople([])
      setV({ ...v, title: '', description: '', body: '' })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Add to the heritage archive">
      <div className="flex flex-col gap-4">
        <Select label="Kind" value={v.kind} onChange={(kind) => setV({ ...v, kind })} placeholder="Kind" options={KINDS.map(([k]) => k)} labels={Object.fromEntries(KINDS)} />
        <Field label="Title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
        {(needsFile || v.kind === 'letter' || v.kind === 'document' || v.kind === 'other') && (
          <label className="flex flex-col gap-2 rounded-2xl border border-dashed border-gunmetal p-4 text-sm text-silver">
            {file ? `${file.name} (${Math.round(file.size / 1024)} KB)` : `Choose a file — ${v.kind === 'photo' ? 'JPEG, PNG or WebP' : v.kind === 'oral_history' ? 'MP3, M4A, WebM or Ogg' : 'image, PDF or audio'} up to 15 MB`}
            <input type="file" accept={accept} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
          </label>
        )}
        <Field label="Album (optional)" value={v.album} onChange={(e) => setV({ ...v, album: e.target.value })} />
        <TextArea label="Description" value={v.description} onChange={(description) => setV({ ...v, description })} rows={2} />
        {(v.kind === 'memory' || v.kind === 'biography') && <TextArea label={v.kind === 'memory' ? 'Memory' : 'Biography'} value={v.body} onChange={(body) => setV({ ...v, body })} rows={6} />}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Year" inputMode="numeric" value={v.year} onChange={(e) => setV({ ...v, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
          <Select label="Accuracy" value={v.qual} onChange={(qual) => setV({ ...v, qual })} placeholder="Accuracy" options={QUAL.map(([k]) => k)} labels={Object.fromEntries(QUAL)} />
        </div>
        <Field label="Place" value={v.place} onChange={(e) => setV({ ...v, place: e.target.value })} />
        <PeoplePicker persons={persons} value={people} onChange={setPeople} />
        <Segmented label="Who can see it?" value={v.visibility} onChange={(visibility) => setV({ ...v, visibility })} options={[['collaborators', 'All collaborators'], ['editors', 'Owner & editors']]} />
        <Check checked={living} onChange={setLiving}>This shows or records living people</Check>
        {living && <Select label="Consent" value={v.consent} onChange={(consent) => setV({ ...v, consent })} placeholder="Confirm consent" options={['consented', 'self', 'guardian']} labels={{ consented: 'The people shown have agreed', self: 'It shows only me', guardian: 'A parent or guardian agreed (children)' }} />}
        <Note>Avoid uploading contemporary identity documents. Executable files are never accepted.</Note>
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button block loading={busy} onClick={save}>Add to archive</Button>
      </div>
    </Sheet>
  )
}

// ================================================================= timeline
type TL = { key: string; kind: string; title: string; year: number | null; label: string; place?: string | null; event?: EventRow }
const EVENT_KINDS: [string, string][] = [['birth', 'Birth'], ['marriage', 'Marriage'], ['death', 'Death'], ['migration', 'Migration'], ['education', 'Education'], ['occupation', 'Occupation'], ['gathering', 'Family gathering'], ['achievement', 'Achievement'], ['religious', 'Religious'], ['other', 'Other']]

export function TimelinePage() {
  return (
    <RootsKeyed>
      <Shell title="Family history timeline" icon={<Clock className="size-5" strokeWidth={1.5} />} empty="Create a family tree to build its timeline.">
        {(tree, persons) => <TimelineBody key={tree.id} tree={tree} persons={persons} />}
      </Shell>
    </RootsKeyed>
  )
}

function TimelineBody({ tree, persons }: { tree: TreeInfo; persons: Person[] }) {
  const ev = useAsync(() => rootsService.events(tree.id), [tree.id])
  const data = useAsync(() => rootsService.tree(tree.id), [tree.id])
  const run = useRun()
  const [kind, setKind] = useState('all')
  const [text, setText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [edit, setEdit] = useState<EventRow | 'new' | null>(null)
  const items = useMemo(() => {
    const out: TL[] = []
    for (const p of persons) {
      if (p.birth_year) out.push({ key: `b${p.id}`, kind: 'birth', title: `Birth of ${fullName(p)}`, year: p.birth_year, label: fmtDate(p.birth_year, p.birth_month, p.birth_day, p.birth_qual, p.birth_year_to), place: p.birth_place })
      if (p.living_status === 'deceased' && p.death_year) out.push({ key: `d${p.id}`, kind: 'death', title: `Death of ${fullName(p)}`, year: p.death_year, label: fmtDate(p.death_year, p.death_month, p.death_day, p.death_qual, p.death_year_to), place: p.death_place })
    }
    for (const r of data.data?.relationships ?? []) {
      if (r.kind !== 'spouse_of' || !r.start_year) continue
      const a = persons.find((p) => p.id === r.a), b = persons.find((p) => p.id === r.b)
      if (a && b) out.push({ key: `m${r.id}`, kind: 'marriage', title: `Marriage of ${fullName(a)} and ${fullName(b)}`, year: r.start_year, label: String(r.start_year) })
    }
    for (const e of ev.data ?? []) out.push({ key: e.id, kind: e.kind, title: e.title, year: e.year, label: fmtDate(e.year, e.month, e.day, e.qual, e.year_to) || 'Undated', place: e.place_from && e.place_to ? `${e.place_from} → ${e.place_to}` : e.place, event: e })
    const t = text.trim().toLowerCase()
    return out
      .filter((x) => (kind === 'all' || x.kind === kind) && (!t || `${x.title} ${x.place ?? ''}`.toLowerCase().includes(t)) && (!from || (x.year ?? 0) >= Number(from)) && (!to || (x.year ?? 9999) <= Number(to)))
      .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))
  }, [persons, data.data, ev.data, kind, text, from, to])
  return (
    <>
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
        {[['all', 'All'], ...EVENT_KINDS].map(([k, l]) => <Chip key={k} active={kind === k} onClick={() => setKind(k)}>{l}</Chip>)}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Search" value={text} onChange={(e) => setText(e.target.value)} />
        <Field label="From year" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <Field label="To year" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, '').slice(0, 4))} />
      </div>
      {tree.role !== 'viewer' && tree.status === 'active' && <Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} className="self-start" onClick={() => setEdit('new')}>Add an event</Button>}
      {(ev.loading || data.loading) && !ev.data && <Skeleton className="h-40" />}
      {ev.error && <ErrorState message={ev.error.message} onRetry={ev.reload} />}
      {ev.data && !items.length && <EmptyState icon={<Clock className="size-5" strokeWidth={1.5} />} title="Nothing on the timeline yet" body="Births and deaths appear automatically from family records. Add migrations, education, gatherings and achievements." />}
      <ol className="relative ml-2 border-l border-gunmetal" aria-label="Family history timeline">
        {items.map((x) => (
          <li key={x.key} className="relative mb-5 pl-6">
            <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border border-gold bg-obsidian" aria-hidden />
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{x.label || 'Undated'} · {EVENT_KINDS.find(([k]) => k === x.kind)?.[1]}</p>
            <p className="text-sm text-pearl">{x.title}</p>
            {x.place && <p className="text-xs text-silver">{x.place}</p>}
            {x.event?.description && <p className="mt-1 text-xs text-silver">{x.event.description}</p>}
            {x.event && tree.role !== 'viewer' && (
              <div className="mt-1 flex gap-3 text-xs">
                <button className="text-gold" onClick={() => setEdit(x.event!)}>Edit</button>
                <button className="text-silver" onClick={() => run(() => rootsService.deleteEvent(x.event!.id), 'Event removed').then(ev.reload)}>Remove</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <Note>Approximate dates are shown as recorded (for example “c. 1920”). Events about living relatives are visible to viewers only with their consent.</Note>
      <EventSheet open={!!edit} event={edit === 'new' ? null : edit} onClose={() => setEdit(null)} tree={tree} persons={persons} onDone={ev.reload} />
    </>
  )
}

function EventSheet({ open, event, onClose, tree, persons, onDone }: { open: boolean; event: EventRow | null; onClose: () => void; tree: TreeInfo; persons: Person[]; onDone: () => void }) {
  const s = (x: unknown) => (x == null ? '' : String(x))
  const [v, setV] = useState<Record<string, string>>({})
  const [people, setPeople] = useState<string[]>([])
  const run = useRun()
  useEffect(() => {
    if (!open) return
    setV({ kind: event?.kind ?? 'migration', title: s(event?.title), description: s(event?.description), year: s(event?.year), qual: event?.qual ?? 'about', year_to: s(event?.year_to), place: s(event?.place), place_from: s(event?.place_from), place_to: s(event?.place_to) })
    setPeople(event?.people ?? [])
  }, [open, event])
  return (
    <Sheet open={open} onClose={onClose} title={event ? 'Edit event' : 'Add a family event'}>
      <div className="flex flex-col gap-4">
        <Select label="Kind" value={v.kind ?? ''} onChange={(kind) => setV({ ...v, kind })} placeholder="Kind" options={EVENT_KINDS.map(([k]) => k)} labels={Object.fromEntries(EVENT_KINDS)} />
        <Field label="Title" value={v.title ?? ''} onChange={(e) => setV({ ...v, title: e.target.value })} />
        <div className="grid grid-cols-3 gap-3">
          <Field label="Year" inputMode="numeric" value={v.year ?? ''} onChange={(e) => setV({ ...v, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
          <Select label="Accuracy" value={v.qual ?? 'about'} onChange={(qual) => setV({ ...v, qual })} placeholder="Accuracy" options={QUAL.map(([k]) => k)} labels={Object.fromEntries(QUAL)} />
          {v.qual === 'between' && <Field label="To year" inputMode="numeric" value={v.year_to ?? ''} onChange={(e) => setV({ ...v, year_to: e.target.value.replace(/\D/g, '').slice(0, 4) })} />}
        </div>
        {v.kind === 'migration' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" value={v.place_from ?? ''} onChange={(e) => setV({ ...v, place_from: e.target.value })} />
            <Field label="To" value={v.place_to ?? ''} onChange={(e) => setV({ ...v, place_to: e.target.value })} />
          </div>
        ) : (
          <Field label="Place" value={v.place ?? ''} onChange={(e) => setV({ ...v, place: e.target.value })} />
        )}
        <TextArea label="Description" value={v.description ?? ''} onChange={(description) => setV({ ...v, description })} rows={3} />
        <PeoplePicker persons={persons} value={people} onChange={setPeople} />
        <Button block onClick={() => run(() => rootsService.saveEvent(tree.id, event?.id ?? null, { ...v, year: n(v.year ?? ''), year_to: n(v.year_to ?? '') }, people), 'Event saved').then((ok) => ok && (onDone(), onClose()))}>Save event</Button>
      </div>
    </Sheet>
  )
}

// ================================================================= places
export function PlacesPage() {
  return (
    <RootsKeyed>
      <Shell title="Ancestral locations" icon={<MapPin className="size-5" strokeWidth={1.5} />} empty="Create a family tree to record where your family comes from.">
        {(tree, persons) => <PlacesBody key={tree.id} tree={tree} persons={persons} />}
      </Shell>
    </RootsKeyed>
  )
}

const PLACE_KINDS: [string, string][] = [['origin', 'Place of origin'], ['ancestral_home', 'Ancestral home'], ['migration', 'Migration stop'], ['residence', 'Residence'], ['burial', 'Burial'], ['worship', 'Mosque or place of worship'], ['other', 'Other']]
const mapLink = (p: { lat?: number | null; lng?: number | null; name: string; town?: string | null; district?: string | null; country?: string | null }) =>
  p.lat != null && p.lng != null
    ? `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=12/${p.lat}/${p.lng}`
    : `https://www.openstreetmap.org/search?query=${encodeURIComponent([p.name, p.town, p.district, p.country].filter(Boolean).join(', '))}`

function PlacesBody({ tree, persons }: { tree: TreeInfo; persons: Person[] }) {
  const q = useAsync(() => rootsService.places(tree.id), [tree.id])
  const run = useRun()
  const [edit, setEdit] = useState<PlaceRow | 'new' | null>(null)
  const fromRecords = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of persons) {
      const k = [p.ancestral_village, p.ancestral_district, p.ancestral_country].filter(Boolean).join(', ')
      if (k) m.set(k, (m.get(k) ?? 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [persons])
  const grouped = useMemo(() => {
    const m = new Map<string, PlaceRow[]>()
    for (const p of q.data ?? []) m.set(p.country || 'Country not recorded', [...(m.get(p.country || 'Country not recorded') ?? []), p])
    return [...m.entries()]
  }, [q.data])
  return (
    <>
      {tree.role !== 'viewer' && tree.status === 'active' && <Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} className="self-start" onClick={() => setEdit('new')}>Record a place</Button>}
      {fromRecords.length > 0 && (
        <Card className="p-5">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">From family records</p>
          <ul className="mt-3 flex flex-wrap gap-2">{fromRecords.map(([k, c]) => <li key={k}><a href={mapLink({ name: k })} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-pill border border-gunmetal px-3 py-1 text-xs hover:border-gold/40"><MapPin className="size-3 text-gold" />{k} · {c}</a></li>)}</ul>
        </Card>
      )}
      {q.loading && !q.data && <Skeleton className="h-40" />}
      {q.error && <ErrorState message={q.error.message} onRetry={q.reload} />}
      {q.data && !q.data.length && !fromRecords.length && <EmptyState icon={<MapPin className="size-5" strokeWidth={1.5} />} title="No places recorded" body="Record villages, districts, historical place names and migrations — in Sri Lanka and overseas." />}
      {grouped.map(([country, list]) => (
        <section key={country}>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{country}</h2>
          <Card className="divide-y divide-gunmetal">
            {list.map((p) => (
              <div key={p.id} className="flex items-start gap-3 px-5 py-3.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-gold" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-pearl">{p.name}{p.historical_name && <span className="text-silver"> (historically {p.historical_name})</span>}</p>
                  <p className="text-xs text-silver">{[PLACE_KINDS.find(([k]) => k === p.kind)?.[1], [p.town, p.district, p.province].filter(Boolean).join(', '), fmtDate(p.year, null, null, p.qual, p.year_to), p.person_id && fullName(persons.find((x) => x.id === p.person_id))].filter(Boolean).join(' · ')}</p>
                  {p.notes && <p className="mt-1 text-xs text-silver">{p.notes}</p>}
                  {p.source && <p className="mt-1 text-[0.7rem] text-silver">Source: {p.source}</p>}
                  <div className="mt-1 flex gap-3 text-xs">
                    <a className="inline-flex items-center gap-1 text-gold" href={mapLink(p)} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-3" /> Map</a>
                    {tree.role !== 'viewer' && <><button className="text-gold" onClick={() => setEdit(p)}>Edit</button><button className="text-silver" onClick={() => run(() => rootsService.deletePlace(p.id), 'Place removed').then(q.reload)}>Remove</button></>}
                  </div>
                </div>
              </div>
            ))}
          </Card>
        </section>
      ))}
      <Note>Only places your family recorded are shown — no migration routes or origins are inferred. Homes of living relatives are never shown to viewers, and coordinates are not stored for them.</Note>
      <PlaceSheet open={!!edit} place={edit === 'new' ? null : edit} onClose={() => setEdit(null)} tree={tree} persons={persons} onDone={q.reload} />
    </>
  )
}

function PlaceSheet({ open, place, onClose, tree, persons, onDone }: { open: boolean; place: PlaceRow | null; onClose: () => void; tree: TreeInfo; persons: Person[]; onDone: () => void }) {
  const s = (x: unknown) => (x == null ? '' : String(x))
  const [v, setV] = useState<Record<string, string>>({})
  const run = useRun()
  useEffect(() => {
    if (!open) return
    setV({ kind: place?.kind ?? 'origin', name: s(place?.name), historical_name: s(place?.historical_name), country: s(place?.country) || 'Sri Lanka', province: s(place?.province), district: s(place?.district), town: s(place?.town), year: s(place?.year), year_to: s(place?.year_to), qual: place?.qual ?? 'about', notes: s(place?.notes), source: s(place?.source), lat: s(place?.lat), lng: s(place?.lng), person_id: s(place?.person_id) })
  }, [open, place])
  const f = (k: string, label: string) => <Field label={label} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
  return (
    <Sheet open={open} onClose={onClose} title={place ? 'Edit place' : 'Record a place'}>
      <div className="flex flex-col gap-4">
        <Select label="Kind" value={v.kind ?? 'origin'} onChange={(kind) => setV({ ...v, kind })} placeholder="Kind" options={PLACE_KINDS.map(([k]) => k)} labels={Object.fromEntries(PLACE_KINDS)} />
        {f('name', 'Place name')}
        {f('historical_name', 'Historical name (optional)')}
        <div className="grid grid-cols-2 gap-3">{f('country', 'Country')}{f('province', 'Province')}</div>
        <div className="grid grid-cols-2 gap-3">{f('district', 'District')}{f('town', 'Village or town')}</div>
        <div className="grid grid-cols-3 gap-3">{f('year', 'Year')}{f('year_to', 'Until')}<Select label="Accuracy" value={v.qual ?? 'about'} onChange={(qual) => setV({ ...v, qual })} placeholder="Accuracy" options={QUAL.map(([k]) => k)} labels={Object.fromEntries(QUAL)} /></div>
        <Select label="Family member (optional)" value={v.person_id ?? ''} onChange={(person_id) => setV({ ...v, person_id })} placeholder="None" options={persons.map((p) => p.id)} labels={Object.fromEntries(persons.map((p) => [p.id, fullName(p)]))} />
        <TextArea label="Historical notes" value={v.notes ?? ''} onChange={(notes) => setV({ ...v, notes })} rows={3} />
        {f('source', 'Supporting source')}
        <div className="grid grid-cols-2 gap-3">{f('lat', 'Latitude (optional)')}{f('lng', 'Longitude (optional)')}</div>
        <Button block onClick={() => run(() => rootsService.savePlace(tree.id, place?.id ?? null, { ...v, year: n(v.year ?? ''), year_to: n(v.year_to ?? ''), lat: v.lat || null, lng: v.lng || null, person_id: v.person_id || null }), 'Place saved').then((ok) => ok && (onDone(), onClose()))}>Save place</Button>
      </div>
    </Sheet>
  )
}
