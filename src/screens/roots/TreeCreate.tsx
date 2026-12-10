import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Check as CheckIcon, Plus, Trash2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Check, Section, Segmented, Select } from '@/components/ui/FormBits'
import { Card } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import { rootsService, type LivingStatus } from '@/services/roots'
import { Note, RootsKeyed } from './shared'

type Rel = { given_name: string; middle_names: string; surname: string; birth_surname: string; gender: string; living_status: LivingStatus; birth_year: string; death_year: string; birth_place: string; ancestral_village: string; ancestral_district: string; alt_names: string; discoverable: boolean }
const blank = (): Rel => ({ given_name: '', middle_names:'', surname:'', birth_surname:'', gender:'', living_status:'unknown', birth_year:'', death_year:'', birth_place:'', ancestral_village:'', ancestral_district:'', alt_names:'', discoverable:false })
const SLOTS = [
  ['father', 'Father', 'male'],
  ['mother', 'Mother', 'female'],
  ['pgf', 'Father’s father', 'male'],
  ['pgm', 'Father’s mother', 'female'],
  ['mgf', 'Mother’s father', 'male'],
  ['mgm', 'Mother’s mother', 'female'],
] as const
type Slot = (typeof SLOTS)[number][0]
type Anchor = Slot | 'self'
type Sibling = { key: number; anchor: Anchor; person: Rel }
const name=(p:Rel)=>[p.given_name,p.middle_names,p.surname].map(v=>v.trim()).filter(Boolean).join(' ')
const year=(s:string)=>s.trim()?Number(s):null
const payload=(r:Rel,gender=r.gender)=>({
  given_name:r.given_name.trim(),middle_names:r.middle_names.trim()||null,surname:r.surname.trim()||null,birth_surname:r.birth_surname.trim()||null,
  gender:gender||null,living_status:r.living_status,birth_year:year(r.birth_year),death_year:r.living_status==='deceased'?year(r.death_year):null,
  birth_place:r.birth_place.trim()||null,ancestral_village:r.ancestral_village.trim()||null,ancestral_district:r.ancestral_district.trim()||null,
  alt_names:r.alt_names.split(',').map(x=>x.trim()).filter(Boolean),
  discoverable:r.living_status==='deceased'&&r.discoverable
})

export function TreeCreatePage() {
  return <RootsKeyed><TreeCreate /></RootsKeyed>
}

