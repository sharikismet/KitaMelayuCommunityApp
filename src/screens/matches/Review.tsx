import { useState } from 'react'
import { Link } from 'react-router'
import { BadgeCheck, CircleDashed, Clock, MessageSquareWarning, ShieldCheck, XCircle } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { matrimonyService, type MyMatrimonyProfile } from '@/services/matrimony'
import { Button } from '@/components/ui/Button'
import { Check } from '@/components/ui/FormBits'
import { Card } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'

export const basicsDone = (p: MyMatrimonyProfile) => !!(p.consent_at && p.gender && p.country && p.marital_status)
export const prefsDone = (p: MyMatrimonyProfile) => !!(p.preferences.gender && p.preferences.age_min && p.preferences.age_max)
export const isVerified = (p: MyMatrimonyProfile) => p.identity_status === 'verified' && !!p.adult_verified_at

type Step = 'setup' | 'submit' | 'awaiting' | 'changes' | 'rejected' | 'verify' | 'activate' | 'live'
export function reviewStep(p: MyMatrimonyProfile): Step {
  if (p.status !== 'draft' && p.review_status === 'approved') return 'live'
  if (!basicsDone(p) || !prefsDone(p)) return 'setup'
  if (p.review_status === 'draft') return 'submit'
  if (p.review_status === 'pending') return 'awaiting'
  if (p.review_status === 'changes_requested') return 'changes'
  if (p.review_status === 'rejected') return 'rejected'
  if (!isVerified(p)) return 'verify'
  return 'activate'
}

const COPY: Record<Exclude<Step, 'live'>, { title: string; body: string }> = {
  setup: { title: 'Continue your application', body: 'Complete your profile basics and partner preferences. Everything is saved as you go and stays private.' },
  submit: { title: 'Ready to submit for approval', body: 'To protect the safety and integrity of our community, a Kita moderator reviews every matrimonial profile before it can take part in introductions.' },
  awaiting: { title: 'Your application is being reviewed', body: 'Thank you for your patience. A Kita moderator is reviewing your application to protect the safety and integrity of our community. You will be notified of the outcome. You can keep refining your questionnaire and preferences meanwhile.' },
  changes: { title: 'Changes requested', body: 'A moderator has asked for some changes before approving your profile. Please read their note, update your profile and resubmit.' },
  rejected: { title: 'Application not approved', body: 'Your application was not approved. Please read the moderator’s note. If you can address it, you may correct your profile and resubmit.' },
  verify: { title: 'Profile approved — verification needed', body: 'Your profile is approved. Before you can take part, an authorised Kita reviewer must verify your identity and that you are 18 or over.' },
  activate: { title: 'Ready to activate', body: 'Your profile is approved and your identity and age are verified. Activate it when you are ready. You choose separately whether to appear in introductions.' },
}

/** Separate records: email confirmation, identity, adult age and profile approval. */
export function VerificationRecords({ p }: { p: MyMatrimonyProfile }) {
  const { session } = useApp()
  const rows: [string, boolean, string][] = [
    ['Email address', !!session?.user?.emailVerified, session?.user?.emailVerified ? 'Confirmed — this does not verify identity or age' : 'Not confirmed'],
    ['Identity', p.identity_status === 'verified', p.identity_status === 'verified' ? `Verified${p.identity_method === 'in_person' ? ' in person' : ' by document'}` : p.identity_status === 'pending' ? 'Verification requested' : p.identity_status === 'rejected' ? 'Not verified — see note' : 'Not verified'],
    ['Adult age (18+)', !!p.adult_verified_at, p.adult_verified_at ? 'Verified by a Kita reviewer' : 'Self-declared — not yet verified'],
    ['Profile approval', p.review_status === 'approved', { draft: 'Not yet submitted', pending: 'Awaiting moderator review', changes_requested: 'Changes requested', rejected: 'Not approved', approved: 'Approved by a Kita moderator' }[p.review_status]],
  ]
  return (
    <Card className="divide-y divide-gunmetal">
      {rows.map(([l, ok, v]) => (
        <div key={l} className="flex items-center gap-3 px-5 py-3.5">
          {ok ? <BadgeCheck className="size-4 shrink-0 text-gold" /> : <CircleDashed className="size-4 shrink-0 text-silver" />}
          <span className="flex-1 text-sm">{l}</span>
          <span className={cn('text-right text-xs', ok ? 'text-gold' : 'text-silver')}>{v}</span>
        </div>
      ))}
    </Card>
  )
}

/** The member's application status with the one appropriate next action. */
export function ReviewStatusCard({ profile: p, onChanged }: { profile: MyMatrimonyProfile; onChanged: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(true)
  const step = reviewStep(p)
  if (step === 'live') return null
  const run = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      toast(msg)
      onChanged()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const icon = { setup: CircleDashed, submit: ShieldCheck, awaiting: Clock, changes: MessageSquareWarning, rejected: XCircle, verify: BadgeCheck, activate: ShieldCheck }[step]
  const Icon = icon
  const copy = COPY[step]
  return (
    <div className="flex flex-col gap-4">
      <Card gold={step !== 'rejected'} className={cn('p-6', step === 'rejected' && 'border-red-400/30')}>
        <p className="flex items-center gap-2.5 font-display text-lg font-semibold">
          <Icon className={cn('size-5', step === 'rejected' ? 'text-red-300' : 'text-gold')} strokeWidth={1.6} /> {copy.title}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-silver">{copy.body}</p>
        {(step === 'changes' || step === 'rejected') && p.review_note && (
          <blockquote className="mt-4 rounded-2xl border border-gunmetal bg-graphite px-4 py-3 text-sm text-pearl/90">
            <span className="mb-1 block text-[0.62rem] uppercase tracking-[0.18em] text-gold">Moderator note</span>
            {p.review_note}
          </blockquote>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          {step === 'setup' && (
            <Link to="/matches/setup">
              <Button>Continue setup</Button>
            </Link>
          )}
          {step === 'submit' && (
            <Button loading={busy} onClick={() => run(matrimonyService.submitForReview, 'Submitted for approval')}>
              Submit for approval
            </Button>
          )}
          {step === 'awaiting' && (
            <Button disabled variant="outline" icon={<Clock className="size-4" />}>
              Awaiting review
            </Button>
          )}
          {(step === 'changes' || step === 'rejected') && (
            <>
              <Link to="/matches/profile">
                <Button variant="outline">Make requested changes</Button>
              </Link>
              <Button loading={busy} onClick={() => run(matrimonyService.submitForReview, 'Application resubmitted')}>
                Resubmit application
              </Button>
            </>
          )}
          {step === 'verify' && (
            <Link to="/matches/verification">
              <Button>Verify identity & age</Button>
            </Link>
          )}
        </div>
        {step === 'activate' && (
          <div className="mt-2">
            <Check checked={visible} onChange={setVisible}>
              Also appear in introductions now. You can hide or pause your profile at any time.
            </Check>
            <Button
              className="mt-4"
              loading={busy}
              onClick={() =>
                run(async () => {
                  await matrimonyService.activate()
                  if (visible) await matrimonyService.setVisibility(true)
                }, visible ? 'Your profile is active and visible to eligible members' : 'Your profile is active but hidden')
              }
            >
              Activate approved profile
            </Button>
          </div>
        )}
      </Card>
      <VerificationRecords p={p} />
      <p className="px-1 text-[0.7rem] leading-relaxed text-silver">Review times vary and we cannot promise a specific time. You can pause, hide or delete your matrimonial profile at any time without approval.</p>
    </div>
  )
}
