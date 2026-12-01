import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AlertTriangle, Download, FileUp, Upload } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Check, Segmented, Select } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { findDuplicates, GEDCOM_MAX_BYTES, parseGedcom, toPayload, writeGedcom, type ParsedGedcom } from '@/lib/gedcom'
import { fullName } from '@/lib/genealogy'
import { rootsService, type Person } from '@/services/roots'
import { Note, RootsKeyed, useRun } from './shared'

export function ImportExportPage() {
  return (
    <RootsKeyed>
      <ImportExport />
    </RootsKeyed>
  )
}

function ImportExport() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'export' ? 'export' : 'import'
  const trees = useAsync(() => rootsService.trees(), [])
  return (
    <>
      <PageHeader title="Genealogy import & export" />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        <div className="flex gap-2">
          <Chip active={tab === 'import'} onClick={() => setParams((p) => { p.set('tab', 'import'); return p }, { replace: true })}>Import GEDCOM</Chip>
          <Chip active={tab === 'export'} onClick={() => setParams((p) => { p.set('tab', 'export'); return p }, { replace: true })}>Export GEDCOM</Chip>
        </div>
        {trees.loading && !trees.data && <Skeleton className="h-40" />}
        {trees.data && (tab === 'import' ? <ImportTab trees={trees.data} initial={params.get('tree')} /> : <ExportTab trees={trees.data} initial={params.get('tree')} />)}
      </Page>
    </>
  )
}

