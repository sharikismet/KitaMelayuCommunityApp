import { useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CheckCircle2, KeyRound, LogOut, MailCheck, MonitorSmartphone, Trash2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { authService } from '@/services/auth'
import { useSignOut } from '@/hooks/useSignOut'
import { platformRoleLabel } from '@/lib/roles'
import { AccountMenuList } from '@/components/account/AccountMenu'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { OnboardingSteps } from '@/screens/associations/shared'

/** Account & settings hub — the mobile/tablet counterpart of the desktop account menu. */
export function AccountHub() {
  return (
    <>
      <PageHeader title="Account & settings" />
      <Page className="py-6 pb-14">
        <AccountMenuList variant="page" />
      </Page>
    </>
  )
}

export function AccountSecurity() {
  return (
    <GuestGate title="Account & security" body="Sign in to manage your account.">
      <Security />
    </GuestGate>
  )
}

function Security() {
  const { session } = useApp()
  const toast = useToast()
  const { signOut, busy } = useSignOut()
  const user = session!.user!
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [others, setOthers] = useState<'idle' | 'busy' | 'done'>('idle')

  const reset = async () => {
    setSending(true)
    try {
      await authService.requestPasswordReset(user.email)
      setSent(true)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setSending(false)
    }
  }
  const signOutOthers = async () => {
    setOthers('busy')
    try {
      await authService.signOut('others')
      setOthers('done')
      toast('Signed out of all other devices')
    } catch (e) {
      setOthers('idle')
      toast((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader title="Account & security" />
      <Page className="flex flex-col gap-8 py-6 pb-14">
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Account</h2>
          <Card className="divide-y divide-gunmetal">
            <div className="flex items-center gap-4 px-5 py-4">
              <MailCheck className="size-[1.1rem] text-gold" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.9rem]">{user.email}</p>
                <p className="text-xs text-silver">{user.emailVerified ? 'Email verified' : 'Email not verified'}</p>
              </div>
            </div>
            <div className="flex items-center gap-4 px-5 py-4">
              <CheckCircle2 className="size-[1.1rem] text-gold" />
              <div>
                <p className="text-[0.9rem]">Platform role</p>
                <p className="text-xs text-silver">{platformRoleLabel(user.roles)}</p>
              </div>
            </div>
          </Card>
        </section>

        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Password</h2>
          <Card className="p-5">
            <div className="flex items-start gap-4">
              <KeyRound className="mt-0.5 size-[1.1rem] shrink-0 text-gold" />
              <div className="flex-1">
                <p className="text-[0.9rem]">Change your password</p>
                <p className="mt-1 text-xs leading-relaxed text-silver">
                  {sent ? `A secure link has been sent to ${user.email}. Open it on this device to choose a new password.` : 'We will email you a secure link to set a new password.'}
                </p>
              </div>
            </div>
            <Button size="sm" variant="outline" className="mt-4" loading={sending} disabled={sent} onClick={reset}>
              {sent ? 'Link sent' : 'Send password reset link'}
            </Button>
          </Card>
        </section>

        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Sessions</h2>
          <Card className="divide-y divide-gunmetal">
            <button onClick={signOutOthers} disabled={others !== 'idle'} className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-pearl/[0.02] disabled:opacity-60">
              <MonitorSmartphone className="size-[1.1rem] text-gold" />
              <div className="flex-1">
                <p className="text-[0.9rem]">{others === 'busy' ? 'Signing out other devices…' : others === 'done' ? 'Other devices signed out' : 'Sign out of all other devices'}</p>
                <p className="text-xs text-silver">Keeps you signed in here.</p>
              </div>
            </button>
            <button onClick={signOut} disabled={busy} className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-pearl/[0.02] disabled:opacity-60">
              <LogOut className="size-[1.1rem] text-gold" />
              <p className="flex-1 text-[0.9rem]">{busy ? 'Signing out…' : 'Sign out of this device'}</p>
            </button>
          </Card>
        </section>

        <section aria-label="Danger zone">
          <h2 className="mb-3 flex items-center gap-2 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-red-300 light:text-red-700">
            <AlertTriangle className="size-3.5" /> Danger zone
          </h2>
          <Card className="border-red-400/30 p-5">
            <p className="text-sm text-silver">Review account deletion readiness and permanently remove your account when it is safe to do so.</p>
            <Link to="/settings/account" className="mt-4 inline-block">
              <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />}>
                Delete account
              </Button>
            </Link>
          </Card>
        </section>
      </Page>
    </>
  )
}

const FAQ: { q: string; a: string; to?: [string, string] }[] = [
  { q: 'How do I post a Janazah announcement?', a: 'Open Janazah and choose “Submit announcement”. A moderator or verified community representative checks every submission before it is published. You can follow its status under “My submissions”.', to: ['/janazah', 'Open Janazah'] },
  { q: 'How do I get Janazah alerts for my district?', a: 'Choose the districts you want under Janazah district alerts. Alerts arrive in your in-app notification inbox; phone push notifications are not yet available.', to: ['/janazah/alerts', 'District alerts'] },
  { q: 'How do I register for an event?', a: 'Open an event and tap “Register”. If it is full you can join the waiting list and will be notified if a place opens. Your QR ticket is under “My events & tickets”.', to: ['/events/mine', 'My events & tickets'] },
  { q: 'Does Kita Melayu approve each event?', a: 'No. An organisation is verified once by a Kita administrator. After that its owner, president and event organisers draft and publish events directly. Administrators step in only for safety issues.', to: ['/events/drafts', 'Event drafts'] },
  { q: 'Who manages an organisation?', a: 'Each organisation has one owner, who handles membership, officer roles, the profile and announcements and can transfer ownership. The president and event organisers manage events, registrations, check-in and galleries. Secretary, treasurer and committee are official positions.', to: ['/associations', 'Organisations'] },
  { q: 'Who can see my profile?', a: 'Guests never see member profiles. Signed-in members can see your community profile unless you hide it in Privacy & visibility. Your matrimonial and family records are kept separate.', to: ['/settings/privacy', 'Privacy & visibility'] },
  { q: 'I forgot my password.', a: 'Use “Forgot password?” on the sign-in screen, or “Send password reset link” in Account & security while signed in.', to: ['/settings/security', 'Account & security'] },
]

export function Help() {
  return (
    <>
      <PageHeader title="Help & support" />
      <Page className="flex flex-col gap-8 py-6 pb-14">
        <section>
          <h2 className="mb-1 text-[1.05rem] font-semibold">Hosting community events</h2>
          <p className="mb-4 text-sm text-silver">Verified organisations publish their own events — Kita Melayu verifies each organisation once and does not approve individual events.</p>
          <OnboardingSteps />
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/associations/new">
              <Button size="sm">Register your organisation</Button>
            </Link>
            <Link to="/associations">
              <Button size="sm" variant="outline">
                Join an existing organisation
              </Button>
            </Link>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-silver">Already a member of an organisation? Ask its owner to appoint you President or Event organiser from the owner dashboard.</p>
        </section>
        <section>
          <h2 className="mb-3 text-[1.05rem] font-semibold">Common questions</h2>
          <div className="flex flex-col gap-3">
            {FAQ.map((f) => (
              <details key={f.q} className="group rounded-card border border-gunmetal bg-carbon px-5 py-4 open:border-gold/30">
                <summary className="cursor-pointer list-none text-[0.92rem] font-medium marker:hidden">{f.q}</summary>
                <p className="mt-3 text-sm leading-relaxed text-silver">{f.a}</p>
                {f.to && (
                  <Link to={f.to[0]} className="mt-3 inline-block text-sm text-gold">
                    {f.to[1]} →
                  </Link>
                )}
              </details>
            ))}
          </div>
        </section>
        <p className="text-xs leading-relaxed text-silver">For questions about a specific event or organisation, use the contact details on its page. Sahabat provides deterministic search across approved community information; live chat and generative AI answers are not provided.</p>
      </Page>
    </>
  )
}
