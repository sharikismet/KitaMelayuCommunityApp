import { useState } from 'react'
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { rootsService, type ModReport } from '@/services/roots'
import { Note, REPORT_KINDS, RootsKeyed, useRun } from './shared'

const ACTIONS: Record<string, [string, string][]> = {
  person: [['restrict_record', 'Restrict record'], ['hide_from_discovery', 'Remove from discovery'], ['unrestrict_record', 'Lift moderator restriction']],
  relationship: [['dispute_relationship', 'Mark relationship disputed']],
  link: [['dispute_link', 'Dispute connection (exclude from calculations)']],
  claim: [['revoke_claim', 'Revoke account link']],
  archive: [['remove_archive_item', 'Remove item and delete file']],
  tree: [],
}

export function RootsModerationPage() {
  return (
    <RootsKeyed>
      <Moderation />
    </RootsKeyed>
  )
}

function Moderation() {
  const [tab, setTab] = useState<'open' | 'closed' | 'audit' | 'files'>('open')
  const counts = useAsync(() => rootsService.modCounts(), [tab])
  return (
    <>
      <PageHeader title="Kita Roots moderation" />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        {counts.error ? (
          <ErrorState message={counts.error.message} />
        ) : (
          <>
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              <Chip active={tab === 'open'} onClick={() => setTab('open')}>Open reports{counts.data ? ` · ${counts.data.open}` : ''}</Chip>
              <Chip active={tab === 'closed'} onClick={() => setTab('closed')}>Closed{counts.data ? ` · ${counts.data.closed}` : ''}</Chip>
              <Chip active={tab === 'audit'} onClick={() => setTab('audit')}>Audit history</Chip>
              <Chip active={tab === 'files'} onClick={() => setTab('files')}>File cleanup{counts.data ? ` · ${counts.data.cleanup}` : ''}</Chip>
            </div>
            <Note>You see only what was reported and the minimum current state needed to act. Moderators have no access to private family trees. Report snapshots are erased 180 days after a report is closed.</Note>
            {(tab === 'open' || tab === 'closed') && <Reports status={tab} onChange={counts.reload} />}
            {tab === 'audit' && <Audit />}
            {tab === 'files' && <Files />}
          </>
        )}
      </Page>
    </>
  )
}

function Reports({ status, onChange }: { status: 'open' | 'closed'; onChange: () => void }) {
  const q = useAsync(() => rootsService.modReports(status), [status])
  const [act, setAct] = useState<{ r: ModReport; action: string; label: string } | null>(null)
  if (q.loading && !q.data) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  if (!q.data?.length) return <EmptyState icon={<ShieldCheck className="size-5" strokeWidth={1.5} />} title={status === 'open' ? 'No open reports' : 'No closed reports'} />
  return (
    <div className="flex flex-col gap-4">
      {q.data.map((r) => (
        <Card key={r.id} className="flex flex-col gap-3 p-5">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{REPORT_KINDS.find(([k]) => k === r.kind)?.[1]} · {r.target_type}</p>
          {r.details && <p className="text-sm text-pearl">“{r.details}”</p>}
          {r.snapshot && (
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 rounded-2xl border border-gunmetal p-3 text-xs">
              {Object.entries(r.snapshot).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object').slice(0, 14).map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-silver">{k.replace(/_/g, ' ')}</dt><dd className="truncate text-pearl">{String(v)}</dd></div>
              ))}
            </dl>
          )}
          {r.state && Object.keys(r.state).length > 0 && <p className="text-xs text-silver">Current state: {Object.entries(r.state).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`).join(' · ')}</p>}
          {r.status !== 'open' && <p className="text-xs text-silver">{r.status} · {r.action?.replace(/_/g, ' ')} · {r.resolution}</p>}
          {r.status === 'open' && (r.own_report ? (
            <p className="text-xs text-silver">You filed this report; another moderator must review it.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(ACTIONS[r.target_type] ?? []).map(([a, l]) => <Button key={a} size="sm" variant="outline" onClick={() => setAct({ r, action: a, label: l })}>{l}</Button>)}
              <Button size="sm" variant="ghost" onClick={() => setAct({ r, action: 'dismiss', label: 'Dismiss report' })}>Dismiss</Button>
            </div>
          ))}
        </Card>
      ))}
      <ReasonSheet
        open={!!act}
        onClose={() => setAct(null)}
        title={act?.label ?? ''}
        description="Record a reason. The action is audited and the tree owner is notified without details."
        confirm={act?.label ?? 'Confirm'}
        tone={act?.action === 'dismiss' ? 'primary' : 'danger'}
        onConfirm={async (note) => {
          await rootsService.modResolve(act!.r.id, act!.action, note)
          q.reload()
          onChange()
        }}
      />
    </div>
  )
}

function Audit() {
  const q = useAsync(() => rootsService.modAudit(150), [])
  if (q.loading && !q.data) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  return (
    <Card className="divide-y divide-gunmetal">
      {q.data?.map((a) => (
        <div key={a.id} className="px-5 py-3">
          <p className="text-sm">{a.action.replace('genealogy.', '').replace(/_/g, ' ')}</p>
          <p className="text-[0.7rem] text-silver">{a.actor} · {new Date(a.created_at).toLocaleString()}</p>
        </div>
      ))}
      {!q.data?.length && <p className="px-5 py-4 text-sm text-silver">No genealogy actions recorded yet.</p>}
    </Card>
  )
}

function Files() {
  const q = useAsync(() => rootsService.modCleanup(), [])
  const run = useRun()
  if (q.loading && !q.data) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />
  if (!q.data?.length) return <EmptyState title="No files waiting for deletion" />
  return (
    <Card className="divide-y divide-gunmetal">
      {q.data.map((f) => (
        <div key={f.path} className="flex items-center gap-3 px-5 py-3">
          <span className="min-w-0 flex-1 truncate text-xs text-silver">{f.path} · {f.attempts} attempt{f.attempts === 1 ? '' : 's'}</span>
          <Button size="sm" variant="outline" icon={<RefreshCw className="size-3.5" />} onClick={() => run(async () => { if (!(await rootsService.retryCleanup(f.path))) throw new Error('The file is still present; it stays queued.') }, 'Deletion confirmed').then(q.reload)}>Delete & confirm</Button>
        </div>
      ))}
    </Card>
  )
}