function ImportTab({ trees, initial }: { trees: Awaited<ReturnType<typeof rootsService.trees>>; initial: string | null }) {
  const editable = trees.filter((t) => t.role !== 'viewer' && t.status === 'active')
  const [dest, setDest] = useState<'new' | 'existing'>(initial && editable.some((t) => t.id === initial) ? 'existing' : 'new')
  const [treeId, setTreeId] = useState(initial ?? editable[0]?.id ?? '')
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [parsed, setParsed] = useState<ParsedGedcom | null>(null)
  const [existing, setExisting] = useState<Person[]>([])
  const [resolution, setResolution] = useState<Record<string, string | undefined>>({})
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [done, setDone] = useState<Awaited<ReturnType<typeof rootsService.import>> | null>(null)
  const dups = useMemo(() => (parsed ? findDuplicates(parsed.people, existing) : {}), [parsed, existing])
  const byRef = useMemo(() => new Map(parsed?.people.map((p) => [p.ref, p]) ?? []), [parsed])

  const read = async (f: File | null) => {
    setFile(f)
    setParsed(null)
    setDone(null)
    setError(undefined)
    setResolution({})
    if (!f) return
    if (f.size > GEDCOM_MAX_BYTES) return setError('The file is larger than 5 MB.')
    if (!/\.(ged|gedcom)$/i.test(f.name)) return setError('Choose a GEDCOM file (.ged).')
    const text = await f.text()
    const g = parseGedcom(text)
    setParsed(g)
    if (!name) setName(f.name.replace(/\.(ged|gedcom)$/i, ''))
    if (dest === 'existing' && treeId) setExisting((await rootsService.tree(treeId)).persons)
    else setExisting([])
  }
  const submit = async () => {
    if (!parsed) return
    setBusy(true)
    setError(undefined)
    try {
      setDone(await rootsService.import(dest === 'existing' ? treeId : null, dest === 'new' ? name || 'Imported family tree' : null, toPayload(parsed, resolution)))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (done)
    return (
      <Card gold className="flex flex-col gap-3 p-6" data-testid="import-done">
        <p className="font-display text-lg font-semibold">Import complete</p>
        <p className="text-sm text-silver">{done.persons} people added{done.reused ? `, ${done.reused} matched to existing records` : ''}, {done.relationships} relationships, {done.sources} sources{done.skipped ? ` · ${done.skipped} duplicate relationships skipped` : ''}.</p>
        <p className="text-xs text-silver">Imported people are private, recorded as “living status unknown” unless a death was recorded, and relationships are unconfirmed until your family reviews them.</p>
        <Link to={`/roots/trees/${done.tree_id}`}><Button>Open the tree</Button></Link>
      </Card>
    )
  const blocking = parsed?.errors.length ? parsed.errors : null
  return (
    <div className="flex flex-col gap-5">
      <Segmented label="Import into" value={dest} onChange={(v) => { setDest(v as 'new' | 'existing'); setParsed(null); setFile(null) }} options={[['new', 'A new private tree'], ['existing', 'An existing tree']]} />
      {dest === 'new' ? (
        <Field label="New tree name" value={name} onChange={(e) => setName(e.target.value)} />
      ) : editable.length ? (
        <Select label="Tree" value={treeId} onChange={(t) => { setTreeId(t); setParsed(null); setFile(null) }} placeholder="Choose" options={editable.map((t) => t.id)} labels={Object.fromEntries(editable.map((t) => [t.id, t.name]))} />
      ) : (
        <p className="text-sm text-silver">You need editor access to a tree to import into it.</p>
      )}
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-card border border-dashed border-gunmetal px-6 py-8 text-center text-sm text-silver hover:border-gold/40">
        <FileUp className="size-6 text-gold" />
        {file ? file.name : 'Choose a GEDCOM 5.5.1 or 7 file (.ged), up to 5 MB and 3,000 people'}
        <input type="file" accept=".ged,.gedcom" className="sr-only" aria-label="GEDCOM file" onChange={(e) => void read(e.target.files?.[0] ?? null)} />
      </label>
      {parsed && (
        <Card className="flex flex-col gap-4 p-5" data-testid="import-preview">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">Preview · GEDCOM {parsed.version}</p>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <p><span className="block font-display text-2xl">{parsed.people.length}</span><span className="text-xs text-silver">people</span></p>
            <p><span className="block font-display text-2xl">{parsed.families.length}</span><span className="text-xs text-silver">families</span></p>
            <p><span className="block font-display text-2xl">{parsed.relationships.length}</span><span className="text-xs text-silver">relationships</span></p>
            <p><span className="block font-display text-2xl">{parsed.sources.length}</span><span className="text-xs text-silver">sources</span></p>
          </div>
          {blocking && (
            <div role="alert" className="rounded-2xl border border-red-400/40 p-4">
              <p className="flex items-center gap-2 text-sm text-red-300 light:text-red-700"><AlertTriangle className="size-4" /> This file can’t be imported until these problems are fixed</p>
              <ul className="mt-2 flex flex-col gap-1 text-xs text-silver">{blocking.slice(0, 12).map((e) => <li key={e}>· {e}</li>)}</ul>
            </div>
          )}
          {parsed.warnings.length > 0 && <ul className="flex flex-col gap-1 text-xs text-silver">{parsed.warnings.slice(0, 8).map((w) => <li key={w}>· {w}</li>)}</ul>}
          {Object.keys(parsed.unsupported).length > 0 && (
            <p className="text-xs text-silver">Not imported: {Object.entries(parsed.unsupported).map(([k, c]) => `${k} (${c})`).join(', ')}</p>
          )}
          <div>
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-silver">Family relationships</p>
            <ul className="mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto text-xs text-pearl">
              {parsed.relationships.slice(0, 40).map((r, i) => (
                <li key={i}>{fullName(byRef.get(r.a))} {r.kind === 'parent_of' ? `→ ${r.subtype === 'biological' ? '' : `${r.subtype} `}parent of` : r.subtype === 'former_spouse' ? '· former spouse of' : '· spouse of'} {fullName(byRef.get(r.b))}</li>
              ))}
              {parsed.relationships.length > 40 && <li className="text-silver">…and {parsed.relationships.length - 40} more</li>}
            </ul>
          </div>
          {Object.keys(dups).length > 0 && (
            <div className="flex flex-col gap-3 rounded-2xl border border-gold/30 p-4">
              <p className="text-sm">Possible duplicates of people already in this tree</p>
              <p className="text-xs text-silver">Nothing is merged automatically. Choose for each one.</p>
              {Object.entries(dups).map(([ref, cands]) => (
                <Select
                  key={ref}
                  label={`${fullName(byRef.get(ref))}${byRef.get(ref)?.birth?.year ? ` (${byRef.get(ref)!.birth!.year})` : ''}`}
                  value={resolution[ref] ?? ''}
                  onChange={(x) => setResolution((r) => ({ ...r, [ref]: x || undefined }))}
                  placeholder="Import as a new, separate record"
                  options={cands.map((c) => c.id)}
                  labels={Object.fromEntries(cands.map((c) => [c.id, `Same person as existing ${fullName(c)}${c.birth_year ? ` (${c.birth_year})` : ''}`]))}
                />
              ))}
            </div>
          )}
          <Check checked={agree} onChange={setAgree}>I may share these records. Account links, consents and verifications in the file are never imported.</Check>
          {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
          <Button icon={<Upload className="size-4" />} loading={busy} disabled={!!blocking || !agree || (dest === 'existing' && !treeId)} onClick={submit}>Import {parsed.people.length} people</Button>
          <p className="text-[0.7rem] text-silver">The import is all-or-nothing: if anything is invalid (for example an ancestry cycle), nothing is saved.</p>
        </Card>
      )}
      {!parsed && error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
      <Note>Imported text is treated as plain data. Media links inside files are never downloaded. Imported trees are private.</Note>
    </div>
  )
}

function ExportTab({ trees, initial }: { trees: Awaited<ReturnType<typeof rootsService.trees>>; initial: string | null }) {
  const allowed = trees.filter((t) => t.can_export)
  const [treeId, setTreeId] = useState(initial && allowed.some((t) => t.id === initial) ? initial : allowed[0]?.id ?? '')
  const [deceasedOnly, setDeceasedOnly] = useState(false)
  const [summary, setSummary] = useState<string | null>(null)
  const run = useRun()
  if (!allowed.length) return <EmptyState icon={<Download className="size-5" strokeWidth={1.5} />} title="No trees you can export" body="Owners can export their trees. Collaborators need the owner’s export permission." />
  return (
    <div className="flex flex-col gap-5">
      <Select label="Tree" value={treeId} onChange={setTreeId} placeholder="Choose" options={allowed.map((t) => t.id)} labels={Object.fromEntries(allowed.map((t) => [t.id, t.name]))} />
      <Check checked={deceasedOnly} onChange={setDeceasedOnly}>Deceased records only (leave out every living person and their relationships)</Check>
      <Button
        icon={<Download className="size-4" />}
        onClick={() =>
          run(async () => {
            const d = await rootsService.export(treeId, deceasedOnly)
            const text = writeGedcom(d)
            const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
            const a = document.createElement('a')
            a.href = url
            a.download = `${d.tree.name.replace(/[^\w\- ]+/g, '').trim() || 'family-tree'}.ged`
            a.click()
            URL.revokeObjectURL(url)
            setSummary(`${d.persons.length} people and ${d.relationships.length} relationships exported${d.unsupported.sibling_or_other ? `; ${d.unsupported.sibling_or_other} sibling/other relationships have no GEDCOM equivalent and were left out` : ''}.`)
          }, 'GEDCOM file downloaded')
        }
      >
        Export GEDCOM 5.5.1
      </Button>
      {summary && <p className="text-sm text-silver">{summary}</p>}
      <Note>Exports contain only this tree — never connected families’ trees. Living people are exported with names only, children as “Private”. Every export is recorded in the audit log.</Note>
    </div>
  )
}
