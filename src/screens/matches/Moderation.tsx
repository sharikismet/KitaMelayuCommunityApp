import { useState } from 'react'
import { BadgeCheck, ExternalLink, FileText, Flag, ShieldAlert, ShieldOff } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { DOCUMENT_TYPES } from '@/data/matrimony'
import { matrimonyService, type ModReport, type ModVerification } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Check, ReasonSheet } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'

type Tab = 'reports' | 'reviewed' | 'verifications' | 'suspended'
const KIND: Record<string, string> = { profile: 'Profile', message: 'Message', impersonation: 'Suspected impersonation', safety: 'Safety concern', other: 'Other' }

/** Kita Matrimony moderation — platform moderators and administrators only (enforced in the database). */
export function MatrimonyModeration() {
  const { session } = useApp()
  if (!session?.user?.roles.some((r) => r === 'moderator' || r === 'admin'))
    return (
      <>
        <PageHeader title="Matrimony moderation" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Platform moderators only" body="Kita Matrimony is moderated by platform moderators and administrators. Organisation roles do not grant access." />
        </Page>
      </>
    )
  return <Queue />
}

function Queue() {
  const [tab, setTab] = useState<Tab>('reports')
  return (
    <>
      <PageHeader title="Matrimony moderation" />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        <p className="text-xs leading-relaxed text-silver">You see only what is needed to investigate: the report, a single reported message, and a short profile summary. Private conversations are never available here. You cannot act on reports or requests involving yourself. Every decision is audited.</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['reports', 'Open reports'],
              ['reviewed', 'Reviewed'],
              ['verifications', 'Identity verification'],
              ['suspended', 'Suspended'],
            ] as [Tab, string][]
          ).map(([t, l]) => (
            <Chip key={t} active={tab === t} onClick={() => setTab(t)}>
              {l}
            </Chip>
          ))}
        </div>
        {tab === 'reports' && <Reports status="pending" />}
        {tab === 'reviewed' && <Reports status="actioned" />}
        {tab === 'verifications' && <Verifications />}
        {tab === 'suspended' && <SuspendedList />}
      </Page>
    </>
  )
}

function Reports({ status }: { status: 'pending' | 'actioned' }) {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modReports(status), [status])
  const [act, setAct] = useState<{ r: ModReport; decision: 'actioned' | 'dismissed' } | null>(null)
  const [suspend, setSuspend] = useState(false)
  if (loading) return <Skeleton className="h-40 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<Flag className="size-5" strokeWidth={1.5} />} title={status === 'pending' ? 'No open reports' : 'No reviewed reports'} />
  return (
    <div className="flex flex-col gap-3">
      {data.map((r) => (
        <Card key={r.id} className="p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-gold">{KIND[r.kind]}</p>
            <span className="text-[0.7rem] text-silver">{relative(r.created_at)}</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-pearl/90">{r.reason}</p>
          {r.message_excerpt && <blockquote className="mt-3 rounded-2xl border border-gunmetal bg-graphite px-4 py-3 text-sm italic text-pearl/80">“{r.message_excerpt}”</blockquote>}
          {r.reported ? (
            <p className="mt-3 text-xs text-silver">
              Reported: <span className="text-pearl">{r.reported.first_name}, {r.reported.age}</span> · {[r.reported.district, r.reported.country].filter(Boolean).join(', ')} · identity {r.reported.identity_status}
              {r.reported.suspended && ' · suspended'} · {r.reported.open_reports} open report{r.reported.open_reports === 1 ? '' : 's'}
            </p>
          ) : (
            <p className="mt-3 text-xs text-silver">The reported account has been deleted.</p>
          )}
          {r.resolution_note && <p className="mt-2 text-xs text-silver">Resolution: {r.resolution_note}</p>}
          {status === 'pending' && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button size="sm" variant="ghost" className="border border-gunmetal" onClick={() => { setSuspend(false); setAct({ r, decision: 'dismissed' }) }}>
                Dismiss
              </Button>
              <Button size="sm" variant="danger" onClick={() => { setSuspend(true); setAct({ r, decision: 'actioned' }) }}>
                Take action
              </Button>
            </div>
          )}
        </Card>
      ))}
      <ReasonSheet
        open={!!act}
        onClose={() => setAct(null)}
        title={act?.decision === 'actioned' ? 'Take action on report' : 'Dismiss report'}
        description="The reporter is told that their report was reviewed. Your note is kept in the audit log."
        label="Moderator note"
        confirm={act?.decision === 'actioned' ? 'Record action' : 'Dismiss'}
        tone={act?.decision === 'actioned' ? 'danger' : undefined}
        onConfirm={async (note) => {
          await matrimonyService.resolveReport(act!.r.id, act!.decision, note, act!.decision === 'actioned' && suspend)
          toast('Decision recorded')
          reload()
        }}
      >
        {act?.decision === 'actioned' && act.r.reported && (
          <Check checked={suspend} onChange={setSuspend}>
            Suspend {act.r.reported.first_name}’s matrimonial profile (their community account is unaffected)
          </Check>
        )}
      </ReasonSheet>
    </div>
  )
}

