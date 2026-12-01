import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ReactFlow, Background, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { AlertTriangle, BadgeCheck, Link2, MessageSquare, Network as NetworkIcon } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Check, ReasonSheet } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { rootsService, type Connection, type LinkRequest, type Network } from '@/services/roots'
import { CompareRecords } from './records'
import { Note, ReportButton, RootsKeyed, useRun } from './shared'

export function ConnectionsPage() {
  return (
    <RootsKeyed>
      <Connections />
    </RootsKeyed>
  )
}

function Connections() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'requests'
  return (
    <>
      <PageHeader title="Family connections" />
      <Page className="py-5 pb-16">
        <div className="mb-5 flex gap-2 overflow-x-auto">
          {[['requests', 'Pending requests'], ['confirmed', 'Confirmed'], ['network', 'My network']].map(([k, l]) => (
            <Chip key={k} active={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}>{l}</Chip>
          ))}
        </div>
        {tab === 'requests' && <Requests />}
        {tab === 'confirmed' && <Confirmed />}
        {tab === 'network' && <NetworkView />}
      </Page>
    </>
  )
}

function Requests() {
  const q = useAsync(() => rootsService.linkRequests(), [])
  if (q.loading && !q.data) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  if (!q.data?.length) return <EmptyState icon={<Link2 className="size-5" strokeWidth={1.5} />} title="No pending connection requests" body="When you or another family believe two records describe the same ancestor, the request appears here for both owners to review." />
  return <div className="flex flex-col gap-4">{q.data.map((r) => <RequestCard key={r.id} r={r} reload={q.reload} />)}</div>
}

function RequestCard({ r, reload }: { r: LinkRequest; reload: () => void }) {
  const run = useRun()
  const [note, setNote] = useState('')
  const [allow, setAllow] = useState(true)
  const act = (fn: () => Promise<unknown>, ok: string) => run(fn, ok).then(reload)
  return (
    <Card className="flex flex-col gap-4 p-5">
      <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">
        {r.direction === 'incoming' ? `Request from ${r.theirs.requested_by ?? 'another family'} · “${r.theirs.family ?? ''}”` : 'Your request'} · {r.status === 'info_requested' ? 'more information requested' : r.status}
      </p>
      <CompareRecords mine={r.mine} theirs={r.theirs} mineLabel={`Your record · ${r.mine.tree_name ?? ''}`} theirsLabel={r.direction === 'incoming' ? 'Their record' : 'Their discoverable record'} />
      {r.thread.length > 0 && (
        <ul className="flex flex-col gap-2">
          {r.thread.map((m, i) => (
            <li key={i} className="flex gap-2 text-sm">
              <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-gold" />
              <span><span className="text-silver">{(m.side === 'source') === (r.direction === 'outgoing') ? 'You' : 'Other family'}:</span> {m.body}</span>
            </li>
          ))}
        </ul>
      )}
      {r.needs_my_decision && r.status === 'pending' && (
        <>
          <Check checked={allow} onChange={setAllow}>Allow this connection in consented relationship comparisons</Check>
          <TextArea label="Note (optional; required to ask for more information)" value={note} onChange={setNote} rows={2} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<BadgeCheck className="size-3.5" />} onClick={() => act(() => rootsService.respondLink(r.id, 'approve', note, allow), 'Approved')}>Confirm same person</Button>
            <Button size="sm" variant="outline" onClick={() => act(() => rootsService.respondLink(r.id, 'request_info', note, allow), 'Question sent')}>Ask for more information</Button>
            <Button size="sm" variant="ghost" onClick={() => act(() => rootsService.respondLink(r.id, 'decline', note, allow), 'Declined')}>Decline</Button>
          </div>
        </>
      )}
      {r.direction === 'outgoing' && r.status === 'info_requested' && (
        <>
          <TextArea label="Your reply" value={note} onChange={setNote} rows={2} />
          <Button size="sm" className="self-start" onClick={() => act(() => rootsService.replyLink(r.id, note), 'Reply sent')}>Send reply</Button>
        </>
      )}
      {r.direction === 'outgoing' && r.status !== 'declined' && <button className="self-start text-xs text-silver hover:text-pearl" onClick={() => act(() => rootsService.cancelLink(r.id), 'Request cancelled')}>Cancel request</button>}
      <Note>Both owners must approve separately. Approval links only these two records: no tree is merged, transferred or opened to the other family.</Note>
    </Card>
  )
}

