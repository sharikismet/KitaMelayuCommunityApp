import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Eye } from 'lucide-react'
import { DISTRICTS } from '@/data/districts'
import { COUNTRIES, EDUCATION, GENDER, LANGUAGES, MARITAL } from '@/data/matrimony'
import { matrimonyService, type MyMatrimonyProfile } from '@/services/matrimony'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Section, Segmented, Select } from '@/components/ui/FormBits'
import { ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { NeedsProfile } from './Gate'
import { OptionPill } from './shared'
import { DeleteMatrimony } from './DeleteMatrimony'

/** Matrimonial profile basics. Separate from the community profile and private by default. */
export function ProfileForm({ profile, onSaved, submitLabel = 'Save profile' }: { profile: MyMatrimonyProfile; onSaved: () => void; submitLabel?: string }) {
  const toast = useToast()
  const [f, setF] = useState({
    first_name: profile.first_name,
    date_of_birth: profile.date_of_birth,
    gender: profile.gender ?? '',
    country: profile.country ?? 'Sri Lanka',
    district: profile.district ?? '',
    height_cm: profile.height_cm ? String(profile.height_cm) : '',
    marital_status: profile.marital_status ?? '',
    education: profile.education ?? '',
    occupation: profile.occupation ?? '',
    languages: profile.languages,
    about: profile.about ?? '',
    intentions: profile.intentions ?? '',
  })
  const [step, setStep] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const inFlight=useRef(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }))
  const dobLocked = profile.identity_status === 'pending'
  const verified = profile.identity_status === 'verified' || !!profile.adult_verified_at

  const submit = async () => {
    // Never submit implicitly on Enter or when a step's Continue button is replaced.
    if(step!==2||inFlight.current)return
    const errs: Record<string, string> = {}
    if (f.first_name.trim().length < 2) errs.first_name = 'Please enter your preferred first name.'
    if (!f.gender) errs.gender = 'Please choose one.'
    if (!f.country) errs.country = 'Please choose your country of residence.'
    if (!f.marital_status) errs.marital_status = 'Please choose one.'
    if (f.height_cm && (Number(f.height_cm) < 120 || Number(f.height_cm) > 230)) errs.height_cm = 'Between 120 and 230 cm.'
    setErrors(errs)
    if (Object.keys(errs).length) { setStep(0); window.scrollTo(0,0); return setFormError('Please review the highlighted fields.') }
    inFlight.current=true
    setSaving(true)
    setFormError(undefined)
    try {
      await matrimonyService.saveProfile({
        first_name: f.first_name.trim(),
        ...(dobLocked ? {} : { date_of_birth: f.date_of_birth }),
        gender: f.gender as 'female' | 'male',
        country: f.country,
        district: f.country === 'Sri Lanka' ? f.district || null : null,
        height_cm: f.height_cm ? Number(f.height_cm) : null,
        marital_status: f.marital_status,
        education: f.education || null,
        occupation: f.occupation,
        languages: f.languages,
        about: f.about,
        intentions: f.intentions,
      })
      toast('Profile saved')
      onSaved()
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      inFlight.current=false
      setSaving(false)
    }
  }

  return (
    <form onSubmit={e=>e.preventDefault()} noValidate className="flex flex-col gap-8">
      {profile.review_status === 'approved' && (
        <p className="rounded-2xl border border-gunmetal px-4 py-3 text-xs leading-relaxed text-silver">
          Your profile is approved. Changing your name, gender, marital status, location, education, occupation, “About me” or intentions sends it back for moderator review; suggestions pause meanwhile, but existing introductions continue. Questionnaire and preference changes never need re-approval.
        </p>
      )}
      <div className="space-y-2">
        <p className="text-sm font-medium text-gold">Step {step + 1} of 3 · {['Personal details', 'Education & work', 'In your words'][step]}</p>
        <div className="grid grid-cols-3 gap-2" aria-label="Profile steps">{['Personal', 'Work', 'About me'].map((label, i) => <button type="button" key={label} disabled={saving} onClick={() => { setStep(i); window.scrollTo(0,0) }} aria-current={step === i ? 'step' : undefined} className={`min-h-11 rounded-xl border text-xs ${step===i?'border-gold text-gold':'border-gunmetal text-silver'}`}>{label}</button>)}</div>
      </div>
      {step === 0 && <Section title="About you" hint="Only eligible Matrimony members see these details. Your exact date of birth is never shown — only your age.">
        <Field label="Preferred first name" value={f.first_name} maxLength={40} error={errors.first_name} onChange={(e) => set('first_name', e.target.value)} />
        <Field
          label="Date of birth (private)"
          type="date"
          value={f.date_of_birth}
          disabled={dobLocked}
          hint={dobLocked ? 'Locked while identity verification is in review.' : verified ? 'Changing it removes your identity and age verification and sends your profile for review again.' : 'Self-declared until verified. Shown to others as your age only.'}
          onChange={(e) => set('date_of_birth', e.target.value)}
        />
        <div>
          <Segmented label="I am a" value={f.gender} onChange={(v) => set('gender', v)} options={Object.entries(GENDER)} />
          {errors.gender && <p className="mt-1.5 text-xs text-red-300 light:text-red-700">{errors.gender}</p>}
        </div>
        <Select label="Country of residence" value={f.country} onChange={(v) => set('country', v)} options={COUNTRIES} placeholder="Choose a country" error={errors.country} />
        {f.country === 'Sri Lanka' && <Select label="District (optional)" value={f.district} onChange={(v) => set('district', v)} options={[...DISTRICTS]} placeholder="Prefer not to say" />}
        <Select label="Marital status" value={f.marital_status} onChange={(v) => set('marital_status', v)} options={Object.keys(MARITAL)} labels={MARITAL} placeholder="Choose one" error={errors.marital_status} />
        <Field label="Height in cm (optional)" type="number" inputMode="numeric" value={f.height_cm} error={errors.height_cm} onChange={(e) => set('height_cm', e.target.value)} />
      </Section>}
      {step === 1 && <Section title="Education & work">
        <Select label="Education (optional)" value={f.education} onChange={(v) => set('education', v)} options={Object.keys(EDUCATION)} labels={EDUCATION} placeholder="Prefer not to say" />
        <Field label="Occupation (optional)" value={f.occupation} maxLength={80} onChange={(e) => set('occupation', e.target.value)} />
        <div>
          <p className="mb-2 text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">Languages spoken</p>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(LANGUAGES).map(([k, l]) => (
              <OptionPill className="min-h-12 rounded-xl text-sm" key={k} active={f.languages.includes(k)} onClick={() => set('languages', f.languages.includes(k) ? f.languages.filter((x) => x !== k) : [...f.languages, k])}>
                {l}
              </OptionPill>
            ))}
          </div>
        </div>
      </Section>}
      {step === 2 && <Section title="In your words" hint="For your safety, phone numbers and email addresses are not allowed here. Share contact details only when you are ready, inside a private conversation.">
        <TextArea label="About me" value={f.about} onChange={(v) => set('about', v.slice(0, 1000))} rows={5} placeholder="Your character, faith, family and what matters to you." />
        <TextArea label="Marriage intentions" value={f.intentions} onChange={(v) => set('intentions', v.slice(0, 500))} rows={3} placeholder="What you hope for in a marriage and a partner." />
      </Section>}
      {formError && (
        <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
          {formError}
        </p>
      )}
      <div className="flex gap-3">
        {step > 0 && <Button type="button" variant="outline" disabled={saving} onClick={() => { setStep(n=>n-1); window.scrollTo(0,0) }}>Back</Button>}
        {step < 2 ? <Button key="next-profile-step" type="button" className="flex-1" onClick={() => { setStep(step+1); window.scrollTo(0,0) }}>Continue</Button> : <Button key="save-profile" type="button" className="flex-1" loading={saving} onClick={()=>void submit()}>{submitLabel}</Button>}
      </div>
    </form>
  )
}

export function MatrimonyProfilePage() {
  return (
    <GuestGate title="Matrimony" body="Sign in to manage your matrimonial profile.">
      <Inner />
    </GuestGate>
  )
}
function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader
        title="Matrimonial profile"
        right={
          profile ? (
            <Link to="/matches/preview" aria-label="Preview profile" className="grid size-10 place-items-center rounded-full text-gold hover:bg-pearl/5">
              <Eye className="size-4" />
            </Link>
          ) : undefined
        }
      />
      <Page className="py-8 pb-16">
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <><ProfileForm profile={profile} onSaved={reload} /><DeleteMatrimony key={profile.public_id} profile={profile}/></>}
      </Page>
    </>
  )
}
