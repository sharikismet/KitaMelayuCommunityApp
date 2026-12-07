import { useState, type ReactNode } from 'react'
import { Check as CheckIcon, Lock } from 'lucide-react'
import { DISTRICTS } from '@/data/districts'
import { COUNTRIES, EDUCATION, MARITAL, SEEKING } from '@/data/matrimony'
import { QUESTION_BY_KEY } from '@/lib/compatibility'
import { matrimonyService, type EssentialKey, type MyMatrimonyProfile, type Preferences } from '@/services/matrimony'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Segmented, Select } from '@/components/ui/FormBits'
import { ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import { NeedsProfile } from './Gate'
import { PrivacyNote } from './shared'

type ListKey = 'countries' | 'districts' | 'marital' | 'timeline' | 'smoking' | 'children' | 'relocation' | 'family_involvement' | 'work_life'
const AGES = Array.from({ length: 63 }, (_, i) => String(18 + i))
const ANSWER_PREFS: [ListKey & EssentialKey, string][] = [
  ['timeline', 'Marriage timeline'],
  ['children', 'Children'],
  ['family_involvement', 'Family involvement'],
  ['relocation', 'Relocation'],
  ['work_life', 'Work-life balance'],
  ['smoking', 'Smoking'],
]

/** Partner preferences. Essential requirements are enforced in both directions before any scoring. */
export function PreferencesForm({ profile, onSaved, submitLabel = 'Save preferences' }: { profile: MyMatrimonyProfile; onSaved: () => void; submitLabel?: string }) {
  const toast = useToast()
  const [p, setP] = useState<Preferences>(() => ({
    gender: profile.preferences.gender ?? (profile.gender === 'male' ? 'female' : profile.gender === 'female' ? 'male' : undefined),
    age_min: profile.preferences.age_min ?? 21,
    age_max: profile.preferences.age_max ?? 40,
    ...profile.preferences,
    essential: profile.preferences.essential ?? ['age'],
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const ess = new Set(p.essential ?? [])
  const toggleEss = (k: EssentialKey) => setP((x) => ({ ...x, essential: ess.has(k) ? [...ess].filter((e) => e !== k) : [...ess, k] }))
  const toggleList = (k: ListKey, v: string) =>
    setP((x) => {
      const cur = (x[k] as string[] | undefined) ?? []
      return { ...x, [k]: cur.includes(v) ? cur.filter((y) => y !== v) : [...cur, v] }
    })

  const save = async () => {
    if (!p.gender) return setError('Please choose who you are looking for.')
    if ((p.age_min ?? 18) > (p.age_max ?? 80)) return setError('The minimum age must not be higher than the maximum age.')
    setSaving(true)
    setError(undefined)
    try {
      await matrimonyService.savePreferences(p)
      toast('Preferences saved')
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PrivacyNote icon={<Lock className="size-4" strokeWidth={1.6} />}>
        Mark a preference as <span className="text-pearl">Essential</span> only if it is truly required: members who do not meet it — or have not shared that information — are never suggested, and the same applies to you under their essentials. Flexible preferences guide the order of suggestions. We never infer religion, ethnicity, health or family relationships from names or photographs.
      </PrivacyNote>
      <Block title="Looking for">
        <Segmented label="Looking for" value={p.gender ?? ''} onChange={(v) => setP((x) => ({ ...x, gender: v as 'female' | 'male' }))} options={Object.entries(SEEKING).reverse() as [string, string][]} />
        <p className="text-[0.7rem] text-silver">Always applied in both directions.</p>
      </Block>
      <Block title="Age range" k="age" ess={ess} onEss={toggleEss}>
        <div className="grid grid-cols-2 gap-3">
          <Select label="From" value={String(p.age_min ?? 18)} onChange={(v) => setP((x) => ({ ...x, age_min: Number(v) }))} options={AGES} placeholder="Any" />
          <Select label="To" value={String(p.age_max ?? 80)} onChange={(v) => setP((x) => ({ ...x, age_max: Number(v) }))} options={AGES} placeholder="Any" />
        </div>
      </Block>
      <Block title="Where they live" k="location" ess={ess} onEss={toggleEss} hint="Districts apply to members living in Sri Lanka. Leave everything unselected for anywhere.">
        <Pills options={COUNTRIES.map((c) => [c, c])} value={p.countries} onToggle={(v) => toggleList('countries', v)} />
        <details className="group">
          <summary className="cursor-pointer text-xs text-gold">Districts in Sri Lanka{p.districts?.length ? ` · ${p.districts.length} selected` : ''}</summary>
          <div className="mt-3">
            <Pills options={DISTRICTS.map((d) => [d, d])} value={p.districts} onToggle={(v) => toggleList('districts', v)} />
          </div>
        </details>
      </Block>
      <Block title="Marital status" k="marital" ess={ess} onEss={toggleEss}>
        <Pills options={Object.entries(MARITAL)} value={p.marital} onToggle={(v) => toggleList('marital', v)} />
      </Block>
      <Block title="Minimum education" k="education" ess={ess} onEss={toggleEss}>
        <Select label="Education" value={p.education_min ?? ''} onChange={(v) => setP((x) => ({ ...x, education_min: v || undefined }))} options={Object.keys(EDUCATION).filter((e) => e !== 'other')} labels={EDUCATION} placeholder="No preference" />
      </Block>
      {ANSWER_PREFS.map(([k, title]) => (
        <Block key={k} title={title} k={k} ess={ess} onEss={toggleEss}>
          <Pills options={QUESTION_BY_KEY[k].options} value={p[k] as string[] | undefined} onToggle={(v) => toggleList(k, v)} />
        </Block>
      ))}
      <Block title="Identity verification" k="verified_only" ess={ess} onEss={toggleEss}>
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-silver">Prefer members whose identity a Kita moderator has verified</p>
          <Toggle label="Verified members" checked={!!p.verified_only} onChange={(v) => setP((x) => ({ ...x, verified_only: v || undefined }))} />
        </div>
      </Block>
      {error && <p className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">{error}</p>}
      <Button size="lg" block loading={saving} onClick={save}>
        {submitLabel}
      </Button>
    </div>
  )
}

function Block({ title, hint, k, ess, onEss, children }: { title: string; hint?: string; k?: EssentialKey; ess?: Set<EssentialKey>; onEss?: (k: EssentialKey) => void; children: ReactNode }) {
  const on = !!(k && ess?.has(k))
  return (
    <section className={cn('rounded-card border p-5 transition-colors', on ? 'border-gold/40' : 'border-gunmetal')}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-gold">{title}</h3>
        {k && onEss && (
          <button type="button" aria-pressed={on} onClick={() => onEss(k)} className={cn('flex min-h-11 items-center gap-1.5 rounded-pill border px-3 text-xs transition-colors', on ? 'border-gold/60 bg-gold/10 text-gold' : 'border-gunmetal text-silver hover:text-pearl')}>
            <Lock className="size-3" /> {on ? 'Essential' : 'Flexible'}
          </button>
        )}
      </div>
      {hint && <p className="-mt-2 mb-3 text-[0.72rem] text-silver">{hint}</p>}
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  )
}

function Pills({ options, value, onToggle }: { options: [string, string][]; value?: string[]; onToggle: (v: string) => void }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {options.map(([v, l]) => {
        const selected=!!value?.includes(v)
        return <button key={v} type="button" aria-pressed={selected} onClick={()=>onToggle(v)}
          className={cn('flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-gold',selected?'border-gold bg-gold/10 text-gold':'border-gunmetal text-pearl')}>
          <span>{l}</span><span aria-hidden="true" className={cn('grid size-5 shrink-0 place-items-center rounded-full border',selected?'border-gold bg-gold text-on-gold':'border-silver/50')}>{selected&&<CheckIcon className="size-3"/>}</span>
        </button>
      })}
    </div>
  )
}

export function PreferencesPage() {
  return (
    <GuestGate title="Kita Matrimony" body="Sign in to set your partner preferences.">
      <Inner />
    </GuestGate>
  )
}
function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Partner preferences" />
      <Page className="py-8 pb-16">
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <PreferencesForm profile={profile} onSaved={reload} />}
      </Page>
    </>
  )
}
