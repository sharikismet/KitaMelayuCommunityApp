import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { BadgeCheck, ClipboardCheck, ExternalLink, FileText, Flag, History, Lock, ShieldAlert, ShieldOff, Trash2, Unlock } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { DOCUMENT_TYPES, EDUCATION, LANGUAGES, MARITAL } from '@/data/matrimony'
import { matrimonyService, type ModProfile, type ModReport, type ModVerification, type ReviewStatus } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Check, ReasonSheet } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'
import { Badge } from './shared'

type Tab = 'pending' | 'verifications' | 'changes_requested' | 'approved' | 'rejected' | 'suspended' | 'reports' | 'reviewed' | 'restrictions' | 'audit' | 'documents'
const KIND: Record<string, string> = { profile: 'Profile', message: 'Message', impersonation: 'Suspected impersonation', safety: 'Safety concern', other: 'Other' }
const STATUS_LABEL: Record<ReviewStatus, string> = { draft: 'Draft', pending: 'Awaiting review', changes_requested: 'Changes requested', rejected: 'Not approved', approved: 'Approved' }

/** Matrimony moderation — platform moderators and administrators only (enforced in the database). */
export function MatrimonyModeration() {
  const { session } = useApp()
  if (!session?.user?.roles.some((r) => r === 'moderator' || r === 'admin'))
    return (
      <>
        <PageHeader title="Matrimony moderation" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Platform moderators only" body="Matrimony is moderated by platform moderators and administrators. Organisation roles do not grant access." />
        </Page>
      </>
    )
  return <Queue isAdmin={session.user.roles.includes('admin')} />
}

function Queue({ isAdmin }: { isAdmin: boolean }) {
  const [params,setParams]=useSearchParams()
  const requested=params.get('tab')
  const allowed:Tab[]=['pending','verifications','changes_requested','approved','rejected','suspended','reports','reviewed','restrictions','audit','documents']
  const tab:Tab=allowed.includes(requested as Tab)?requested as Tab:'pending'
  const setTab=(next:Tab)=>setParams({tab:next},{replace:true})
  const counts = useAsync(() => matrimonyService.modCounts(), [tab])
  const c = counts.data
  const tabs: [Tab, string, number?][] = [
    ['pending', 'Applications', c?.pending],
    ['verifications', 'Identity & age', c?.verifications],
    ['changes_requested', 'Changes requested'],
    ['approved', 'Approved'],
    ['rejected', 'Not approved'],
    ['suspended', 'Suspended'],
    ['reports', 'Safety reports', c?.reports],
    ['reviewed', 'Reviewed reports'],
    ['restrictions', 'Restrictions', c?.restrictions],
    ['audit', 'Audit history'],
    ['documents', 'Document handling', c?.cleanup],
  ]
  return (
    <>
      <PageHeader title="Matrimony moderation" />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        <p className="text-xs leading-relaxed text-silver">
          You see only what each task needs: application details (never questionnaire answers, photographs or messages), verification records, reports with a single reported message, and audit history. You cannot review your own application or verification. Every decision is recorded with your name, the time and your reason.
        </p>
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0">
          {tabs.map(([t, l, n]) => (
            <Chip key={t} active={tab === t} onClick={() => setTab(t)}>
              {l}
              {n ? ` · ${n}` : ''}
            </Chip>
          ))}
        </div>
        {tab === 'pending' && <Profiles status="pending" onChanged={counts.reload} />}
        {tab === 'changes_requested' && <Profiles status="changes_requested" onChanged={counts.reload} />}
        {tab === 'approved' && <Profiles status="approved" onChanged={counts.reload} />}
        {tab === 'rejected' && <Profiles status="rejected" onChanged={counts.reload} />}
        {tab === 'verifications' && <Verifications onChanged={counts.reload} />}
        {tab === 'reports' && <Reports status="pending" />}
        {tab === 'reviewed' && <Reports status="actioned" />}
        {tab === 'suspended' && <SuspendedList />}
        {tab === 'restrictions' && <Restrictions onChanged={counts.reload} />}
        {tab === 'audit' && <Audit />}
        {tab === 'documents' && <Documents isAdmin={isAdmin} enabled={!!c?.documents_enabled} onChanged={counts.reload} />}
      </Page>
    </>
  )
}