function Verifications() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modVerifications(), [])
  const [reject, setReject] = useState<ModVerification | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const open = async (v: ModVerification) => {
    try {
      window.open(await matrimonyService.documentUrl(v.document_path), '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast((e as Error).message)
    }
  }
  if (loading) return <Skeleton className="h-40 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<BadgeCheck className="size-5" strokeWidth={1.5} />} title="No verification requests" />
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs leading-relaxed text-silver">Check that the document is genuine, that its name is consistent with the account name, and that its date of birth matches the profile and shows the member is 18 or over. The document is deleted when you record a decision.</p>
      {data.map((v) => (
        <Card key={v.id} className="p-5">
          <p className="text-sm font-medium">
            {v.first_name} <span className="text-silver">· account name {v.account_name ?? '—'}</span>
          </p>
          <p className="mt-1 text-xs text-silver">
            Date of birth {v.date_of_birth} (age {v.age}) · {DOCUMENT_TYPES[v.document_type]} · submitted {relative(v.submitted_at)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon={<FileText className="size-3.5" />} onClick={() => open(v)}>
              Open document <ExternalLink className="size-3" />
            </Button>
            <Button
              size="sm"
              icon={<BadgeCheck className="size-3.5" />}
              loading={busy === v.id}
              onClick={async () => {
                setBusy(v.id)
                try {
                  await matrimonyService.reviewVerification(v, true, '')
                  toast('Identity verified and document deleted')
                  reload()
                } catch (e) {
                  toast((e as Error).message)
                } finally {
                  setBusy(null)
                }
              }}
            >
              Verify
            </Button>
            <Button size="sm" variant="danger" onClick={() => setReject(v)}>
              Not approved
            </Button>
          </div>
        </Card>
      ))}
      <ReasonSheet
        open={!!reject}
        onClose={() => setReject(null)}
        title="Verification not approved"
        description="The member is notified with your note and may try again. The document is deleted."
        label="Note to the member"
        confirm="Record decision"
        tone="danger"
        onConfirm={async (note) => {
          await matrimonyService.reviewVerification(reject!, false, note)
          toast('Decision recorded and document deleted')
          reload()
        }}
      />
    </div>
  )
}

function SuspendedList() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modSuspended(), [])
  const [target, setTarget] = useState<string | null>(null)
  if (loading) return <Skeleton className="h-40 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<ShieldOff className="size-5" strokeWidth={1.5} />} title="No suspended profiles" />
  return (
    <div className="flex flex-col gap-3">
      {data.map((s) => (
        <Card key={s.public_id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm">
              {s.first_name}, {s.age} <span className="text-xs text-silver">· {s.country}</span>
            </p>
            <p className="text-xs text-silver">
              Suspended {relative(s.suspended_at)}
              {s.reason ? ` · ${s.reason}` : ''}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setTarget(s.public_id)}>
            Reinstate
          </Button>
        </Card>
      ))}
      <ReasonSheet
        open={!!target}
        onClose={() => setTarget(null)}
        title="Reinstate profile"
        description="The member is notified and their profile becomes available again."
        label="Moderator note"
        confirm="Reinstate"
        onConfirm={async (note) => {
          await matrimonyService.reinstate(target!, note)
          toast('Profile reinstated')
          reload()
        }}
      />
    </div>
  )
}