function Confirmed() {
  const q = useAsync(() => rootsService.connections(), [])
  const run = useRun()
  const [dispute, setDispute] = useState<Connection | null>(null)
  const [revoke, setRevoke] = useState<Connection | null>(null)
  if (q.loading && !q.data) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  if (!q.data?.length) return <EmptyState icon={<BadgeCheck className="size-5" strokeWidth={1.5} />} title="No confirmed connections yet" body="Confirmed connections link your ancestors to the same individuals recorded by other families." />
  return (
    <div className="flex flex-col gap-4">
      {q.data.map((c) => (
        <Card key={c.id} gold={c.status === 'confirmed'} className="flex flex-col gap-4 p-5">
          <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">
            {c.status === 'confirmed' ? <BadgeCheck className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
            {c.status === 'confirmed' ? 'Confirmed linked family record' : 'Disputed — excluded from calculations'} · with “{c.theirs.family}” ({c.theirs.owner_name})
          </p>
          <CompareRecords mine={c.mine} theirs={c.theirs} mineLabel={`Your record · ${c.mine.tree_name ?? ''}`} />
          {c.dispute_note && <p className="text-xs text-red-300 light:text-red-700">{c.dispute_note}</p>}
          {c.can_manage ? (
            <div className="flex flex-col gap-3">
              <label className="flex items-center justify-between gap-4 text-sm">
                <span>Use in consented relationship comparisons <span className="block text-[0.7rem] text-silver">{c.allow_comparison ? 'Both families allow it' : c.my_side_allows ? 'Waiting for the other family to allow it' : 'Off on your side'}</span></span>
                <Toggle label="Use in comparisons" checked={c.my_side_allows} onChange={(v) => run(() => rootsService.setLinkComparison(c.id, v), 'Saved').then(q.reload)} />
              </label>
              <div className="flex flex-wrap gap-2">
                {c.status === 'confirmed' ? <Button size="sm" variant="outline" onClick={() => setDispute(c)}>Dispute</Button> : c.disputed_by === 'owner' && <Button size="sm" variant="outline" onClick={() => run(() => rootsService.restoreLink(c.id), 'Connection restored').then(q.reload)}>Restore</Button>}
                <Button size="sm" variant="danger" onClick={() => setRevoke(c)}>Revoke connection</Button>
                <ReportButton type="link" target={c.id} />
              </div>
            </div>
          ) : (
            <p className="text-xs text-silver">Only the tree owner can manage this connection.</p>
          )}
        </Card>
      ))}
      <ReasonSheet open={!!dispute} onClose={() => setDispute(null)} title="Dispute this connection" description="It stays visible to both families but is excluded from every relationship calculation until resolved." label="Why is it disputed?" confirm="Dispute connection" onConfirm={async (n) => { await rootsService.disputeLink(dispute!.id, n); q.reload() }} />
      <ReasonSheet open={!!revoke} onClose={() => setRevoke(null)} tone="danger" required={false} title="Revoke this connection" description="Further comparisons through this connection stop immediately. Both trees keep all their own records. To correct a mistaken connection, revoke it and request the right one." label="Note" confirm="Revoke" onConfirm={async (n) => { await rootsService.revokeLink(revoke!.id, n); q.reload() }} />
    </div>
  )
}

/** Only the member's own trees and the trees directly connected to them — never the wider network. */
function NetworkView() {
  const q = useAsync(() => rootsService.network(), [])
  const graph = useMemo(() => (q.data ? toFlow(q.data) : null), [q.data])
  if (q.loading && !q.data) return <Skeleton className="h-64" />
  if (q.error || !q.data || !graph) return <ErrorState message={q.error?.message} onRetry={q.reload} />
  return (
    <div className="flex flex-col gap-4">
      <Card className="h-[24rem] overflow-hidden" data-testid="network-view">
        <ReactFlow nodes={graph.nodes} edges={graph.edges} fitView nodesDraggable={false} nodesConnectable={false} proOptions={{ hideAttribution: true }} className="km-flow">
          <Background gap={28} size={1} color="var(--km-gunmetal)" />
        </ReactFlow>
      </Card>
      <ul className="flex flex-col gap-1 text-xs text-silver">
        <li className="flex items-center gap-2"><NetworkIcon className="size-3.5 text-gold" /> Gold outline: your trees · plain outline: a connected family’s tree (no access granted)</li>
        <li>Solid line: confirmed connections · dashed line: disputed connections</li>
      </ul>
      <Note>Trees connected to those families are not shown. Connections never give access to another family’s tree.</Note>
    </div>
  )
}

function toFlow(n: Network): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [
    ...n.trees.map((t, i) => ({ id: t.id, position: { x: 0, y: i * 110 }, data: { label: `${t.name}\n${t.people} people · ${t.role}` }, className: 'km-net-mine', draggable: false })),
    ...n.linked.map((t, i) => ({ id: t.id, position: { x: 380, y: i * 110 }, data: { label: `${t.name}\n${t.owner_name}` }, className: 'km-net-other', draggable: false })),
  ]
  const edges: Edge[] = n.edges.map((e) => ({
    id: `${e.a}-${e.b}`,
    source: e.a,
    target: e.b,
    label: `${e.confirmed} confirmed${e.disputed ? ` · ${e.disputed} disputed` : ''}`,
    style: { stroke: 'var(--km-gold)', strokeDasharray: e.confirmed ? undefined : '5 5' },
    labelStyle: { fill: 'var(--km-silver)', fontSize: 10 },
    labelBgStyle: { fill: 'var(--km-obsidian)' },
  }))
  return { nodes, edges }
}
