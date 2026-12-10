import { useEffect, useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { Field, TextArea } from '@/components/ui/Field'
import { ChoiceCards } from '@/components/ui/ChoiceCards'
import { Check, Section, Segmented, Select } from '@/components/ui/FormBits'
import { Button } from '@/components/ui/Button'
import { fullName, SUBTYPE_LABEL } from '@/lib/genealogy'
import { rootsService, type Person, type Relationship, type Revision, type SourceRow, type TreeRole } from '@/services/roots'
import { Note, StatusBadge } from './shared'
import { RegisteredMemberPicker, splitMemberName } from './RegisteredMemberPicker'

const QUALS: [string, string][] = [['exact', 'Exact'], ['about', 'About'], ['before', 'Before'], ['after', 'After'], ['between', 'Range']]
const num = (s: string) => (s.trim() === '' ? null : Number(s))
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

function DateFields({ prefix, v, set }: { prefix: 'birth' | 'death'; v: Record<string, string>; set: (k: string, x: string) => void }) {
  const q = v[`${prefix}_qual`] || 'exact'
  return (
    <div className="flex flex-col gap-3">
      <Segmented label={prefix === 'birth' ? 'Birth date accuracy' : 'Death date accuracy'} value={q} onChange={(x) => set(`${prefix}_qual`, x)} options={QUALS} />
      <div className="grid grid-cols-3 gap-3">
        <Field label="Year" inputMode="numeric" value={v[`${prefix}_year`]} onChange={(e) => set(`${prefix}_year`, e.target.value.replace(/\D/g, '').slice(0, 4))} />
        {q === 'between' ? (
          <Field label="To year" inputMode="numeric" value={v[`${prefix}_year_to`]} onChange={(e) => set(`${prefix}_year_to`, e.target.value.replace(/\D/g, '').slice(0, 4))} />
        ) : (
          <>
            <Field label="Month" inputMode="numeric" value={v[`${prefix}_month`]} onChange={(e) => set(`${prefix}_month`, e.target.value.replace(/\D/g, '').slice(0, 2))} />
            <Field label="Day" inputMode="numeric" value={v[`${prefix}_day`]} onChange={(e) => set(`${prefix}_day`, e.target.value.replace(/\D/g, '').slice(0, 2))} />
          </>
        )}
      </div>
      <p className="text-[0.7rem] text-silver">Leave anything you don’t know empty — approximate years are fine.</p>
    </div>
  )
}

const FIELDS = ['given_name', 'middle_names', 'surname', 'birth_surname', 'gender', 'living_status', 'living_consent', 'birth_year', 'birth_month', 'birth_day', 'birth_qual', 'birth_year_to',
  'death_year', 'death_month', 'death_day', 'death_qual', 'death_year_to', 'birth_place', 'death_place', 'burial_place', 'residence_country', 'ancestral_country', 'ancestral_district',
  'ancestral_village', 'ancestral_place', 'occupation', 'education', 'biography', 'notes'] as const

/** Values → API payload (dates as numbers, empty → null). */
export function personPayload(v: Record<string, string>, alt: string, langs: string, flags: Record<string, boolean>) {
  const d: Record<string, unknown> = {}
  for (const k of FIELDS) d[k] = /year|month|day/.test(k) && !k.endsWith('qual') ? num(v[k] ?? '') : (v[k] ?? '').trim() || null
  d.given_name = (v.given_name ?? '').trim()
  d.living_status = v.living_status || 'unknown'
  d.living_consent = v.living_consent || 'basic_only'
  d.alt_names = alt.split(',').map((s) => s.trim()).filter(Boolean)
  d.languages = langs.split(',').map((s) => s.trim()).filter(Boolean)
  return { ...d, ...flags }
}

export function PersonForm({ open, onClose, tree, role, person, onSaved }: { open: boolean; onClose: () => void; tree: string; role: TreeRole; person: Person | null; onSaved: (p: Person) => void }) {
  const [v, setV] = useState<Record<string, string>>({})
  const [member,setMember]=useState<{id:string;name:string}|null>(null)
  const [alt, setAlt] = useState('')
  const [langs, setLangs] = useState('')
  const [flags, setFlags] = useState({ is_minor: false, discoverable: false, restricted: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!open) return
    setMember(null)
    setV(Object.fromEntries(FIELDS.map((k) => [k, str(person?.[k as keyof Person])])))
    setAlt((person?.alt_names ?? []).join(', '))
    setLangs((person?.languages ?? []).join(', '))
    setFlags({ is_minor: !!person?.is_minor, discoverable: !!person?.discoverable, restricted: !!person?.restricted })
    setError(undefined)
  }, [open, person])
  const set = (k: string, x: string) => setV((s) => ({ ...s, [k]: x }))
  const status = v.living_status || 'unknown'
  const consent = v.living_consent || 'basic_only'
  const consents: [string, string][] = [
    ['basic_only', 'Basic details only'],
    ['consented', 'They agreed'],
    ['guardian', 'Guardian authorised'],
    ...(person?.is_me ? ([['self', 'This is me']] as [string, string][]) : []),
  ]
  const save = async () => {
    if (!v.given_name?.trim()) return setError('Enter a given name — use “Unknown” if it is not known.')
    setBusy(true)
    setError(undefined)
    try {
      const payload = personPayload(v, alt, langs, role === 'owner' ? flags : { is_minor: flags.is_minor })
      const saved = !person&&member?await rootsService.addMemberRecord(tree,member.id,payload):await rootsService.savePerson(tree, person?.id ?? null, payload, person?.version ?? null)
      onSaved(saved)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={person ? `Edit ${fullName(person)}` : 'Add a family member'}>
      <div className="flex flex-col gap-7">
        <Section title="Names" hint="Record names as the family used them. Alternative and historical spellings help other families find shared ancestors.">
          {open&&!person&&role==='owner'&&<RegisteredMemberPicker onSelect={m=>{setMember(m);setV(v=>({...v,...splitMemberName(m.name),living_status:'living'}))}}/>}
          {member&&<div className="rounded-xl border border-gold/40 p-3 text-xs text-gold">Selected account: {member.name}. Saving reuses their existing confirmed or pending record, or creates a record and sends a confirmation request. <Button type="button" size="sm" variant="ghost" onClick={()=>setMember(null)}>Clear selection</Button></div>}
          <Field label="First name" value={v.given_name ?? ''} onChange={(e) => set('given_name', e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Middle name(s)" value={v.middle_names ?? ''} onChange={(e) => set('middle_names', e.target.value)} />
            <Field label="Surname / last name" value={v.surname ?? ''} onChange={(e) => set('surname', e.target.value)} />
          </div>
          <Field label="Maiden / birth surname" value={v.birth_surname ?? ''} onChange={(e) => set('birth_surname', e.target.value)} />
          <Field label="Alternative names and spellings" hint="Separate with commas, e.g. Mohamed, Muhammad" value={alt} onChange={(e) => setAlt(e.target.value)} />
          <ChoiceCards label="Gender (optional)" value={v.gender ?? ''} onChange={(x) => set('gender', x)} options={[['', 'Not recorded'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']]} />
        </Section>
        <Section title="Life">
          <Select label="Living status" value={status} onChange={(x) => set('living_status', x)} options={['living', 'deceased', 'unknown']} labels={{living:'Living',deceased:'Deceased',unknown:'Unknown'}} placeholder="Select status" />
          {status !== 'deceased' && (
            <div className="rounded-2xl border border-gunmetal p-4">
              <Note>People who are living — or whose status is unknown — are protected. Your consent as the tree owner does not replace theirs.</Note>
              <div className="mt-4">
                <ChoiceCards label="What may be recorded?" value={consent} onChange={(x) => set('living_consent', x)} options={consents} />
              </div>
              <Check checked={flags.is_minor} onChange={(x) => setFlags((f) => ({ ...f, is_minor: x }))}>
                This person is under 18 (children are hidden from viewers unless a guardian authorised it)
              </Check>
              {consent === 'basic_only' && <p className="mt-3 text-[0.7rem] text-silver">With basic details only, exact birth dates, biography, residence and photographs are not stored.</p>}
            </div>
          )}
          <DateFields prefix="birth" v={v} set={set} />
          <Field label="Birthplace" value={v.birth_place ?? ''} onChange={(e) => set('birth_place', e.target.value)} />
          {status === 'deceased' && (
            <>
              <DateFields prefix="death" v={v} set={set} />
              <Field label="Place of death" value={v.death_place ?? ''} onChange={(e) => set('death_place', e.target.value)} />
              <Field label="Burial place" value={v.burial_place ?? ''} onChange={(e) => set('burial_place', e.target.value)} />
            </>
          )}
        </Section>
        <Section title="Origins and life" hint="Support for Sri Lanka and overseas branches. Record only what is known.">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ancestral country" value={v.ancestral_country ?? ''} onChange={(e) => set('ancestral_country', e.target.value)} />
            <Field label="Ancestral district" value={v.ancestral_district ?? ''} onChange={(e) => set('ancestral_district', e.target.value)} />
          </div>
          <Field label="Ancestral village or town" value={v.ancestral_village ?? ''} onChange={(e) => set('ancestral_village', e.target.value)} />
          {(status === 'deceased' || consent !== 'basic_only') && (
            <Field label={status === 'deceased' ? 'Country of residence' : 'Country of residence (no addresses)'} value={v.residence_country ?? ''} onChange={(e) => set('residence_country', e.target.value)} />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Occupation" value={v.occupation ?? ''} onChange={(e) => set('occupation', e.target.value)} />
            <Field label="Education" value={v.education ?? ''} onChange={(e) => set('education', e.target.value)} />
          </div>
          <Field label="Languages spoken" hint="Separate with commas" value={langs} onChange={(e) => setLangs(e.target.value)} />
          {(status === 'deceased' || consent !== 'basic_only') && <TextArea label="Biography (optional)" value={v.biography ?? ''} onChange={(x) => set('biography', x)} />}
          <TextArea label="Historical notes" value={v.notes ?? ''} onChange={(x) => set('notes', x)} rows={3} />
        </Section>
        {role === 'owner' && (
          <Section title="Sharing (owner only)">
            {status === 'deceased' && (
              <Check checked={flags.discoverable} onChange={(x) => setFlags((f) => ({ ...f, discoverable: x }))}>
                Discoverable ancestor — other families may find this deceased record and ask to connect. The rest of your tree stays private.
              </Check>
            )}
            <Check checked={flags.restricted} onChange={(x) => setFlags((f) => ({ ...f, restricted: x }))}>
              Restrict this record (hide its details from collaborators and exclude it from connected comparisons)
            </Check>
          </Section>
        )}
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button block loading={busy} onClick={save}>
          {person ? 'Save changes' : 'Add family member'}
        </Button>
      </div>
    </Sheet>
  )
}

export type Relation = 'parent' | 'child' | 'spouse' | 'sibling' | 'other'
const SUBTYPES: Record<Relation, [string, string][]> = {
  parent: [['biological', 'Biological'], ['adoptive', 'Adoptive'], ['step', 'Step'], ['foster', 'Foster'], ['guardian', 'Guardian']],
  child: [['biological', 'Biological'], ['adoptive', 'Adoptive'], ['step', 'Step'], ['foster', 'Foster']],
  spouse: [['spouse', 'Spouse'], ['former_spouse', 'Former spouse']],
  sibling: [['unspecified', 'Not sure'], ['full', 'Same parents'], ['half', 'Half-siblings'], ['step', 'Step'], ['adoptive', 'Adoptive']],
  other: [['other', 'Other']],
}
export const RELATION_TITLE: Record<Relation, string> = { parent: 'Add a parent', child: 'Add a child', spouse: 'Add a spouse', sibling: 'Add a sibling', other: 'Record another relationship' }

/**
 * Adds a relative from a family card. Siblings: choose which recorded parents are shared; with none
 * chosen an explicit sibling record is created — no parent is ever invented.
 */
export function AddRelativeSheet({ open, onClose, anchor, relation: initialRelation, persons, rels, onDone, connectExisting, canSelectMember=false }: {
  open: boolean
  onClose: () => void
  anchor: Person | null
  relation: Relation
  persons: Person[]
  rels: Relationship[]
  onDone: (personId: string, isNew?: boolean) => void
  connectExisting?: boolean
  canSelectMember?:boolean
}) {
  const [relation, setRelation] = useState<Relation>(initialRelation)
  const [mode, setMode] = useState<'new' | 'existing' | 'member'>('new')
  const [existing, setExisting] = useState('')
  const [member,setMember]=useState<{id:string;name:string}|null>(null)
  const [p, setP] = useState({ given_name: '', middle_names:'', surname: '', birth_surname:'', gender: '', living_status: 'unknown', birth_year: '' })
  const [subtype, setSubtype] = useState(SUBTYPES[relation][0][0])
  const [status, setStatus] = useState<'unconfirmed' | 'family_confirmed'>('unconfirmed')
  const [coParent, setCoParent] = useState('')
  const [shared, setShared] = useState<string[]>([])
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!open) return
    setRelation(initialRelation)
    setMode(connectExisting ? 'existing' : 'new')
    setExisting('')
    setMember(null)
    setP({ given_name: '', middle_names:'', surname: '', birth_surname:'', gender: '', living_status: 'unknown', birth_year: '' })
    setSubtype(SUBTYPES[initialRelation][0][0])
    setStatus('unconfirmed')
    setCoParent('')
    setShared([])
    setLabel('')
    setError(undefined)
  }, [open, initialRelation, anchor, connectExisting])
  useEffect(() => {
    setSubtype(SUBTYPES[relation][0][0])
  }, [relation])
  const parents = useMemo(() => rels.filter((r) => r.kind === 'parent_of' && r.b === anchor?.id).map((r) => persons.find((x) => x.id === r.a)).filter(Boolean) as Person[], [rels, anchor, persons])
  const spouses = useMemo(() => rels.filter((r) => r.kind === 'spouse_of' && (r.a === anchor?.id || r.b === anchor?.id)).map((r) => persons.find((x) => x.id === (r.a === anchor?.id ? r.b : r.a))).filter(Boolean) as Person[], [rels, anchor, persons])
  if (!anchor) return null
  const submit = async () => {
    if (mode !== 'existing' && !p.given_name.trim()) return setError('Enter a given name — use “Unknown” if it is not known.')
    if(mode==='member'&&!member)return setError('Select a registered Kita member first.')
    if (mode === 'existing' && !existing) return setError('Choose a person from this tree.')
    if (relation === 'other' && !label.trim()) return setError('Describe the relationship, for example “Guardian” or “Milk sibling”.')
    setBusy(true)
    setError(undefined)
    try {
      const res = await rootsService.addRelative({
        anchor: anchor.id,
        relation,
        person: mode !== 'existing' ? { ...p, gender: p.gender || null, birth_year: num(p.birth_year) } : null,
        existing: mode === 'existing' ? existing : null,
        ...(mode==='member'&&member?{member:member.id}:{}),
        subtype: relation === 'sibling' && shared.length ? null : subtype,
        status,
        coParent: relation === 'child' ? coParent || null : null,
        sharedParents: relation === 'sibling' ? shared : null,
        extra: relation === 'other' ? { label } : {},
      })
      onDone(res.person_id,mode!=='existing')
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const others = persons.filter((x) => x.id !== anchor.id)
  return (
    <Sheet open={open} onClose={onClose} title={`${RELATION_TITLE[relation]} · ${fullName(anchor)}`}>
      <div className="flex flex-col gap-5">
        {connectExisting && (
          <ChoiceCards label="Relationship" value={relation} onChange={(x) => setRelation(x as Relation)} options={[['parent', 'Parent'], ['child', 'Child'], ['spouse', 'Spouse'], ['sibling', 'Sibling'], ['other', 'Other']]} />
        )}
        <ChoiceCards label="Who?" value={mode} onChange={(x) => setMode(x as 'new' | 'existing' | 'member')} options={[['new', 'Someone new'], ['existing', 'Already in this tree'],...(canSelectMember?[['member','Find Kita member'] as [string,string]]:[])]} />
        {mode !== 'existing' ? (
          <>
            {mode==='member'&&open&&<RegisteredMemberPicker initial={anchor.birth_surname||anchor.surname||''} onSelect={m=>{setMember(m);setP(p=>({...p,...splitMemberName(m.name),living_status:'living'}))}}/>}
            {mode==='member'&&member&&<p className="text-xs text-gold">Selected account: {member.name}. An existing record will be reused if available; otherwise the member must confirm.</p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="First name" value={p.given_name} onChange={(e) => setP({ ...p, given_name: e.target.value })} />
              <Field label="Surname / last name" value={p.surname} onChange={(e) => setP({ ...p, surname: e.target.value })} />
            </div>
            <Field label="Middle name(s)" value={p.middle_names} onChange={e=>setP({...p,middle_names:e.target.value})}/>
            <Field label="Maiden / birth surname" value={p.birth_surname} onChange={e=>setP({...p,birth_surname:e.target.value})}/>
            <Select label="Living status" value={p.living_status} onChange={x=>setP({...p,living_status:x})} options={['living','deceased','unknown']} labels={{living:'Living',deceased:'Deceased',unknown:'Unknown'}} placeholder="Select status"/>
            <div className="grid grid-cols-2 gap-3">
              <Select label="Gender" value={p.gender} onChange={(x) => setP({ ...p, gender: x })} placeholder="Not recorded" options={['female', 'male', 'other']} labels={{ female: 'Female', male: 'Male', other: 'Other' }} />
              <Field label="Birth year (approx.)" inputMode="numeric" value={p.birth_year} onChange={(e) => setP({ ...p, birth_year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
            </div>
          </>
        ) : (
          <Select label="Existing family member" value={existing} onChange={setExisting} placeholder="Choose a person" options={others.map((x) => x.id)} labels={Object.fromEntries(others.map((x) => [x.id, `${fullName(x)}${x.birth_year ? ` (${x.birth_year})` : ''}`]))} />
        )}
        {relation === 'sibling' && (
          <div className="rounded-2xl border border-gunmetal p-4">
            <p className="text-sm text-pearl">Which recorded parents do they share?</p>
            {parents.length === 0 && <p className="mt-1 text-xs text-silver">{fullName(anchor)} has no recorded parents. A sibling relationship will be recorded on its own — no parent is created.</p>}
            {parents.map((x) => (
              <Check key={x.id} checked={shared.includes(x.id)} onChange={(c) => setShared((s) => (c ? [...s, x.id] : s.filter((y) => y !== x.id)))}>
                {fullName(x)}
              </Check>
            ))}
            {shared.length === 0 && <div className="mt-4"><ChoiceCards label="Sibling relationship" value={subtype} onChange={setSubtype} options={SUBTYPES.sibling} /></div>}
            {shared.length > 0 && <p className="mt-3 text-[0.7rem] text-silver">They will be recorded as a child of the chosen parent{shared.length > 1 ? 's' : ''}; the sibling relationship is then derived.</p>}
          </div>
        )}
        {relation !== 'sibling' && relation !== 'other' && <ChoiceCards label="Type" value={subtype} onChange={setSubtype} options={SUBTYPES[relation]} />}
        {relation === 'child' && spouses.length > 0 && (
          <Select label="Other parent" value={coParent} onChange={setCoParent} placeholder="Not recorded / single parent" options={spouses.map((x) => x.id)} labels={Object.fromEntries(spouses.map((x) => [x.id, fullName(x)]))} />
        )}
        {relation === 'other' && <Field label="Relationship" placeholder="e.g. Guardian, Milk sibling" value={label} onChange={(e) => setLabel(e.target.value)} />}
        <ChoiceCards label="How sure is the family?" value={status} onChange={(x) => setStatus(x as 'unconfirmed' | 'family_confirmed')} options={[['unconfirmed', 'Unconfirmed'], ['family_confirmed', 'Family-confirmed']]} />
        <p className="text-[0.7rem] text-silver">Attach a source later to mark a relationship as document-supported.</p>
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button block loading={busy} onClick={submit}>
          {RELATION_TITLE[relation]}
        </Button>
      </div>
    </Sheet>
  )
}

export function HistoryList({ items }: { items: Revision[] }) {
  if (!items.length) return <p className="text-sm text-silver">No changes recorded yet.</p>
  return (
    <ol className="flex flex-col gap-3">
      {items.map((h) => {
        const changed = h.after && h.before ? Object.keys(h.after).filter((k) => JSON.stringify(h.after![k]) !== JSON.stringify(h.before![k])) : []
        return (
          <li key={h.id} className="rounded-2xl border border-gunmetal px-4 py-3">
            <p className="flex items-center gap-2 text-sm text-pearl">
              <History className="size-3.5 text-gold" /> {h.action === 'insert' ? 'Recorded' : h.action === 'delete' ? 'Removed' : 'Changed'} · {h.actor}
            </p>
            <p className="text-[0.7rem] text-silver">{new Date(h.created_at).toLocaleString()}</p>
            {changed.length > 0 && <p className="mt-1 text-xs text-silver">Fields: {changed.join(', ').replace(/_/g, ' ')}</p>}
            {h.note && <p className="mt-1 text-xs text-pearl">“{h.note}”</p>}
          </li>
        )
      })}
    </ol>
  )
}

/** Edit a relationship: confirmed ones can only be changed by the owner; others may dispute them. */
export function RelationshipSheet({ open, onClose, rel, role, persons, tree, onChanged }: { open: boolean; onClose: () => void; rel: Relationship | null; role: TreeRole; persons: Person[]; tree: string; onChanged: () => void }) {
  const [subtype, setSubtype] = useState('')
  const [status, setStatus] = useState('')
  const [note, setNote] = useState('')
  const [years, setYears] = useState({ start: '', end: '' })
  const [history, setHistory] = useState<Revision[] | null>(null)
  const [sources, setSources] = useState<SourceRow[]>([])
  const [src, setSrc] = useState('')
  const [newSrc, setNewSrc] = useState({ title: '', kind: 'family_record', citation: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!open || !rel) return
    setSubtype(rel.subtype)
    setStatus(rel.status)
    setNote('')
    setYears({ start: str(rel.start_year), end: str(rel.end_year) })
    setHistory(null)
    setError(undefined)
    let alive = true
    if (role !== 'viewer') void rootsService.sources(tree).then((s) => alive && setSources(s)).catch(() => {})
    return () => {
      alive = false
    }
  }, [open, rel, role, tree])
  if (!rel) return null
  const a = persons.find((x) => x.id === rel.a), b = persons.find((x) => x.id === rel.b)
  const confirmed = rel.status === 'family_confirmed' || rel.status === 'document_supported'
  const lockedForEditor = role === 'editor' && confirmed
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await fn()
      onChanged()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const subtypes = rel.kind === 'parent_of' ? SUBTYPES.parent : rel.kind === 'spouse_of' ? SUBTYPES.spouse : rel.kind === 'sibling_of' ? SUBTYPES.sibling : SUBTYPES.other
  const title = rel.kind === 'parent_of' ? `${fullName(a)} → parent of ${fullName(b)}` : `${fullName(a)} · ${fullName(b)}`
  return (
    <Sheet open={open} onClose={onClose} title="Relationship">
      <div className="flex flex-col gap-5">
        <div>
          <p className="text-sm text-pearl">{title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={rel.status} />
            <span className="text-[0.7rem] text-silver">{SUBTYPE_LABEL[rel.subtype] ?? rel.label} · {rel.sources} source{rel.sources === 1 ? '' : 's'}</span>
          </div>
          {rel.dispute_note && <p className="mt-2 text-xs text-red-300 light:text-red-700">Disputed: {rel.dispute_note}</p>}
        </div>
        {role === 'viewer' ? (
          <Note>You have view-only access to this tree.</Note>
        ) : (
          <>
            {lockedForEditor && <Note>Confirmed relationships can only be changed by the tree owner. You can dispute it with an explanation; the original is kept.</Note>}
            {!lockedForEditor && rel.kind !== 'other' && <ChoiceCards label="Type" value={subtype} onChange={setSubtype} options={subtypes} />}
            <Select
              label="Status"
              value={status}
              onChange={setStatus}
              placeholder="Status"
              options={lockedForEditor ? [rel.status, 'disputed'] : ['unconfirmed', 'family_confirmed', 'document_supported', 'disputed']}
              labels={{ unconfirmed: 'Unconfirmed', family_confirmed: 'Family-confirmed', document_supported: 'Document-supported (needs a source)', disputed: 'Disputed' }}
            />
            {status === 'disputed' && <TextArea label="Why is it disputed?" value={note} onChange={setNote} rows={2} />}
            {!lockedForEditor && rel.kind === 'spouse_of' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Marriage year" inputMode="numeric" value={years.start} onChange={(e) => setYears({ ...years, start: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                <Field label="Ended (year)" inputMode="numeric" value={years.end} onChange={(e) => setYears({ ...years, end: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
              </div>
            )}
            <Button
              block
              loading={busy}
              onClick={() =>
                run(() =>
                  rootsService.updateRelationship(
                    rel.id,
                    lockedForEditor
                      ? { status, dispute_note: note }
                      : { subtype, status, dispute_note: note || undefined, ...(rel.kind === 'spouse_of' ? { start_year: num(years.start), end_year: num(years.end) } : {}) },
                    rel.version,
                  ),
                )
              }
            >
              Save relationship
            </Button>
            <div className="rounded-2xl border border-gunmetal p-4">
              <p className="text-sm text-pearl">Supporting source</p>
              <p className="mt-1 text-[0.7rem] text-silver">Family records, photographs, registers, letters, cemetery records, oral histories or community archives.</p>
              {sources.length > 0 && (
                <div className="mt-3 flex gap-2">
                  <div className="flex-1"><Select label="Existing source" value={src} onChange={setSrc} placeholder="Choose" options={sources.map((s) => s.id)} labels={Object.fromEntries(sources.map((s) => [s.id, s.title]))} /></div>
                </div>
              )}
              {!src && (
                <div className="mt-3 flex flex-col gap-3">
                  <Field label="New source title" value={newSrc.title} onChange={(e) => setNewSrc({ ...newSrc, title: e.target.value })} />
                  <Select label="Kind" value={newSrc.kind} onChange={(x) => setNewSrc({ ...newSrc, kind: x })} placeholder="Kind" options={SOURCE_KINDS.map(([k]) => k)} labels={Object.fromEntries(SOURCE_KINDS)} />
                  <Field label="Reference (optional)" value={newSrc.citation} onChange={(e) => setNewSrc({ ...newSrc, citation: e.target.value })} />
                </div>
              )}
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                loading={busy}
                onClick={() =>
                  run(async () => {
                    const sid = src || (newSrc.title.trim().length >= 2 ? await rootsService.saveSource(tree, null, newSrc) : null)
                    if (!sid) throw new Error('Choose or name a source')
                    await rootsService.cite(sid, 'relationship', rel.id)
                  })
                }
              >
                Attach source
              </Button>
            </div>
            {(!confirmed || role === 'owner') && (
              <Button variant="danger" size="sm" onClick={() => window.confirm('Remove this relationship? It stays in the revision history.') && run(() => rootsService.deleteRelationship(rel.id))}>
                Remove relationship
              </Button>
            )}
          </>
        )}
        {role !== 'viewer' && (
          <div>
            <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => rootsService.history(rel.id).then(setHistory).catch((e: Error) => setError(e.message))}>
              View relationship history
            </Button>
            {history && <div className="mt-3"><HistoryList items={history} /></div>}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
      </div>
    </Sheet>
  )
}

export const SOURCE_KINDS: [string, string][] = [
  ['family_record', 'Family record'],
  ['photograph', 'Historical photograph'],
  ['birth_record', 'Birth record'],
  ['marriage_record', 'Marriage record'],
  ['death_record', 'Death record'],
  ['letter', 'Historical letter'],
  ['cemetery_record', 'Cemetery record'],
  ['oral_history', 'Oral history'],
  ['community_archive', 'Community archive'],
  ['other', 'Other authorised document'],
]
