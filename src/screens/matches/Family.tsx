import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { Check, Users, X } from 'lucide-react'
import { matrimonyService, type FamilyRep } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Check as CheckBox } from '@/components/ui/FormBits'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { Facts, PrivacyNote, TrustBadges } from './shared'

type Perms = { profile: boolean; introductions: boolean; interests: boolean }
const PERMS: [keyof Perms, string, string][] = [
  ['profile', 'My matrimonial profile', 'The same summary eligible members see (no date of birth or contact details).'],
  ['introductions', 'My accepted introductions', 'First names of people I am currently introduced to, and since when.'],
  ['interests', 'Interest activity', 'How many interests are awaiting a response.'],
]

export function FamilyPage() {
  return (
    <GuestGate title="Family involvement" body="Sign in to manage family involvement.">
      <Inner />
    </GuestGate>
  )
}

const useInvitations = () => useAsync(() => matrimonyService.repInvitations(), [])

function Inner() {
  const { profile } = useMyMatrimony()
  const invites = useInvitations()
  return (
    <>
      <PageHeader title="Family involvement" />
      <Page className="flex flex-col gap-10 py-8 pb-16">
        <PrivacyNote icon={<Users className="size-4" strokeWidth={1.6} />}>
          Family involvement is optional. A representative must have their own Kita Melayu account and accept your invitation. They see only what you choose — never your messages, photographs or questionnaire answers — and they can never accept introductions, activate your profile or share photographs for you.
        </PrivacyNote>
        <Invitations q={invites} />
        {profile ? <MyReps /> : <p className="text-sm text-silver">Create a matrimonial profile to invite a family representative.</p>}
      </Page>
    </>
  )
}

