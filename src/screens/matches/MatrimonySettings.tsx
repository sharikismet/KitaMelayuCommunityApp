import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { GitFork, PauseCircle, PlayCircle, Trash2 } from 'lucide-react'
import { SHAREABLE_SECTIONS } from '@/data/matrimony'
import { matrimonyService, type MyMatrimonyProfile } from '@/services/matrimony'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Card, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { NeedsProfile } from './Gate'
import { ConfirmSheet, OptionPill, PrivacyNote, Suspended } from './shared'

export function MatrimonySettings() {
  return (
    <GuestGate title="Matrimony" body="Sign in to manage your matrimonial privacy.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Matrimony privacy & settings" />
      <Page className="flex flex-col gap-8 py-8 pb-16">
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <SettingsBody profile={profile} reload={reload} />}
      </Page>
    </>
  )
}

function Row({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <div className="flex-1">
        <p className="text-[0.9rem] text-pearl">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-silver">{body}</p>
      </div>
      {children}
    </div>
  )
}

function SettingsBody({ profile, reload }: { profile: MyMatrimonyProfile; reload: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const [sections, setSections] = useState(profile.shared_sections)
  const [del, setDel] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn()
      toast(msg)
      reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const active = profile.status === 'active'

  return (
    <>
      {profile.suspended_at && <Suspended reason={profile.suspension_reason} />}
      <section>
        <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Visibility</h2>
        <Card className="divide-y divide-gunmetal">
          <Row title="Appear in introductions" body={active ? 'Off by default. When on, mutually eligible members can see your profile summary and you can see theirs.' : 'Available once your profile is active.'}>
            <Toggle label="Appear in introductions" checked={profile.is_visible && active} onChange={(v) => (active || !v) && run(() => matrimonyService.setVisibility(v), v ? 'You now appear in introductions' : 'You are hidden from introductions')} />
          </Row>
          <Row title="Photographs" body="Always private. Shared only within an accepted introduction, separately with each person, and revocable at any time.">
            <Link to="/matches/photos" className="text-xs text-gold">
              Manage
            </Link>
          </Row>
          <Row title="Read receipts" body="Shown in matrimonial conversations only when both members enable them. Managed with your other messaging preferences.">
            <Link to="/settings/privacy" className="text-xs text-gold">
              Open
            </Link>
          </Row>
        </Card>
      </section>

      <section>
        <h2 className="mb-1 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Questionnaire sections on my profile</h2>
        <p className="mb-3 px-1 text-xs text-silver">Members always see compatibility explanations. Choose which of your actual answers they can also read. Faith answers are shared only if you select them. Custom text also requires you to select “Show this custom answer” in the questionnaire.</p>
        <div className="flex flex-wrap gap-2">
          {SHAREABLE_SECTIONS.map(([k, l]) => (
            <OptionPill key={k} active={sections.includes(k)} onClick={() => setSections((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))}>
              {l}
            </OptionPill>
          ))}
        </div>
        <Button size="sm" variant="outline" className="mt-4" onClick={() => run(() => matrimonyService.saveProfile({ shared_sections: sections }), 'Sharing preferences saved')}>
          Save sections
        </Button>
      </section>

      <section>
        <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Shared ancestor check</h2>
        <Card className="divide-y divide-gunmetal">
          <Row title="Allow shared-ancestor checks" body="With this on, you can consent to a Kita Roots check for a specific introduction. Both members must consent each time and have their own records linked in Kita Roots. Only confirmed biological ancestry is compared; results show a category and generation distance — never names or family trees. Turning this off withdraws every consent.">
            <Toggle label="Shared ancestor check" checked={profile.allow_ancestor_check} onChange={(v) => run(() => matrimonyService.setAncestorCheck(v), 'Preference saved')} />
          </Row>
        </Card>
        <p className="mt-2 flex items-center gap-1.5 px-1 text-[0.7rem] text-silver">
          <GitFork className="size-3 text-gold" /> Missing genealogy records never mean that two people are unrelated.
        </p>
      </section>

      <section>
        <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Take a break or leave</h2>
        <Card className="flex flex-col gap-4 p-5">
          {profile.status === 'paused' ? (
            <div className="flex flex-wrap items-center gap-4">
              <p className="flex-1 text-sm text-silver">Your profile is paused and hidden.</p>
              <Button size="sm" icon={<PlayCircle className="size-4" />} onClick={() => run(matrimonyService.resume, 'Your profile is active again')}>
                Reactivate
              </Button>
            </div>
          ) : active ? (
            <div className="flex flex-wrap items-center gap-4">
              <p className="flex-1 text-sm text-silver">Pause to hide your profile and stop new interests. Existing introductions continue.</p>
              <Button size="sm" variant="outline" icon={<PauseCircle className="size-4" />} onClick={() => run(matrimonyService.pause, 'Profile paused')}>
                Pause
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-4 border-t border-gunmetal pt-4">
            <p className="flex-1 text-sm text-silver">Permanently delete your matrimonial profile, answers, photographs, interests and introductions. Your community account is kept.</p>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setDel(true)}>
              Delete
            </Button>
          </div>
        </Card>
      </section>
      <PrivacyNote>Your community profile, organisation memberships and event registrations are separate and are never affected by these settings.</PrivacyNote>

      <ConfirmSheet
        open={del}
        onClose={() => setDel(false)}
        title="Delete matrimonial profile"
        tone="danger"
        confirm="Delete permanently"
        body="This removes your matrimonial profile, questionnaire answers, preferences, photographs, saved profiles, interests, introductions and private matrimonial conversations. Stored photographs and verification documents are queued for secure removal. Removal may not be immediate. People you were introduced to will be told an introduction has ended. This cannot be undone."
        onConfirm={async () => {
          if (confirmText.trim().toUpperCase() !== 'DELETE') throw new Error('Type DELETE to confirm.')
          await matrimonyService.deleteProfile(profile.public_id)
          toast('Your matrimonial profile has been deleted')
          nav('/matches', { replace: true })
        }}
      >
        <Field label="Type DELETE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" />
      </ConfirmSheet>
    </>
  )
}
