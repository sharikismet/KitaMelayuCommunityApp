import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Check as CheckIcon } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Check, Section, Segmented } from '@/components/ui/FormBits'
import { Card } from '@/components/ui/primitives'
import { cn } from '@/lib/asset'
import { rootsService, type LivingStatus } from '@/services/roots'
import { Note, RootsKeyed } from './shared'

type Rel = { given_name: string; surname: string; living_status: LivingStatus; birth_year: string }
const blank = (surname = ''): Rel => ({ given_name: '', surname, living_status: 'unknown', birth_year: '' })
const SLOTS = [
  ['father', 'Father', 'male'],
  ['mother', 'Mother', 'female'],
  ['pgf', 'Father’s father', 'male'],
  ['pgm', 'Father’s mother', 'female'],
  ['mgf', 'Mother’s father', 'male'],
  ['mgm', 'Mother’s mother', 'female'],
] as const
type Slot = (typeof SLOTS)[number][0]

export function TreeCreatePage() {
  return (
    <RootsKeyed>
      <TreeCreate />
    </RootsKeyed>
  )
}

/** Guided onboarding: name the tree, start with yourself (or any known person), add only who you know. */
function TreeCreate() {
  const { profile } = useApp()
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [info, setInfo] = useState({ name: '', description: '', branch: 'combined' })
  const [withSelf, setWithSelf] = useState(true)
  const parts = (profile?.full_name ?? '').split(' ')
  const [self, setSelf] = useState({ given_name: parts[0] ?? '', surname: parts.slice(1).join(' '), gender: '', birth_year: '' })
  const [start, setStart] = useState<Rel>(blank())
  const [rels, setRels] = useState<Record<Slot, Rel>>(() => Object.fromEntries(SLOTS.map(([k]) => [k, blank()])) as Record<Slot, Rel>)
  const [confident, setConfident] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const steps = ['Your tree', 'Starting person', 'Who you know', 'Create']
  const setRel = (k: Slot, patch: Partial<Rel>) => setRels((r) => ({ ...r, [k]: { ...r[k], ...patch } }))
  const next = () => {
    setError(undefined)
    if (step === 0 && !info.name.trim()) return setError('Give your tree a name, for example “The Kassim family”.')
    if (step === 1 && (withSelf ? !self.given_name.trim() : !start.given_name.trim())) return setError('Enter a given name.')
    setStep((s) => s + 1)
  }
  const create = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const n = (s: string) => (s ? Number(s) : null)
      const id = await rootsService.createTree({
        name: info.name.trim(),
        description: info.description.trim() || undefined,
        branch: info.branch,
        self: withSelf ? { given_name: self.given_name.trim(), surname: self.surname.trim() || undefined, gender: self.gender || undefined, birth_year: n(self.birth_year) } : null,
      })
      const status = confident ? 'family_confirmed' : 'unconfirmed'
      let anchor: string | null = null
      const t = await rootsService.tree(id)
      anchor = t.persons.find((p) => p.is_me)?.id ?? null
      if (!anchor) {
        const p = await rootsService.savePerson(id, null, { given_name: start.given_name, surname: start.surname || null, living_status: start.living_status, birth_year: n(start.birth_year) })
        anchor = p.id
        await rootsService.updateTree(id, { reference_person: p.id })
      }
      const ids: Partial<Record<Slot, string>> = {}
      const addParent = async (child: string, slot: Slot, gender: string) => {
        const r = rels[slot]
        if (!r.given_name.trim()) return
        const res = await rootsService.addRelative({ anchor: child, relation: 'parent', person: { given_name: r.given_name.trim(), surname: r.surname.trim() || null, gender, living_status: r.living_status, birth_year: n(r.birth_year) }, subtype: 'biological', status })
        ids[slot] = res.person_id
      }
      await addParent(anchor, 'father', 'male')
      await addParent(anchor, 'mother', 'female')
      if (ids.father) { await addParent(ids.father, 'pgf', 'male'); await addParent(ids.father, 'pgm', 'female') }
      if (ids.mother) { await addParent(ids.mother, 'mgf', 'male'); await addParent(ids.mother, 'mgm', 'female') }
      if (ids.father && ids.mother) await rootsService.addRelative({ anchor: ids.father, relation: 'spouse', existing: ids.mother, subtype: 'spouse', status })
      nav(`/roots/trees/${id}`, { replace: true })
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <>
      <PageHeader title="New family tree" />
      <Page className="py-6 pb-16">
        <ol className="mb-6 flex gap-2" aria-label="Progress">
          {steps.map((s, i) => (
            <li key={s} className="flex-1">
              <span className={cn('block h-1 rounded-full', i <= step ? 'bg-gold' : 'bg-gunmetal')} />
              <span className={cn('mt-1.5 block text-[0.6rem] uppercase tracking-[0.16em]', i === step ? 'text-gold' : 'text-silver')} aria-current={i === step ? 'step' : undefined}>{s}</span>
            </li>
          ))}
        </ol>
        {step === 0 && (
          <Section title="Name your tree" hint="You can create separate maternal and paternal trees, and connect them later.">
            <Field label="Tree name" placeholder="The Kassim family" value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} />
            <TextArea label="Description (optional)" value={info.description} onChange={(description) => setInfo({ ...info, description })} rows={3} />
            <Segmented label="Which side?" value={info.branch} onChange={(branch) => setInfo({ ...info, branch })} options={[['combined', 'Whole family'], ['paternal', 'Paternal'], ['maternal', 'Maternal'], ['other', 'Other']]} />
            <Note>Every tree is private. Only you can see it until you invite relatives.</Note>
          </Section>
        )}
        {step === 1 && (
          <Section title="Who is the tree about?" hint="Most people start with themselves. If you are recording someone else’s family, start with any person you know.">
            <Segmented label="Start with" value={withSelf ? 'self' : 'other'} onChange={(v) => setWithSelf(v === 'self')} options={[['self', 'Myself'], ['other', 'Someone else']]} />
            {withSelf ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Given name" value={self.given_name} onChange={(e) => setSelf({ ...self, given_name: e.target.value })} />
                  <Field label="Surname" value={self.surname} onChange={(e) => setSelf({ ...self, surname: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Segmented label="Gender (optional)" value={self.gender} onChange={(gender) => setSelf({ ...self, gender })} options={[['', '—'], ['female', 'F'], ['male', 'M']]} />
                  <Field label="Birth year (optional)" inputMode="numeric" value={self.birth_year} onChange={(e) => setSelf({ ...self, birth_year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                </div>
                <Note>Your record is linked to your account with your own consent. A link is not proof of ancestry, and you can remove it at any time.</Note>
              </>
            ) : (
              <RelFields r={start} onChange={(p) => setStart({ ...start, ...p })} />
            )}
          </Section>
        )}
        {step === 2 && (
          <Section title="Add who you know" hint="Only parents? That’s a perfect start. Leave anyone you don’t know empty — nothing is invented, and other families’ records may later fill the gaps.">
            {SLOTS.map(([k, label]) => {
              const needs = k.startsWith('p') ? rels.father.given_name.trim() : k.startsWith('m') && k !== 'mother' ? rels.mother.given_name.trim() : 'ok'
              if (!needs) return null
              return (
                <Card key={k} className="p-4">
                  <p className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.2em] text-gold">{label}</p>
                  <RelFields r={rels[k]} onChange={(p) => setRel(k, p)} />
                </Card>
              )
            })}
            <Check checked={confident} onChange={setConfident}>These relationships are confirmed by my family (otherwise they are recorded as unconfirmed)</Check>
          </Section>
        )}
        {step === 3 && (
          <Section title="Ready">
            <Card className="p-5">
              <p className="font-display text-lg font-semibold">{info.name}</p>
              <ul className="mt-3 flex flex-col gap-1.5 text-sm text-silver">
                <li className="flex items-center gap-2"><CheckIcon className="size-3.5 text-gold" /> Starting with {withSelf ? 'you' : start.given_name}</li>
                {SLOTS.filter(([k]) => rels[k].given_name.trim()).map(([k, label]) => (
                  <li key={k} className="flex items-center gap-2"><CheckIcon className="size-3.5 text-gold" /> {label}: {rels[k].given_name}</li>
                ))}
              </ul>
            </Card>
            <Note>You can add siblings, spouses, children, sources, photographs and stories next.</Note>
          </Section>
        )}
        {error && <p role="alert" className="mt-5 text-sm text-red-300 light:text-red-700">{error}</p>}
        <div className="mt-8 flex gap-3">
          {step > 0 && <Button variant="outline" onClick={() => setStep((s) => s - 1)} disabled={busy}>Back</Button>}
          {step < 3 ? <Button className="flex-1" onClick={next}>Continue</Button> : <Button className="flex-1" loading={busy} onClick={create}>Create family tree</Button>}
        </div>
      </Page>
    </>
  )
}

function RelFields({ r, onChange }: { r: Rel; onChange: (p: Partial<Rel>) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Given name" value={r.given_name} onChange={(e) => onChange({ given_name: e.target.value })} />
        <Field label="Surname" value={r.surname} onChange={(e) => onChange({ surname: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Segmented label="Status" value={r.living_status} onChange={(v) => onChange({ living_status: v as LivingStatus })} options={[['living', 'Living'], ['deceased', 'Deceased'], ['unknown', '?']]} />
        <Field label="Birth year (approx.)" inputMode="numeric" value={r.birth_year} onChange={(e) => onChange({ birth_year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
      </div>
    </div>
  )
}
