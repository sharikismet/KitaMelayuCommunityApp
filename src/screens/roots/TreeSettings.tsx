import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AlertTriangle, Archive, Crown, Download, ImagePlus, LogOut, Network, RefreshCw, Trash2, UserPlus } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Segmented, Select } from '@/components/ui/FormBits'
import { Card, Chip, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useApp } from '@/app/AppContext'
import { useAsync } from '@/hooks/useAsync'
import { fullName } from '@/lib/genealogy'
import { rootsService, type TreeData } from '@/services/roots'
import { HistoryList } from './editors'
import { Note, ReportButton, RootsKeyed, roleLabel, useRun } from './shared'

const TABS = [['details', 'Details'], ['collaborators', 'Collaborators'], ['privacy', 'Privacy'], ['activity', 'Activity'], ['manage', 'Archive & delete']] as const

export function TreeSettingsPage() {
  return (
    <RootsKeyed>
      <Settings />
    </RootsKeyed>
  )
}

function Settings() {
  const { treeId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'details'
  const q = useAsync(() => rootsService.tree(treeId), [treeId])
  if (q.loading && !q.data) return (<><PageHeader title="Tree settings" /><Page className="py-6"><Skeleton className="h-64" /></Page></>)
  if (q.error || !q.data) return (<><PageHeader title="Tree settings" /><ErrorState message={q.error?.message} onRetry={q.reload} /></>)
  const d = q.data
  const owner = d.tree.role === 'owner'
  const tabs = TABS.filter(([k]) => owner || k === 'details' || k === 'collaborators' || (k === 'activity' && d.tree.role === 'editor'))
  return (
    <>
      <PageHeader title={d.tree.name} />
      <Page className="py-5 pb-16">
        <div className="no-scrollbar -mx-5 mb-6 flex gap-2 overflow-x-auto px-5" role="tablist">
          {tabs.map(([k, l]) => <Chip key={k} active={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}>{l}</Chip>)}
        </div>
        {tab === 'details' && <Details d={d} reload={q.reload} />}
        {tab === 'collaborators' && <Collaborators d={d} />}
        {tab === 'privacy' && owner && <Privacy d={d} reload={q.reload} />}
        {tab === 'activity' && d.tree.role !== 'viewer' && <Activity tree={treeId} />}
        {tab === 'manage' && owner && <Manage d={d} reload={q.reload} />}
      </Page>
    </>
  )
}

function Details({ d, reload }: { d: TreeData; reload: () => void }) {
  const owner = d.tree.role === 'owner'
  const run = useRun()
  const [v, setV] = useState({ name: d.tree.name, description: d.tree.description ?? '', branch: d.tree.branch, reference_person: d.tree.reference_person ?? '' })
  const [cover, setCover] = useState<string | null>(null)
  useEffect(() => {
    if (!d.tree.cover_path) return
    let alive = true
    void rootsService.signedUrls([d.tree.cover_path]).then((u) => alive && setCover(u[d.tree.cover_path!] ?? null))
    return () => {
      alive = false
    }
  }, [d.tree.cover_path])
  if (!owner) {
    return (
      <Card className="flex flex-col gap-2 p-5">
        <p className="font-display text-lg font-semibold">{d.tree.name}</p>
        {d.tree.description && <p className="text-sm text-silver">{d.tree.description}</p>}
        <p className="text-xs text-silver">Owned by {d.tree.owner_name} · your role: {roleLabel(d.tree.role)}</p>
        <ReportButton type="tree" target={d.tree.id} label="Report this tree" />
      </Card>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      <Card className="overflow-hidden">
        <div className="relative h-36 bg-graphite">
          {cover ? <img src={cover} alt="" className="size-full object-cover" /> : <p className="grid h-full place-items-center text-xs text-silver">No cover image</p>}
        </div>
        <label className="flex cursor-pointer items-center gap-2 px-5 py-3 text-sm text-gold">
          <ImagePlus className="size-4" /> {d.tree.cover_path ? 'Change cover image' : 'Choose a family cover image'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(() => rootsService.uploadCover(d.tree.id, f), 'Cover updated').then(reload) }} />
        </label>
      </Card>
      <Field label="Tree name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <TextArea label="Description" value={v.description} onChange={(description) => setV({ ...v, description })} rows={3} />
      <Segmented label="Branch" value={v.branch} onChange={(branch) => setV({ ...v, branch: branch as typeof v.branch })} options={[['combined', 'Whole family'], ['paternal', 'Paternal'], ['maternal', 'Maternal'], ['other', 'Other']]} />
      <Select label="Reference person" value={v.reference_person} onChange={(reference_person) => setV({ ...v, reference_person })} placeholder="None" options={d.persons.map((p) => p.id)} labels={Object.fromEntries(d.persons.map((p) => [p.id, fullName(p)]))} />
      <Button onClick={() => run(() => rootsService.updateTree(d.tree.id, { ...v, reference_person: v.reference_person || null }), 'Tree updated').then(reload)}>Save details</Button>
    </div>
  )
}

function Collaborators({ d }: { d: TreeData }) {
  const { session } = useApp()
  const nav = useNavigate()
  const run = useRun()
  const owner = d.tree.role === 'owner'
  const c = useAsync(() => rootsService.collaborators(d.tree.id), [d.tree.id])
  const [inv, setInv] = useState({ email: '', role: 'viewer' as 'viewer' | 'editor', exp: false, message: '' })
  const [to, setTo] = useState('')
  const me = session?.kind === 'user' ? session.user.id : ''
  if (!c.data) return c.error ? <ErrorState message={c.error.message} onRetry={c.reload} /> : <Skeleton className="h-40" />
  return (
    <div className="flex flex-col gap-6">
      <Card className="divide-y divide-gunmetal">
        <div className="flex items-center gap-3 px-5 py-3.5"><Crown className="size-4 text-gold" /><span className="flex-1 text-sm">{c.data.owner.name}</span><span className="text-xs text-silver">Owner</span></div>
        {c.data.collaborators.map((x) => (
          <div key={x.user_id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
            <span className="min-w-0 flex-1 text-sm">{x.name}{x.user_id === me && ' (you)'}</span>
            {owner ? (
              <>
                <select aria-label={`Role for ${x.name}`} value={x.role} onChange={(e) => run(() => rootsService.setCollaborator(d.tree.id, x.user_id, e.target.value as 'editor' | 'viewer', x.can_export), 'Access updated').then(c.reload)} className="h-9 rounded-pill border border-gunmetal bg-graphite px-3 text-xs">
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                </select>
                {x.role === 'editor' && <label className="flex items-center gap-2 text-xs text-silver">Export <Toggle label={`Allow ${x.name} to export`} checked={x.can_export} onChange={(v) => run(() => rootsService.setCollaborator(d.tree.id, x.user_id, 'editor', v), 'Access updated').then(c.reload)} /></label>}
                <button className="text-xs text-red-300 light:text-red-700" onClick={() => window.confirm(`Remove ${x.name}'s access?`) && run(() => rootsService.removeCollaborator(d.tree.id, x.user_id), 'Access removed').then(c.reload)}>Remove</button>
              </>
            ) : (
              <span className="text-xs text-silver">{roleLabel(x.role)}{x.can_export ? ' · can export' : ''}</span>
            )}
          </div>
        ))}
        {!c.data.collaborators.length && <p className="px-5 py-3.5 text-sm text-silver">No collaborators yet.</p>}
      </Card>
      {!owner && (
        <Button variant="outline" icon={<LogOut className="size-4" />} onClick={() => window.confirm('Leave this family tree? You will lose access until invited again.') && run(() => rootsService.removeCollaborator(d.tree.id, me), 'You left the tree').then((ok) => ok && nav('/roots'))}>
          Leave this tree
        </Button>
      )}
      {owner && (
        <>
          <Card className="flex flex-col gap-4 p-5">
            <p className="flex items-center gap-2 text-sm font-medium"><UserPlus className="size-4 text-gold" /> Invite a relative</p>
            <Field label="Email address" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />
            <Segmented label="Access" value={inv.role} onChange={(role) => setInv({ ...inv, role: role as 'viewer' | 'editor' })} options={[['viewer', 'Viewer — read only'], ['editor', 'Editor — can add and edit']]} />
            {inv.role === 'editor' && <label className="flex items-center justify-between text-sm text-silver">Allow exporting <Toggle label="Allow exporting" checked={inv.exp} onChange={(exp) => setInv({ ...inv, exp })} /></label>}
            <Field label="Message (optional)" value={inv.message} onChange={(e) => setInv({ ...inv, message: e.target.value })} />
            <Button onClick={() => run(() => rootsService.invite(d.tree.id, inv.email, inv.role, inv.exp, inv.message), 'Invitation sent if the address belongs to a member').then((ok) => { if (ok) { setInv({ email: '', role: 'viewer', exp: false, message: '' }); c.reload() } })}>Send invitation</Button>
            <Note>Invitations must be accepted. We never reveal whether an email address belongs to a member. Organisation roles never grant access to family trees.</Note>
          </Card>
          {c.data.invitations.length > 0 && (
            <Card className="divide-y divide-gunmetal">
              {c.data.invitations.map((i) => (
                <div key={i.id} className="flex items-center gap-3 px-5 py-3"><span className="min-w-0 flex-1 truncate text-sm">{i.email}</span><span className="text-xs text-silver">{roleLabel(i.role)} · pending</span><button className="text-xs text-gold" onClick={() => run(() => rootsService.cancelInvitation(i.id), 'Invitation cancelled').then(c.reload)}>Cancel</button></div>
              ))}
            </Card>
          )}
          <Card className="flex flex-col gap-4 p-5">
            <p className="flex items-center gap-2 text-sm font-medium"><Crown className="size-4 text-gold" /> Transfer ownership</p>
            {c.data.transfer ? (
              <>
                <p className="text-sm text-silver">Waiting for {c.data.transfer.to_name} to accept.</p>
                <Button variant="outline" size="sm" onClick={() => run(() => rootsService.cancelTransfer(c.data!.transfer!.id), 'Transfer cancelled').then(c.reload)}>Cancel transfer</Button>
              </>
            ) : c.data.collaborators.length ? (
              <>
                <Select label="New owner" value={to} onChange={setTo} placeholder="Choose a collaborator" options={c.data.collaborators.map((x) => x.user_id)} labels={Object.fromEntries(c.data.collaborators.map((x) => [x.user_id, x.name]))} />
                <Button variant="outline" disabled={!to} onClick={() => window.confirm('They must accept before anything changes. You will stay on as an editor. Continue?') && run(() => rootsService.requestTransfer(d.tree.id, to), 'Transfer requested').then(c.reload)}>Request transfer</Button>
              </>
            ) : (
              <p className="text-sm text-silver">Invite a collaborator first — ownership can only pass to someone who already works on this tree.</p>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

function Privacy({ d, reload }: { d: TreeData; reload: () => void }) {
  const run = useRun()
  const directory=useAsync(()=>rootsService.directoryState(d.tree.id),[d.tree.id])
  const discovery=useAsync(()=>rootsService.dashboard(),[d.tree.id])
  return (
    <div className="flex flex-col gap-5">
      <Card className="flex items-start gap-4 p-5">
        <Network className="mt-1 size-5 shrink-0 text-gold" />
        <div className="flex-1">
          <p className="text-sm font-medium">Take part in the connected genealogy network</p>
          <p className="mt-1 text-xs leading-relaxed text-silver">
            When on, this tree’s confirmed records may be traversed — anonymously — in consented relationship comparisons between other families connected to it, helping incomplete trees find shared ancestors. No one gains access to the tree, and names from it are never shown to them.
          </p>
        </div>
        <Toggle label="Network participation" checked={d.tree.network_participation} onChange={(v) => run(() => rootsService.updateTree(d.tree.id, { network_participation: v }), 'Saved').then(reload)} />
      </Card>
      <Card className="flex flex-col gap-3 p-5">
        <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium">Share family branch with members</p><p className="mt-1 text-xs text-silver">Allows searches by branch name or shared surnames. Living adults appear only when they confirm their own account and enable sharing. Private relatives and files stay protected.</p></div>{directory.data!==null&&<Toggle label="Historical tree directory" checked={directory.data} onChange={v=>run(()=>rootsService.setDirectory(d.tree.id,v),'Directory setting saved').then(directory.reload)}/>}</div>
        {directory.error&&<ErrorState message={directory.error.message} onRetry={directory.reload}/>}
        {discovery.data&&<div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium">Community discovery</p><p className="text-xs text-silver">Required for the directory. Enabling it also makes your other individually shared historical records searchable.</p></div><Toggle label="Community discovery" checked={discovery.data.discovery_on} onChange={v=>run(()=>rootsService.setDiscovery(v),'Discovery setting saved').then(discovery.reload)}/></div>}
        <p className="text-sm font-medium">Discoverable ancestors</p>
        <p className="text-xs leading-relaxed text-silver">Mark individual deceased ancestors as discoverable from their record. Unshared living people, children and private records are not shown. Switch community discovery on or off in Kita Roots privacy.</p>
        <div className="flex flex-wrap gap-2">
          <Link to="/roots/privacy"><Button size="sm" variant="outline">Kita Roots privacy</Button></Link>
          <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => run(async () => { const n = await rootsService.refreshSuggestions(d.tree.id); return n }, 'Suggestions refreshed')}>Look for matches now</Button>
        </div>
      </Card>
    </div>
  )
}

function Activity({ tree }: { tree: string }) {
  const h = useAsync(() => rootsService.treeHistory(tree), [tree])
  if (!h.data) return h.error ? <ErrorState message={h.error.message} onRetry={h.reload} /> : <Skeleton className="h-40" />
  return <HistoryList items={h.data.map((x) => ({ ...x, note: x.note ?? (x.name ? `${x.entity === 'person' ? x.name : x.kind?.replace('_', ' ')}${x.status ? ` · ${x.status.replace('_', ' ')}` : ''}` : null) }))} />
}

function Manage({ d, reload }: { d: TreeData; reload: () => void }) {
  const nav = useNavigate()
  const run = useRun()
  const [confirm, setConfirm] = useState('')
  const archived = d.tree.status === 'archived'
  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-3 p-5">
        <p className="flex items-center gap-2 text-sm font-medium"><Download className="size-4 text-gold" /> Export</p>
        <p className="text-xs text-silver">Download this tree as GEDCOM. Living people are exported with names only; connected trees are never included.</p>
        <Link to={`/roots/gedcom?tree=${d.tree.id}&tab=export`}><Button size="sm" variant="outline">Export this tree</Button></Link>
      </Card>
      <Card className="flex flex-col gap-3 p-5">
        <p className="flex items-center gap-2 text-sm font-medium"><Archive className="size-4 text-gold" /> {archived ? 'Restore tree' : 'Archive tree'}</p>
        <p className="text-xs text-silver">Archived trees are read-only for everyone until restored. Nothing is deleted.</p>
        <Button size="sm" variant="outline" onClick={() => run(() => rootsService.setArchived(d.tree.id, !archived), archived ? 'Tree restored' : 'Tree archived').then(reload)}>{archived ? 'Restore' : 'Archive'}</Button>
      </Card>
      <Card className="flex flex-col gap-4 border-red-400/30 p-5">
        <p className="flex items-center gap-2 text-sm font-medium text-red-300 light:text-red-700"><AlertTriangle className="size-4" /> Delete this tree</p>
        <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-silver">
          <li>· All {d.persons.length} people, relationships, sources, events, places and archive files in this tree are deleted.</li>
          <li>· Collaborators lose access and are notified.</li>
          <li>· Connected trees are not deleted — they keep all their own records; only the connections are removed.</li>
          <li>· This cannot be undone. Consider transferring ownership or exporting first.</li>
        </ul>
        <Field label={`Type “${d.tree.name}” to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={confirm.trim() !== d.tree.name} onClick={() => run(async () => { const r = await rootsService.deleteTree(d.tree.id, confirm.trim()); if (r.remaining.length) throw new Error(`Tree deleted. ${r.remaining.length} file(s) are queued for deletion and will be retried.`) }, 'Tree deleted').then(() => nav('/roots', { replace: true }))}>
          Permanently delete tree
        </Button>
      </Card>
    </div>
  )
}
