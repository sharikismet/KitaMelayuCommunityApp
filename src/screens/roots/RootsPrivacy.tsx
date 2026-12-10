import { Link } from 'react-router'
import { ChevronRight, HeartHandshake, Lock, Network, Search, UserCheck } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { rootsService } from '@/services/roots'
import { GENEALOGY_DISCLAIMER, Note, RootsKeyed, useRun } from './shared'

export function RootsPrivacyPage() {
  return (
    <RootsKeyed>
      <Privacy />
    </RootsKeyed>
  )
}

function Privacy() {
  const d = useAsync(() => rootsService.dashboard(), [])
  const claims = useAsync(() => rootsService.myClaims(), [])
  const branchConsent=useAsync(()=>rootsService.branchConsent(),[])
  const reqs = useAsync(() => rootsService.mySubjectRequests(), [])
  const run = useRun()
  const owned = d.data?.trees.filter((t) => t.role === 'owner') ?? []
  return (
    <>
      <PageHeader title="Kita Roots privacy" />
      <Page className="flex flex-col gap-7 py-6 pb-16">
        {d.loading && !d.data && <Skeleton className="h-40" />}
        {d.error && <ErrorState message={d.error.message} onRetry={d.reload} />}
        {d.data && (
          <>
            <section>
              <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Discovery</h2>
              <Card className="flex items-start gap-4 p-5">
                <Search className="mt-1 size-5 shrink-0 text-gold" />
                <div className="flex-1">
                  <p className="text-sm font-medium">Let other families discover my ancestors</p>
                  <p className="mt-1 text-xs leading-relaxed text-silver">Shared branch names and individually discoverable ancestors appear in searches. Living adults only appear if they have confirmed their account and chosen to share their own records. Turning discovery off hides your shared branches.</p>
                </div>
                <Toggle label="Community discovery" checked={d.data.discovery_on} onChange={(v) => run(() => rootsService.setDiscovery(v), v ? 'Discovery on' : 'Discovery off').then(d.reload)} />
              </Card>
            </section>
            {owned.length > 0 && (
              <section>
                <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Connected comparisons</h2>
                <Card className="divide-y divide-gunmetal">
                  {owned.map((t) => (
                    <div key={t.id} className="flex items-center gap-4 px-5 py-3.5">
                      <Network className="size-4 shrink-0 text-gold" />
                      <span className="min-w-0 flex-1"><span className="block text-sm">{t.name}</span><span className="block text-[0.7rem] text-silver">May be traversed anonymously in other families’ consented comparisons</span></span>
                      <Toggle label={`Network participation for ${t.name}`} checked={t.network_participation} onChange={(v) => run(() => rootsService.updateTree(t.id, { network_participation: v }), 'Saved').then(d.reload)} />
                    </div>
                  ))}
                </Card>
              </section>
            )}
          </>
        )}
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Share my confirmed family connections</h2>
          <Card className="flex items-start gap-3 p-5"><div className="min-w-0 flex-1"><p className="text-sm font-medium">Show my linked records in shared family branches</p><p className="mt-1 text-xs text-silver">If enabled, members may see my recorded names (including maiden surname), my confirmed relationships to other shared people, and connections between branches where I have confirmed my account. Both tree owners must enable branch sharing and community discovery. My private dates, photos and documents stay hidden. I can withdraw this at any time.</p></div>{branchConsent.loading?<Skeleton className="h-6 w-12"/>:branchConsent.error?<ErrorState message={branchConsent.error.message} onRetry={branchConsent.reload}/>:<Toggle label="Share my confirmed family connections" checked={!!branchConsent.data} onChange={v=>run(()=>rootsService.setBranchConsent(v),'Sharing setting saved').then(branchConsent.reload)}/>}</Card>
        </section>
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Records linked to my account</h2>
          <Card className="divide-y divide-gunmetal">
            {claims.data?.length === 0 && <p className="px-5 py-4 text-sm text-silver">No family records are linked to your account.</p>}
            {claims.data?.map((c) => (
              <div key={c.id} className="flex items-center gap-3 px-5 py-3.5">
                <UserCheck className="size-4 shrink-0 text-gold" />
                <span className="min-w-0 flex-1">
                  {c.tree.role ? <Link className="block text-sm hover:text-gold" to={`/roots/trees/${c.tree.id}/people/${c.person.id}`}>{[c.person.given_name, c.person.surname].filter(Boolean).join(' ')}</Link> : <span className="block text-sm">{[c.person.given_name, c.person.surname].filter(Boolean).join(' ')}</span>}
                  <span className="block text-[0.7rem] text-silver">“{c.tree.name}” · owner {c.tree.owner_name} · {c.status === 'confirmed' ? 'linked' : 'pending'}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => run(() => rootsService.revokeClaim(c.id), 'Link removed').then(claims.reload)}>{c.status === 'confirmed' ? 'Remove link' : 'Cancel'}</Button>
              </div>
            ))}
          </Card>
          <p className="mt-2 px-1 text-[0.7rem] text-silver">An account link is not proof of ancestry. Removing it never deletes the record from the family’s tree.</p>
        </section>
        {!!reqs.data?.length && (
          <section>
            <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">My requests about records</h2>
            <Card className="divide-y divide-gunmetal">
              {reqs.data.map((r) => (
                <div key={r.id} className="px-5 py-3.5">
                  <p className="text-sm capitalize">{r.kind} · {r.person_name} <span className="normal-case text-silver">({r.status})</span></p>
                  {r.response && <p className="text-xs text-silver">Response: {r.response}</p>}
                </div>
              ))}
            </Card>
          </section>
        )}
        <section className="grid gap-3 sm:grid-cols-2">
          <Link to="/roots/related"><Card className="flex items-center gap-3 p-4 hover:border-gold/40"><HeartHandshake className="size-4 text-gold" /><span className="flex-1 text-sm">Relationship comparison consents</span><ChevronRight className="size-4 text-silver" /></Card></Link>
          <Link to="/matches/settings"><Card className="flex items-center gap-3 p-4 hover:border-gold/40"><Lock className="size-4 text-gold" /><span className="flex-1 text-sm">Kita Matrimony shared-ancestor check</span><ChevronRight className="size-4 text-silver" /></Card></Link>
        </section>
        <Card className="flex flex-col gap-2 p-5">
          <p className="text-sm font-medium">How Kita Roots protects your family</p>
          <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-silver">
            <li>· Trees and records are private by default. Collaborators must accept invitations; organisation roles grant nothing.</li>
            <li>· Living people (and people whose status is unknown) show only basic details unless they consented; children are hidden from viewers unless a guardian authorised it.</li>
            <li>· Anyone linked to a record can restrict it immediately, or ask for correction or removal. Anyone can report a record to moderators.</li>
            <li>· Connections between families need both owners’ approval. Confirmed account branches also need the member’s sharing permission; private trees are never automatically opened to other families.</li>
          </ul>
        </Card>
        <Note>{GENEALOGY_DISCLAIMER}</Note>
      </Page>
    </>
  )
}