/** Guided setup, including both maternal and paternal branches and optional siblings. */
function TreeCreate() {
  const { profile,session } = useApp()
  const structured=session?.kind==='user'?session.user.nameParts:undefined
  const nav = useNavigate()
  const toast = useToast()
  const [step, setStep] = useState(0)
  const [info, setInfo] = useState({ name: '', description: '', branch: 'combined' })
  const [withSelf, setWithSelf] = useState(true)
  const parts = (profile?.full_name ?? '').trim().split(/\s+/).filter(Boolean)
  const [self,setSelf]=useState<Rel>(()=>({...blank(),given_name:structured?.firstName??parts[0]??'',middle_names:structured?.middleNames??(parts.length>2?parts.slice(1,-1).join(' '):''),surname:structured?.surname??(parts.length>1?parts[parts.length-1]:''),living_status:'living'}))
  const [start, setStart] = useState<Rel>(blank())
  const [rels, setRels] = useState<Record<Slot, Rel>>(() => Object.fromEntries(SLOTS.map(([k]) => [k, blank()])) as Record<Slot, Rel>)
  const [siblings,setSiblings]=useState<Sibling[]>([])
  const [sequence,setSequence]=useState(0)
  const [confident, setConfident] = useState(false)
  const [married,setMarried]=useState(false)
  const [shareHistorical,setShareHistorical]=useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const steps = ['Your tree', 'Starting person', 'Family members', 'Create']
  const visibleSlot=(k:Slot)=>k==='pgf'||k==='pgm'?!!rels.father.given_name.trim():k==='mgf'||k==='mgm'?!!rels.mother.given_name.trim():true
  const setRel = (k: Slot, patch: Partial<Rel>) => setRels((r) => ({ ...r, [k]: { ...r[k], ...patch } }))
  const next = () => {
    setError(undefined)
    if (step === 0 && !info.name.trim()) return setError('Give your tree a name, for example “The Kassim family”.')
    if (step === 1 && !(withSelf?self:start).given_name.trim()) return setError('Enter a first name.')
    setStep((s) => s + 1)
  }
  const addSibling=(anchor:Anchor)=>{
    const key=sequence
    setSequence(v=>v+1)
    setSiblings(s=>[...s,{key,anchor,person:blank()}])
  }
  const siblingFields=(anchor:Anchor,label:string)=><div className="mt-3 flex flex-col gap-3">
    {siblings.filter(s=>s.anchor===anchor).map((s,i)=><Card key={s.key} className="p-4">
      <div className="mb-3 flex items-center justify-between"><p className="text-sm font-medium text-gold">{label} · sibling {i+1}</p><button type="button" aria-label="Remove sibling" onClick={()=>setSiblings(list=>list.filter(x=>x.key!==s.key))}><Trash2 className="size-4 text-silver"/></button></div>
      <RelFields r={s.person} onChange={patch=>setSiblings(list=>list.map(x=>x.key===s.key?{...x,person:{...x.person,...patch}}:x))}/>
    </Card>)}
    <Button size="sm" variant="outline" icon={<Plus className="size-4"/>} onClick={()=>addSibling(anchor)}>Add {label.toLowerCase()} sibling</Button>
  </div>

  const create = async () => {
    setBusy(true)
    setError(undefined)
    let created:string|null=null
    try {
      const id = await rootsService.createTree({
        name: info.name.trim(),
        description: info.description.trim() || undefined,
        branch: info.branch,
        self: withSelf ? { given_name: self.given_name.trim(), surname: self.surname.trim() || undefined, gender: self.gender || undefined, birth_year: year(self.birth_year) } : null,
      })
      created=id
      const status = confident ? 'family_confirmed' : 'unconfirmed'
      const t = await rootsService.tree(id)
      const own=t.persons.find(p=>p.is_me)
      let anchor: string
      if (withSelf && own) {
        anchor=own.id
        // Existing RPC creates the self claim; the normal versioned person editor stores the additional names/details.
        await rootsService.savePerson(id,own.id,{...payload(self),living_status:'living',living_consent:'self',discoverable:false},own.version)
      } else if (withSelf) {
        throw new Error('The starting account-linked record could not be found.')
      } else {
        const p = await rootsService.savePerson(id, null, payload(start))
        anchor = p.id
        await rootsService.updateTree(id, { reference_person: p.id })
      }
      const ids: Partial<Record<Anchor, string>> = {self:anchor}
      const addParent = async (child: string, slot: Slot, gender: string) => {
        const r = rels[slot]
        if (!r.given_name.trim()) return
        const res = await rootsService.addRelative({ anchor: child, relation: 'parent', person: payload(r,gender), subtype: 'biological', status })
        ids[slot] = res.person_id
      }
      await addParent(anchor, 'father', 'male')
      await addParent(anchor, 'mother', 'female')
      if (ids.father) { await addParent(ids.father, 'pgf', 'male'); await addParent(ids.father, 'pgm', 'female') }
      if (ids.mother) { await addParent(ids.mother, 'mgf', 'male'); await addParent(ids.mother, 'mgm', 'female') }
      if (married && ids.father && ids.mother) await rootsService.addRelative({ anchor: ids.father, relation: 'spouse', existing: ids.mother, subtype: 'spouse', status })
      for(const s of siblings){
        const parent=ids[s.anchor]
        if(parent&&s.person.given_name.trim())await rootsService.addRelative({anchor:parent,relation:'sibling',person:payload(s.person),subtype:'unspecified',status})
      }
      if(shareHistorical){await rootsService.setDiscovery(true);await rootsService.setDirectory(id,true)}
      nav(`/roots/trees/${id}`, { replace: true })
    } catch (e) {
      if(created){
        // A sequential wizard can have successfully saved part of the tree. Never create a duplicate on retry.
        toast('Tree created, but some details could not be saved: '+(e as Error).message+'. Open the tree to finish.')
        nav(`/roots/trees/${created}`,{replace:true})
      }else setError((e as Error).message)
    } finally {setBusy(false)}
  }
  return (
    <>
      <PageHeader title="New family tree" />
      <Page className="py-6 pb-16">
        <ol className="mb-6 flex gap-2" aria-label="Progress">
          {steps.map((s, i) => (
            <li key={s} className="min-w-0 flex-1">
              <span className={cn('block h-1 rounded-full', i <= step ? 'bg-gold' : 'bg-gunmetal')} />
              <span className={cn('mt-1.5 block text-[0.6rem] uppercase tracking-wide', i === step ? 'text-gold' : 'text-silver')} aria-current={i === step ? 'step' : undefined}>{s}</span>
            </li>
          ))}
        </ol>
        {step === 0 && (
          <Section title="Name your tree" hint="Record both maternal and paternal families, including birth surnames.">
            <Field label="Tree name" placeholder="The Kassim family" value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} />
            <TextArea label="Description (optional)" value={info.description} onChange={(description) => setInfo({ ...info, description })} rows={3} />
            <Select label="Which side?" value={info.branch} onChange={branch=>setInfo({...info,branch})} options={['combined','paternal','maternal','other']} labels={{combined:'Whole family',paternal:'Paternal',maternal:'Maternal',other:'Other'}} placeholder="Choose side"/>
            <Check checked={shareHistorical} onChange={setShareHistorical}>Share this family branch name with Kita members and enable community discovery</Check><Note>Your branch name can be found by surname even before historical records are added. Individually shared deceased adults and living adults who confirm and share their own account records may appear in previews. Enabling community discovery also makes your other individually shared historical records searchable. Unshared living relatives, children and private files remain protected.</Note>
          </Section>
        )}
        {step === 1 && (
          <Section title="Who is the tree about?">
            <Segmented label="Start with" value={withSelf ? 'self' : 'other'} onChange={(v) => setWithSelf(v === 'self')} options={[['self', 'Myself'], ['other', 'Someone else']]} />
            {withSelf ? <>
              <p className="text-xs text-silver">Check the suggested name parts and correct them before creating your record.</p>
              <RelFields r={self} onChange={p=>setSelf(v=>({...v,...p}))} self/>
              <Note>Your own record is linked to your account with your consent. This does not prove ancestry.</Note>
            </> : <RelFields r={start} onChange={p=>setStart(v=>({...v,...p}))}/>}
          </Section>
        )}
        {step === 2 && (
          <Section title="Add your relatives" hint="Add the people you know. Empty records are skipped. You can add your own siblings, aunts, uncles and your grandparents’ siblings.">
            {siblingFields('self',withSelf?'Your':'Starting person’s')}
            {SLOTS.filter(([k])=>visibleSlot(k)).map(([k,label])=>(
              <Card key={k} className="p-4">
                <p className="mb-3 text-[0.66rem] font-semibold uppercase tracking-wide text-gold">{label}</p>
                <RelFields r={rels[k]} onChange={p=>setRel(k,p)} fixedGender/>
                {rels[k].given_name.trim()&&siblingFields(k,label+'’s')}
              </Card>
            ))}
            {!!rels.father.given_name.trim()&&!!rels.mother.given_name.trim()&&<Check checked={married} onChange={setMarried}>Record these parents as spouses</Check>}
            <Check checked={confident} onChange={setConfident}>These relationships are confirmed by my family (otherwise they are unconfirmed)</Check>
          </Section>
        )}
        {step === 3 && (
          <Section title="Ready">
            <Card className="p-5">
              <p className="font-display text-lg font-semibold">{info.name}</p>
              <ul className="mt-3 flex flex-col gap-2 text-sm text-silver">
                <li className="flex items-center gap-2"><CheckIcon className="size-3.5 text-gold"/> Starting with {name(withSelf?self:start)}</li>
                {SLOTS.filter(([k])=>visibleSlot(k)&&rels[k].given_name.trim()).map(([k,label])=><li key={k} className="flex items-center gap-2"><CheckIcon className="size-3.5 text-gold"/>{label}: {name(rels[k])}</li>)}
                {siblings.filter(s=>s.person.given_name.trim()&&(s.anchor==='self'||(visibleSlot(s.anchor)&&rels[s.anchor].given_name.trim()))).map(s=><li key={s.key} className="flex items-center gap-2"><CheckIcon className="size-3.5 text-gold"/>Sibling of {s.anchor==='self'?name(withSelf?self:start):name(rels[s.anchor])}: {name(s.person)}</li>)}
              </ul>
            </Card>
            <Note>You can complete relationships, exact dates, historical sources and photographs after creation. Siblings are recorded without assuming which parents they share.</Note>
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

function RelFields({r,onChange,self=false,fixedGender=false}:{r:Rel;onChange:(p:Partial<Rel>)=>void;self?:boolean;fixedGender?:boolean}) {
  const field=(key:'given_name'|'middle_names'|'surname'|'birth_surname'|'birth_place'|'ancestral_village'|'ancestral_district'|'alt_names',label:string)=><Field label={label} value={r[key]} onChange={e=>onChange({[key]:e.target.value})}/>
  return <div className="flex min-w-0 flex-col gap-3">
    {field('given_name','First name')}
    {field('middle_names','Middle name(s)')}
    {field('surname','Surname / last name')}
    {field('birth_surname','Maiden / birth surname (if different)')}
    {!fixedGender&&<Select label="Gender (optional)" value={r.gender} onChange={gender=>onChange({gender})} options={['female','male','other']} labels={{female:'Female',male:'Male',other:'Other'}} placeholder="Not recorded"/>}
    {!self&&<Select label="Living status" value={r.living_status} onChange={v=>onChange({living_status:v as LivingStatus,discoverable:v==='deceased'?r.discoverable:false})} options={['living','deceased','unknown']} labels={{living:'Living',deceased:'Deceased',unknown:'Unknown'}} placeholder="Select status"/>}
    <Field label="Birth year (approx.)" inputMode="numeric" value={r.birth_year} onChange={e=>onChange({birth_year:e.target.value.replace(/\D/g,'').slice(0,4)})}/>
    {r.living_status==='deceased'&&<Field label="Death year (approx.)" inputMode="numeric" value={r.death_year} onChange={e=>onChange({death_year:e.target.value.replace(/\D/g,'').slice(0,4)})}/>}
    <details className="rounded-xl border border-gunmetal p-3"><summary className="cursor-pointer text-sm text-gold">More details (optional)</summary><div className="mt-3 flex flex-col gap-3">{field('birth_place','Birthplace')}{field('ancestral_village','Ancestral village / town')}{field('ancestral_district','Ancestral district')}{field('alt_names','Alternative spellings (comma separated)')}</div></details>
    {!self&&r.living_status==='deceased'&&<Check checked={r.discoverable} onChange={discoverable=>onChange({discoverable})}>Allow other members to discover this historical ancestor</Check>}
  </div>
}