function Profiles({ status, onChanged }: { status: ReviewStatus; onChanged: () => void }) {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modProfiles(status), [status])
  const [act, setAct] = useState<{ p: ModProfile; kind: 'approve' | 'request_changes' | 'reject' | 'suspend' | 'verify' } | null>(null)
  const done = (msg: string) => {
    toast(msg)
    reload()
    onChanged()
  }
  if (loading) return <Skeleton className="h-48 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<ClipboardCheck className="size-5" strokeWidth={1.5} />} title={`No profiles: ${STATUS_LABEL[status].toLowerCase()}`} />
  return (
    <div className="flex flex-col gap-3">
      {data.map((p) => (
        <Card key={p.public_id} className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-display text-lg font-semibold">
                {p.first_name}, {p.age} <span className="text-sm font-normal text-silver">· account name {p.account_name ?? '—'}</span>
              </p>
              <p className="text-xs text-silver">
                {[p.gender === 'female' ? 'Woman' : p.gender === 'male' ? 'Man' : null, [p.district, p.country].filter(Boolean).join(', '), p.marital_status && MARITAL[p.marital_status], p.education && EDUCATION[p.education], p.occupation, p.height_cm && `${p.height_cm} cm`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {p.languages.length > 0 && <p className="mt-0.5 text-xs text-silver">Speaks {p.languages.map((l) => LANGUAGES[l] ?? l).join(', ')}</p>}
            </div>
            <span className="text-[0.7rem] text-silver">{p.submitted_at ? `Submitted ${relative(p.submitted_at)}` : ''}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Badge tone={p.identity_status === 'verified' ? 'gold' : undefined}>Identity {p.identity_status}{p.identity_method ? ` · ${p.identity_method === 'in_person' ? 'in person' : 'document'}` : ''}</Badge>
            <Badge tone={p.age_verified ? 'gold' : undefined}>{p.age_verified ? 'Adult age verified' : 'Age not verified'}</Badge>
            <Badge>{p.email_confirmed ? 'Email confirmed (not identity)' : 'Email not confirmed'}</Badge>
            {p.pending_verification && <Badge>Verification request pending</Badge>}
            {p.suspended && <Badge>Suspended</Badge>}
            {p.open_reports > 0 && <Badge>{p.open_reports} open report{p.open_reports > 1 ? 's' : ''}</Badge>}
          </div>
          {p.about && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-pearl/90">{p.about}</p>}
          {p.intentions && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-silver">Intentions: {p.intentions}</p>}
          <p className="mt-3 text-[0.7rem] text-silver">
            {p.questionnaire_answered} questionnaire answers and {p.photo_count} private photograph{p.photo_count === 1 ? '' : 's'} (not shown to moderators).
          </p>
          {p.review_note && <p className="mt-2 text-xs text-silver">Last note: {p.review_note}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {status === 'pending' && (
              <Button size="sm" icon={<BadgeCheck className="size-3.5" />} onClick={() => setAct({ p, kind: 'approve' })}>
                Approve
              </Button>
            )}
            {(status === 'pending' || status === 'approved') && (
              <>
                <Button size="sm" variant="outline" onClick={() => setAct({ p, kind: 'request_changes' })}>
                  Request changes
                </Button>
                <Button size="sm" variant="danger" onClick={() => setAct({ p, kind: 'reject' })}>
                  {status === 'approved' ? 'Revoke approval' : 'Reject'}
                </Button>
              </>
            )}
            {(p.identity_status !== 'verified' || !p.age_verified) && (
              <Button size="sm" variant="ghost" className="border border-gunmetal" onClick={() => setAct({ p, kind: 'verify' })}>
                Record in-person check
              </Button>
            )}
            {!p.suspended && status === 'approved' && (
              <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<ShieldOff className="size-3.5" />} onClick={() => setAct({ p, kind: 'suspend' })}>
                Suspend
              </Button>
            )}
          </div>
        </Card>
      ))}
      <ApproveSheet p={act?.kind === 'approve' ? act.p : null} onClose={() => setAct(null)} onDone={() => done('Profile approved. The member decides when to activate it.')} />
      <ReasonSheet
        open={act?.kind === 'request_changes' || act?.kind === 'reject'}
        onClose={() => setAct(null)}
        title={act?.kind === 'reject' ? (status === 'approved' ? 'Revoke approval' : 'Reject application') : 'Request changes'}
        description="The member is notified and can read your note. The profile is hidden and deactivated until it is approved again."
        label="Reason for the member"
        confirm={act?.kind === 'reject' ? 'Record decision' : 'Request changes'}
        tone={act?.kind === 'reject' ? 'danger' : undefined}
        onConfirm={async (note) => {
          await matrimonyService.reviewProfile(act!.p.public_id, act!.kind as 'request_changes' | 'reject', note)
          done('Decision recorded')
        }}
      />
      <ReasonSheet
        open={act?.kind === 'suspend'}
        onClose={() => setAct(null)}
        title="Suspend matrimonial profile"
        description="The member is hidden and cannot send interests or messages. Their community account is not affected."
        label="Reason"
        confirm="Suspend"
        tone="danger"
        onConfirm={async (note) => {
          await matrimonyService.suspend(act!.p.public_id, note)
          done('Profile suspended')
        }}
      />
      <InPersonSheet pid={act?.kind === 'verify' ? act.p.public_id : null} name={act?.p.first_name ?? ''} onClose={() => setAct(null)} onDone={() => done('Verification recorded')} />
    </div>
  )
}

function ApproveSheet({ p, onClose, onDone }: { p: ModProfile | null; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <Sheet open={!!p} onClose={onClose} title={p ? `Approve ${p.first_name}` : ''}>
      {p && (
        <div className="flex flex-col gap-5">
          <p className="text-sm leading-relaxed text-silver">
            Approval confirms the profile meets community guidelines. It does not verify identity or age, and it never activates the profile or makes it visible — the member does that themselves.
            {(p.identity_status !== 'verified' || !p.age_verified) && ' This member still needs identity and age verification before they can take part.'}
          </p>
          <TextArea label="Note (optional)" value={note} onChange={setNote} rows={2} />
          {error && <p className="text-sm text-red-300 light:text-red-700">{error}</p>}
          <Button
            block
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await matrimonyService.reviewProfile(p.public_id, 'approve', note)
                setNote('')
                onClose()
                onDone()
              } catch (e) {
                setError((e as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            Approve profile
          </Button>
        </div>
      )}
    </Sheet>
  )
}

/** Confirm identity and adult age separately after an in-person check. No identity numbers are recorded. */
function InPersonSheet({ pid, name, onClose, onDone, request }: { pid: string | null; name: string; onClose: () => void; onDone: () => void; request?: ModVerification }) {
  const [identity, setIdentity] = useState(false)
  const [adult, setAdult] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const open = !!pid
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      if (request) {
        const deleted = await matrimonyService.decideVerification(request, identity, adult, note)
        if (!deleted) setError('Decision recorded, but the document is still in storage. It remains in Document handling for deletion.')
      } else await matrimonyService.recordInPerson(pid!, identity, adult, note)
      setIdentity(false)
      setAdult(false)
      setNote('')
      onClose()
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={`Verify ${name}`}>
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-silver">
          {request?.method === 'document'
            ? 'Confirm only what the document genuinely shows. The document is queued for deletion when you record the decision.'
            : 'Record an in-person check of an original government ID. Do not record identity numbers or keep copies.'}
        </p>
        <Check checked={identity} onChange={setIdentity}>
          Identity confirmed — the ID is genuine and matches this member.
        </Check>
        <Check checked={adult} onChange={setAdult}>
          Adult age confirmed — the ID’s date of birth matches the profile and shows 18 or over.
        </Check>
        <TextArea label={identity && adult ? 'How the check was carried out' : 'Note for the member'} value={note} onChange={setNote} rows={3} placeholder="e.g. Original NIC checked at the Kita office" />
        {error && <p className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button block loading={busy} variant={identity && adult ? 'primary' : 'danger'} onClick={submit}>
          {identity && adult ? 'Record verification' : 'Record as not verified'}
        </Button>
      </div>
    </Sheet>
  )
}

function Verifications({ onChanged }: { onChanged: () => void }) {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modVerifications(), [])
  const [active, setActive] = useState<ModVerification | null>(null)
  const open = async (v: ModVerification) => {
    try {
      window.open(await matrimonyService.documentUrl(v.document_path!), '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast((e as Error).message)
    }
  }
  if (loading) return <Skeleton className="h-40 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<BadgeCheck className="size-5" strokeWidth={1.5} />} title="No verification requests" body="Members request an in-person check from their verification page. You can also record an in-person check from an application." />
  return (
    <div className="flex flex-col gap-3">
      {data.map((v) => (
        <Card key={v.id} className="p-5">
          <p className="text-sm font-medium">
            {v.first_name} <span className="text-silver">· account name {v.account_name ?? '—'}</span>
          </p>
          <p className="mt-1 text-xs text-silver">
            {v.method === 'in_person' ? 'In-person check requested' : `Document: ${DOCUMENT_TYPES[v.document_type ?? ''] ?? 'ID'}`} · profile date of birth {v.date_of_birth} (age {v.age}) · {STATUS_LABEL[v.review_status]} · submitted {relative(v.submitted_at)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {v.document_path && (
              <Button size="sm" variant="outline" icon={<FileText className="size-3.5" />} onClick={() => open(v)}>
                Open document <ExternalLink className="size-3" />
              </Button>
            )}
            <Button size="sm" icon={<BadgeCheck className="size-3.5" />} onClick={() => setActive(v)}>
              Record decision
            </Button>
          </div>
        </Card>
      ))}
      <InPersonSheet
        pid={active?.public_id ?? null}
        name={active?.first_name ?? ''}
        request={active ?? undefined}
        onClose={() => setActive(null)}
        onDone={() => {
          toast('Verification decision recorded')
          reload()
          onChanged()
        }}
      />
    </div>
  )
}

function Restrictions({ onChanged }: { onChanged: () => void }) {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modRestrictions(), [])
  const [target, setTarget] = useState<string | null>(null)
  if (loading) return <Skeleton className="h-32 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<Lock className="size-5" strokeWidth={1.5} />} title="No restrictions" />
  return (
    <div className="flex flex-col gap-3">
      {data.map((x) => (
        <Card key={x.user_id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm">{x.account_name ?? 'Member'}</p>
            <p className="text-xs text-silver">
              Restricted {relative(x.created_at)}
              {x.reason ? ` · ${x.reason}` : ''}
              {x.lifted_at ? ` · lifted ${relative(x.lifted_at)}${x.lift_note ? ` (${x.lift_note})` : ''}` : ''}
            </p>
          </div>
          {!x.lifted_at && (
            <Button size="sm" variant="outline" icon={<Unlock className="size-3.5" />} onClick={() => setTarget(x.user_id)}>
              Lift
            </Button>
          )}
        </Card>
      ))}
      <ReasonSheet
        open={!!target}
        onClose={() => setTarget(null)}
        title="Lift restriction"
        description="The member may then create a new matrimonial profile, which will start as an unverified draft needing approval."
        label="Reason"
        confirm="Lift restriction"
        onConfirm={async (note) => {
          await matrimonyService.liftRestriction(target!, note)
          toast('Restriction lifted')
          reload()
          onChanged()
        }}
      />
    </div>
  )
}

function Audit() {
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modAudit(150), [])
  if (loading) return <Skeleton className="h-48 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length) return <EmptyState icon={<History className="size-5" strokeWidth={1.5} />} title="No matrimony decisions yet" />
  return (
    <Card className="divide-y divide-gunmetal">
      {data.map((a, i) => (
        <div key={i} className="px-4 py-3">
          <p className="text-sm">
            {a.action.replace('matrimony.', '').replace(/_/g, ' ')}
            {a.member ? <span className="text-silver"> · {a.member}</span> : null}
          </p>
          <p className="text-xs text-silver">
            {a.actor ?? 'System'} · {relative(a.created_at)}
            {a.meta && typeof a.meta.note === 'string' && a.meta.note ? ` · “${a.meta.note}”` : ''}
          </p>
        </div>
      ))}
    </Card>
  )
}

function Documents({ isAdmin, enabled, onChanged }: { isAdmin: boolean; enabled: boolean; onChanged: () => void }) {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.modCleanup(), [])
  return (
    <div className="flex flex-col gap-5">
      <Card className="p-5">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Identity document uploads</p>
            <p className="mt-1 text-xs leading-relaxed text-silver">
              {enabled ? 'Members can upload identity documents privately for review.' : 'Online ID uploads are disabled. No new documents are collected.'} After review or withdrawal, removal is queued and attempted immediately. The configured server cleanup worker retries eligible files; keep uploads off if automatic cleanup is not healthy. A queued file is not yet deleted.
            </p>
          </div>
          {isAdmin && (
            <Toggle
              label="Allow document uploads"
              checked={enabled}
              onChange={async (v) => {
                try {
                  await matrimonyService.setDocumentUploads(v)
                  toast(v ? 'Document uploads enabled' : 'Document uploads disabled')
                  onChanged()
                } catch (e) {
                  toast((e as Error).message)
                }
              }}
            />
          )}
        </div>
      </Card>
      <section>
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Awaiting confirmed deletion</h2><Button size="sm" variant="outline" onClick={()=>{reload();onChanged()}}>Refresh</Button></div>
        {loading && <Skeleton className="h-20 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && !data.length && <p className="px-1 text-sm text-silver">No documents are waiting to be deleted.</p>}
        {data && data.length > 0 && (
          <Card className="divide-y divide-gunmetal">
            {data.map((d) => (
              <div key={d.path} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-pearl">Document queued {relative(d.queued_at)}</p>
                  <p className="text-[0.7rem] text-silver">{d.attempts} attempt{d.attempts === 1 ? '' : 's'}{d.last_attempt_at ? ` · last ${relative(d.last_attempt_at)}` : ''}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Trash2 className="size-3.5" />}
                  onClick={async () => {
                    const ok = await matrimonyService.retryDocumentDeletion(d.path)
                    toast(ok ? 'Deletion confirmed' : 'The file is still in storage — try again later')
                    reload()
                    onChanged()
                  }}
                >
                  Delete & confirm
                </Button>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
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