function Invitations({ q }: { q: ReturnType<typeof useInvitations> }) {
  const toast = useToast()
  if (q.loading) return <Skeleton className="h-24 rounded-card" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  if (!q.data?.length) return null
  const respond = async (id: string, accept: boolean) => {
    try {
      await matrimonyService.respondRep(id, accept)
      toast(accept ? 'Invitation accepted' : 'Invitation declined')
      q.reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <section>
      <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Members you support</h2>
      <div className="flex flex-col gap-3">
        {q.data.map((i) => (
          <Card key={i.id} gold={i.status === 'pending'} className="p-5">
            <p className="text-sm">
              <span className="font-medium text-pearl">{i.member_first_name}</span> {i.status === 'pending' ? 'has invited you to be their family representative.' : 'has made you their family representative.'}
            </p>
            <p className="mt-1 text-xs text-silver">
              Sharing with you: {[i.share_profile && 'profile', i.share_introductions && 'introductions', i.share_interests && 'interest activity'].filter(Boolean).join(', ') || 'nothing yet'} · {relative(i.created_at)}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {i.status === 'pending' ? (
                <>
                  <Button size="sm" icon={<Check className="size-3.5" />} onClick={() => respond(i.id, true)}>
                    Accept
                  </Button>
                  <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<X className="size-3.5" />} onClick={() => respond(i.id, false)}>
                    Decline
                  </Button>
                </>
              ) : (
                <>
                  <Link to={`/matches/family/${i.id}`}>
                    <Button size="sm">View shared information</Button>
                  </Link>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="border border-gunmetal"
                    onClick={async () => {
                      try {
                        await matrimonyService.revokeRep(i.id)
                        toast('You have stepped down')
                        q.reload()
                      } catch (e) {
                        toast((e as Error).message)
                      }
                    }}
                  >
                    Step down
                  </Button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>
    </section>
  )
}

function MyReps() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.myReps(), [])
  const [email, setEmail] = useState('')
  const [perms, setPerms] = useState<Perms>({ profile: true, introductions: false, interests: false })
  const [busy, setBusy] = useState(false)
  const invite = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await matrimonyService.inviteRep(email, perms)
      toast('Invitation recorded. If they have a Kita account with that email, they will be notified.')
      setEmail('')
      reload()
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const live = (data ?? []).filter((r) => r.status !== 'declined')
  return (
    <section className="flex flex-col gap-5">
      <h2 className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">My family representatives</h2>
      {loading && <Skeleton className="h-24 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data?.map((r) => <RepCard key={r.id} r={r} onChanged={reload} />)}
      {data && !data.length && <EmptyState icon={<Users className="size-5" strokeWidth={1.5} />} title="No representatives" body="You can invite up to two adult family members or guardians." />}
      {live.length < 2 && (
        <Card className="p-5">
          <form onSubmit={invite} className="flex flex-col gap-4">
            <p className="font-display font-semibold">Invite a representative</p>
            <Field label="Their Kita Melayu account email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} hint="They must sign in with this email (confirmed) and accept." />
            <div>
              <p className="text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">What they may see</p>
              {PERMS.map(([k, l, d]) => (
                <CheckBox key={k} checked={perms[k]} onChange={(v) => setPerms((p) => ({ ...p, [k]: v }))}>
                  <span className="text-pearl">{l}</span> — {d}
                </CheckBox>
              ))}
            </div>
            <Button type="submit" loading={busy} disabled={!email.includes('@')}>
              Send invitation
            </Button>
          </form>
        </Card>
      )}
    </section>
  )
}

function RepCard({ r, onChanged }: { r: FamilyRep; onChanged: () => void }) {
  const toast = useToast()
  const [perms, setPerms] = useState<Perms>({ profile: r.share_profile, introductions: r.share_introductions, interests: r.share_interests })
  const dirty = perms.profile !== r.share_profile || perms.introductions !== r.share_introductions || perms.interests !== r.share_interests
  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn()
      toast(msg)
      onChanged()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{r.name ?? r.email}</p>
          <p className="text-xs text-silver">
            {r.status === 'accepted' ? `Accepted ${relative(r.responded_at ?? r.created_at)}` : r.status === 'pending' ? `Invitation pending · sent ${relative(r.created_at)}` : 'Declined'}
          </p>
        </div>
        <span className="rounded-pill border border-gunmetal px-2.5 py-1 text-[0.58rem] uppercase tracking-[0.14em] text-silver">{r.status}</span>
      </div>
      {r.status !== 'declined' && (
        <>
          <div className="mt-3">
            {PERMS.map(([k, l]) => (
              <CheckBox key={k} checked={perms[k]} onChange={(v) => setPerms((p) => ({ ...p, [k]: v }))}>
                {l}
              </CheckBox>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {dirty && (
              <Button size="sm" onClick={() => run(() => matrimonyService.updateRep(r.id, perms), 'Sharing updated')}>
                Save sharing
              </Button>
            )}
            <Button size="sm" variant="ghost" className="border border-gunmetal" onClick={() => run(() => matrimonyService.revokeRep(r.id), 'Representative access revoked')}>
              {r.status === 'pending' ? 'Cancel invitation' : 'Revoke access'}
            </Button>
          </div>
        </>
      )}
    </Card>
  )
}

export function FamilyViewPage() {
  return (
    <GuestGate title="Family involvement" body="Sign in to view shared information.">
      <ViewInner />
    </GuestGate>
  )
}
function ViewInner() {
  const { id = '' } = useParams()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.familyView(id), [id])
  return (
    <>
      <PageHeader title={data ? `Supporting ${data.member_first_name}` : 'Family involvement'} />
      <Page className="flex flex-col gap-6 py-8 pb-16">
        {loading && <Skeleton className="h-64 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && (
          <>
            <PrivacyNote>You can see only what {data.member_first_name} has chosen to share. You cannot act on their behalf. Please respect their privacy and decisions.</PrivacyNote>
            {data.profile ? (
              <Card className="p-5">
                <p className="font-display text-lg font-semibold">
                  {data.profile.first_name}, {data.profile.age}
                </p>
                <TrustBadges p={data.profile} className="mt-2" />
                <div className="mt-4">
                  <Facts p={data.profile} />
                </div>
                {data.profile.about && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-pearl/85">{data.profile.about}</p>}
              </Card>
            ) : (
              <p className="text-sm text-silver">The profile is not shared with you.</p>
            )}
            {data.introductions && (
              <Card className="divide-y divide-gunmetal">
                <p className="px-5 py-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-gold">Current introductions</p>
                {data.introductions.length === 0 && <p className="px-5 py-4 text-sm text-silver">None at the moment.</p>}
                {data.introductions.map((x, i) => (
                  <p key={i} className="px-5 py-3 text-sm">
                    {x.first_name} <span className="text-xs text-silver">· since {relative(x.since)}</span>
                  </p>
                ))}
              </Card>
            )}
            {data.interests && (
              <Card className="grid grid-cols-2 divide-x divide-gunmetal">
                <div className="p-5 text-center">
                  <p className="font-display text-2xl font-semibold">{data.interests.received_pending}</p>
                  <p className="text-xs text-silver">Received, awaiting response</p>
                </div>
                <div className="p-5 text-center">
                  <p className="font-display text-2xl font-semibold">{data.interests.sent_pending}</p>
                  <p className="text-xs text-silver">Sent, awaiting response</p>
                </div>
              </Card>
            )}
          </>
        )}
      </Page>
    </>
  )
}
