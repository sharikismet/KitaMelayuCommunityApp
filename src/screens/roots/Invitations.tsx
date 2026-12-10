import { Link } from 'react-router'
import { ChevronRight, Crown, HeartHandshake, Inbox, Link2, UserCheck, Users } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { rootsService } from '@/services/roots'
import { Note, RootsKeyed, roleLabel, useRun } from './shared'

export function InvitationsPage() {
  return (
    <RootsKeyed>
      <Invitations />
    </RootsKeyed>
  )
}

function Group({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver"><span className="text-gold">{icon}</span>{title}</h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  )
}

function Invitations() {
  const q = useAsync(() => rootsService.inbox(), [])
  const run = useRun()
  const d = q.data
  const act = (fn: () => Promise<unknown>, ok: string) => run(fn, ok).then(q.reload)
  const empty = d && !d.invitations.length && !d.transfers.length && !d.claims_to_confirm.length && !d.claims_to_approve.length && !d.subject_requests.length && !d.link_requests && !d.comparisons
  return (
    <>
      <PageHeader title="Family invitations" />
      <Page className="flex flex-col gap-8 py-6 pb-16">
        {q.loading && !d && <Skeleton className="h-40" />}
        {q.error && <ErrorState message={q.error.message} onRetry={q.reload} />}
        <Link to="/roots/privacy" className="self-start text-xs text-gold">Manage shared account branches and privacy</Link>
        {empty && <EmptyState icon={<Inbox className="size-5" strokeWidth={1.5} />} title="Nothing waiting for you" body="Invitations to family trees, requests to confirm a record about you and ownership transfers appear here." />}
        {d && d.invitations.length > 0 && (
          <Group title="Collaboration invitations" icon={<Users className="size-3.5" />}>
            {d.invitations.map((i) => (
              <Card key={i.id} className="p-5">
                <p className="text-sm text-pearl"><span className="font-medium">{i.from}</span> invited you to “{i.tree_name}” as {roleLabel(i.role).toLowerCase()}{i.can_export ? ' (can export)' : ''}.</p>
                {i.message && <p className="mt-2 text-sm italic text-silver">“{i.message}”</p>}
                <div className="mt-4 flex gap-2">
                  <Button size="sm" onClick={() => act(() => rootsService.respondInvitation(i.id, true), 'You joined the tree')}>Accept</Button>
                  <Button size="sm" variant="outline" onClick={() => act(() => rootsService.respondInvitation(i.id, false), 'Invitation declined')}>Decline</Button>
                </div>
              </Card>
            ))}
          </Group>
        )}
        {d && d.transfers.length > 0 && (
          <Group title="Ownership transfers" icon={<Crown className="size-3.5" />}>
            {d.transfers.map((t) => (
              <Card key={t.id} className="p-5">
                <p className="text-sm text-pearl">{t.from} asked you to become the owner of “{t.tree_name}”.</p>
                {t.note && <p className="mt-2 text-sm italic text-silver">“{t.note}”</p>}
                <p className="mt-2 text-xs text-silver">As owner you manage collaborators, privacy, connections and exports. The current owner stays on as an editor.</p>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" onClick={() => act(() => rootsService.respondTransfer(t.id, true), 'You are now the owner')}>Accept ownership</Button>
                  <Button size="sm" variant="outline" onClick={() => act(() => rootsService.respondTransfer(t.id, false), 'Transfer declined')}>Decline</Button>
                </div>
              </Card>
            ))}
          </Group>
        )}
        {d && d.claims_to_confirm.length > 0 && (
          <Group title="Is this you?" icon={<UserCheck className="size-3.5" />}>
            {d.claims_to_confirm.map((c) => (
              <Card key={c.id} className="p-5">
                <p className="text-sm text-pearl">{c.from} recorded <span className="font-medium">{[c.person.given_name, c.person.surname].filter(Boolean).join(' ')}</span>{c.person.birth_year ? ` (born ${c.person.birth_year})` : ''} in “{c.tree_name}” and asked whether it is you.</p>
                <p className="mt-2 text-xs text-silver">Accepting links your account to this record. If you have records in other trees, you can show their connection after confirming the records and enabling sharing in Family Roots privacy.</p>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" onClick={() => act(() => rootsService.respondClaim(c.id, true), 'Record linked to you')}>Yes, this is me</Button>
                  <Button size="sm" variant="outline" onClick={() => act(() => rootsService.respondClaim(c.id, false), 'Declined')}>Not me</Button>
                </div>
              </Card>
            ))}
          </Group>
        )}
        {d && d.claims_to_approve.length > 0 && (
          <Group title="Account-linking requests" icon={<UserCheck className="size-3.5" />}>
            {d.claims_to_approve.map((c) => (
              <Card key={c.id} className="p-5">
                <p className="text-sm text-pearl"><span className="font-medium">{c.member}</span> says they are <Link className="text-gold" to={`/roots/trees/${c.tree_id}/people/${c.person.id}`}>{[c.person.given_name, c.person.surname].filter(Boolean).join(' ')}</Link> in “{c.tree_name}”.</p>
                {c.note && <p className="mt-2 text-sm italic text-silver">“{c.note}”</p>}
                <p className="mt-2 text-xs text-silver">Approve only if you are confident. Matching names never link accounts automatically.</p>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" onClick={() => act(() => rootsService.respondClaim(c.id, true), 'Account linked')}>Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => act(() => rootsService.respondClaim(c.id, false), 'Request declined')}>Decline</Button>
                </div>
              </Card>
            ))}
          </Group>
        )}
        {d && d.subject_requests.length > 0 && (
          <Group title="Requests from people in your trees" icon={<Inbox className="size-3.5" />}>
            {d.subject_requests.map((r) => (
              <Link key={r.id} to={`/roots/trees/${r.tree_id}/people/${r.person_id}`}>
                <Card className="flex items-center gap-3 p-5 hover:border-gold/40">
                  <span className="min-w-0 flex-1 text-sm"><span className="capitalize">{r.kind}</span> request from {r.requester} about {r.person_name}</span>
                  <ChevronRight className="size-4 text-silver" />
                </Card>
              </Link>
            ))}
          </Group>
        )}
        {d && (d.link_requests > 0 || d.comparisons > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {d.link_requests > 0 && <Link to="/roots/connections"><Card className="flex items-center gap-3 p-4 hover:border-gold/40"><Link2 className="size-4 text-gold" /><span className="flex-1 text-sm">{d.link_requests} tree connection request{d.link_requests === 1 ? '' : 's'}</span><ChevronRight className="size-4 text-silver" /></Card></Link>}
            {d.comparisons > 0 && <Link to="/roots/related"><Card className="flex items-center gap-3 p-4 hover:border-gold/40"><HeartHandshake className="size-4 text-gold" /><span className="flex-1 text-sm">{d.comparisons} relationship comparison request{d.comparisons === 1 ? '' : 's'}</span><ChevronRight className="size-4 text-silver" /></Card></Link>}
          </div>
        )}
        <Note>Nothing in Kita Roots is shared, linked or transferred without the people involved accepting it.</Note>
      </Page>
    </>
  )
}
