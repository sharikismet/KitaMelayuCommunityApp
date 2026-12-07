import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BadgeCheck, Eye, Lock, MailCheck, ShieldCheck } from 'lucide-react'
import { answeredShare } from '@/lib/compatibility'
import { matrimonyService, type MyMatrimonyProfile } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Check } from '@/components/ui/FormBits'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { ProfileForm } from './ProfileForm'
import { QuestionnaireForm } from './Questionnaire'
import { PreferencesForm } from './PreferencesForm'
import { PhotoManager } from './Photos'
import { VerificationPanel } from './Verification'
import { PreviewCard } from './ProfileView'
import { PrivacyNote, Steps, Suspended } from './shared'
import { ReviewStatusCard, basicsDone, prefsDone, reviewStep } from './Review'

const STEPS = ['Consent', 'About you', 'Questionnaire', 'Preferences', 'Photographs', 'Verification', 'Submit']

export function MatrimonySetup() {
  return (
    <GuestGate title="Kita Matrimony" body="Sign in to create your matrimonial profile.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  const [params, setParams] = useSearchParams()
  const step = Math.min(Math.max(Number(params.get('step') ?? 0), 0), STEPS.length - 1)
  const go = (i: number) => {
    setParams({ step: String(i) }, { replace: false })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const next = () => {
    reload()
    go(step + 1)
  }
  // Resume where the member left off.
  useEffect(() => {
    if (!profile || params.get('step') !== null) return
    const basics = !!(profile.gender && profile.country && profile.marital_status)
    const prefs = !!(profile.preferences.gender && profile.preferences.age_min)
    setParams({ step: String(!basics ? 1 : answeredShare(profile.answers) < 30 ? 2 : !prefs ? 3 : 6) }, { replace: true })
  }, [profile, params, setParams])

  const done = profile
    ? [
        !!profile.consent_at,
        !!(profile.gender && profile.country && profile.marital_status),
        answeredShare(profile.answers) >= 30,
        !!(profile.preferences.gender && profile.preferences.age_min),
        false,
        profile.identity_status !== 'unverified',
        profile.review_status !== 'draft',
      ]
    : STEPS.map(() => false)

  return (
    <>
      <PageHeader
        title="Your matrimonial profile"
        right={
          profile ? (
            <Link to="/matches" className="px-3 text-[0.78rem] font-medium text-gold">
              Save & exit
            </Link>
          ) : undefined
        }
      />
      <Page className="py-6 pb-16">
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && (
          <>
            <Steps steps={STEPS} current={profile ? step : 0} done={done} onPick={(i) => profile && go(i)} />
            <p className="mt-3 text-[0.7rem] text-silver">Use the save or continue button before leaving each step. Questionnaire answers also save as you go.</p>
            {profile?.suspended_at && (
              <div className="mt-6">
                <Suspended reason={profile.suspension_reason} />
              </div>
            )}
            <div className="mt-8">
              {!profile || step === 0 ? (
                <ConsentStep profile={profile} onDone={() => { reload(); go(1) }} />
              ) : step === 1 ? (
                <ProfileForm profile={profile} onSaved={next} submitLabel="Save and continue" />
              ) : step === 2 ? (
                <QuestionnaireForm initial={profile.answers} onDone={next} doneLabel="Continue to preferences" />
              ) : step === 3 ? (
                <PreferencesForm profile={profile} onSaved={next} submitLabel="Save and continue" />
              ) : step === 4 ? (
                <div className="flex flex-col gap-6">
                  <PhotoManager publicId={profile.public_id} suspended={!!profile.suspended_at} />
                  <Button size="lg" block onClick={next}>
                    Continue
                  </Button>
                </div>
              ) : step === 5 ? (
                <div className="flex flex-col gap-6">
                  <VerificationPanel profile={profile} onChanged={reload} />
                  <Button size="lg" block variant="outline" onClick={next}>
                    {profile.identity_status === 'unverified' ? 'Skip for now' : 'Continue'}
                  </Button>
                </div>
              ) : (
                <ReviewStep profile={profile} onChanged={reload} />
              )}
            </div>
          </>
        )}
      </Page>
    </>
  )
}

function ConsentStep({ profile, onDone }: { profile: MyMatrimonyProfile | null; onDone: () => void }) {
  const [name, setName] = useState(profile?.first_name ?? '')
  const [dob, setDob] = useState(profile?.date_of_birth ?? '')
  const [adult, setAdult] = useState(!!profile)
  const [consent, setConsent] = useState(!!profile?.consent_at)
  const [privacy, setPrivacy] = useState(!!profile)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const max = new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) return setError('Please enter your preferred first name.')
    if (!dob) return setError('Please enter your date of birth.')
    if (!adult || !consent || !privacy) return setError('Please confirm each statement to continue.')
    setBusy(true)
    setError(undefined)
    try {
      await matrimonyService.start(name.trim(), dob, true)
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-xl font-semibold">Before you begin</h2>
        <p className="mt-2 text-sm leading-relaxed text-silver">Kita Matrimony is a respectful, marriage-oriented introduction service for consenting Sri Lankan Malay adults in Sri Lanka and overseas. Taking part is entirely optional.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Info icon={<Lock className="size-4" />} title="Private by default">Your matrimonial profile is separate from your community profile and stays hidden until you choose to appear in introductions.</Info>
        <Info icon={<Eye className="size-4" />} title="Photographs stay private">No one sees your photographs until you have both accepted an introduction and you choose to share them with that person.</Info>
        <Info icon={<MailCheck className="size-4" />} title="Email is not identity">A confirmed email address shows you control that inbox. It does not prove who you are or how old you are.</Info>
        <Info icon={<BadgeCheck className="size-4" />} title="Identity verification required">An authorised Kita reviewer must verify your identity and adult age before you can appear in introductions. Your profile must also be approved.</Info>
      </div>
      <Field label="Preferred first name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} hint="Shown to eligible members. Your full name is never shown." />
      <Field
        label="Date of birth (private)"
        type="date"
        value={dob}
        max={max}
        disabled={profile?.identity_status === 'pending'}
        onChange={(e) => setDob(e.target.value)}
        hint="Used to confirm you are 18 or over and to show your age. Never shown to other members."
      />
      <div>
        <Check checked={adult} onChange={setAdult}>
          I am 18 or older and I am seeking marriage.
        </Check>
        <Check checked={consent} onChange={setConsent}>
          I consent to taking part in Kita Matrimony and to my matrimonial information being used to suggest compatible introductions. I can pause or delete my matrimonial profile at any time.
        </Check>
        <Check checked={privacy} onChange={setPrivacy}>
          I understand that my photographs and questionnaire answers stay private, and that I control what I share and with whom.
        </Check>
      </div>
      {error && <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">{error}</p>}
      <Button type="submit" size="lg" block loading={busy}>
        {profile ? 'Save and continue' : 'Agree and create my profile'}
      </Button>
    </form>
  )
}

function Info({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="rounded-card border border-gunmetal bg-carbon p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-pearl">
        <span className="text-gold">{icon}</span> {title}
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-silver">{children}</p>
    </div>
  )
}

function ReviewStep({ profile, onChanged }: { profile: MyMatrimonyProfile; onChanged: () => void }) {
  const preview = useAsync(() => matrimonyService.preview(), [profile.public_id, profile.status, profile.review_status])
  const checks: [string, boolean, number][] = [
    ['Profile basics', basicsDone(profile), 1],
    ['Partner preferences', prefsDone(profile), 3],
    [`Questionnaire · ${answeredShare(profile.answers)}% answered`, answeredShare(profile.answers) >= 30, 2],
  ]
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-xl font-semibold">Review and submit</h2>
        <p className="mt-2 text-sm text-silver">This is exactly what eligible members will see once you are approved and active. Your date of birth, contact details, photographs and unshared answers are never shown.</p>
      </div>
      {preview.loading && <Skeleton className="h-64 rounded-card" />}
      {preview.data && <PreviewCard p={preview.data} />}
      <Card className="divide-y divide-gunmetal">
        {checks.map(([l, ok, s]) => (
          <div key={l} className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm">
            <span className={ok ? 'text-pearl' : 'text-silver'}>{l}</span>
            {ok ? (
              <ShieldCheck className="size-4 text-gold" />
            ) : (
              <Link to={`/matches/setup?step=${s}`} className="text-xs text-gold">
                {s === 2 ? 'Recommended' : 'Required'}
              </Link>
            )}
          </div>
        ))}
      </Card>
      {answeredShare(profile.answers) < 30 && <PrivacyNote>Compatibility percentages appear only when you and another member share enough answers. Answering more of the questionnaire makes suggestions more meaningful.</PrivacyNote>}
      {reviewStep(profile) === 'live' ? (
        <Link to="/matches">
          <Button size="lg" block>
            Go to introductions
          </Button>
        </Link>
      ) : (
        <ReviewStatusCard profile={profile} onChanged={onChanged} />
      )}
    </div>
  )
}
