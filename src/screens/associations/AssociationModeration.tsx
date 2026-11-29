import { useState } from 'react'
import { Link } from 'react-router'
import { Check, ClipboardCheck, ExternalLink, PauseCircle, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, type Association } from '@/services/associations'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { AssocLogo, OrgStatusBadge } from './shared'

export function AssociationModeration() {
  const { session } = useApp()
  if (!session?.user?.roles.includes('admin'))
    return (
      <>
        <PageHeader title="Organisation verification" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Administrators only" body="Organisations are verified by Kita Melayu administrators." />
        </Page>
      </>
    )
  return <Queue />
}

type Tab = 'pending' | 'approved' | 'cancelled'
type Decision = 'approve' | 'reject' | 'suspend' | 'reinstate' | 'revoke'
const TABS: [Tab, string][] = [
  ['pending', 'Awaiting verification'],
  ['approved', 'Verified'],
  ['cancelled', 'Suspended'],
]
const SHEET: Record<Exclude<Decision, 'approve'>, { title: string; description: string; confirm: string }> = {
  reject: { title: 'Decline verification', description: 'The registrant will be notified with your note.', confirm: 'Decline' },
  suspend: { title: 'Suspend organisation', description: 'The organisation and its events are hidden, new registrations, publishing and uploads are paused, and existing registrants are notified. It can be reinstated later. Recorded in the audit log.', confirm: 'Suspend' },
  reinstate: { title: 'Reinstate organisation', description: 'The organisation and its upcoming events become visible again. Recorded in the audit log.', confirm: 'Reinstate' },
  revoke: { title: 'Revoke verification', description: 'Withdraws verification and returns the organisation to the verification queue. It is hidden, its upcoming events become unavailable and registrants are notified until it is verified again. Recorded in the audit log.', confirm: 'Revoke' },
}

function Queue() {
  const { session } = useApp()
  const toast = useToast()
  const [tab, setTab] = useState<Tab>('pending')
  const [busy, setBusy] = useState<string | null>(null)
  const [action, setAction] = useState<{ a: Association; d: Exclude<Decision, 'approve'> } | null>(null)
  const { data, loading, error, reload } = useAsync(() => associationService.byStatus(tab), [tab])
  const logos = useMedia((data ?? []).map((a) => a.logo_path))

  const approve = async (a: Association) => {
    setBusy(a.id)
    try {
      await associationService.verify(a.id, 'approve', '')
      toast(`${a.name} verified`)
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Organisation verification" />
      <Page className="flex flex-col gap-4 py-6 pb-14">
        <p className="text-xs leading-relaxed text-silver">
          Verification happens once per organisation. Confirm it is genuine — for example registration documents or a known committee — before verifying. Verified organisations then run their own membership and publish their own events; administrators act afterwards only for safety. You cannot act on an organisation you belong to. Every decision is recorded.
        </p>
        <div className="flex flex-wrap gap-2">
          {TABS.map(([t, label]) => (
            <Chip key={t} active={tab === t} onClick={() => setTab(t)}>
              {label}
            </Chip>
          ))}
        </div>
        {loading && <Skeleton className="h-40 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data?.length === 0 && !loading && <EmptyState icon={<ClipboardCheck className="size-5" strokeWidth={1.5} />} title={tab === 'pending' ? 'No organisations awaiting verification' : tab === 'approved' ? 'No verified organisations' : 'No suspended organisations'} />}
        {data?.map((a) => (
          <Card key={a.id} className="p-5">
            <div className="flex items-start gap-4">
              <AssocLogo a={a} url={logos[a.logo_path ?? '']} size={52} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{a.name}</p>
                <p className="text-xs text-silver">
                  {[a.district, a.founded_year && `Founded ${a.founded_year}`].filter(Boolean).join(' · ')} · registered {relative(a.created_at)}
                </p>
              </div>
              <OrgStatusBadge status={a.status} />
            </div>
            {tab === 'pending' && a.description && <p className="mt-3 line-clamp-4 text-sm text-silver">{a.description}</p>}
            {tab === 'pending' && <p className="mt-3 text-xs text-silver">{[a.contact_email, a.contact_phone, a.website].filter(Boolean).join(' · ') || 'No public contact provided'}</p>}
            {tab !== 'pending' && a.review_note && <p className="mt-3 text-xs text-silver">Last note: {a.review_note}</p>}
            {a.owner_id === session?.user?.id ? (
              <p className="mt-4 text-xs text-gold">You own this organisation — another administrator must act on it.</p>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-2">
                {tab === 'pending' && (
                  <>
                    <Button size="sm" loading={busy === a.id} icon={<Check className="size-3.5" />} onClick={() => approve(a)}>
                      Verify
                    </Button>
                    <Button size="sm" variant="danger" icon={<X className="size-3.5" />} onClick={() => setAction({ a, d: 'reject' })}>
                      Decline
                    </Button>
                  </>
                )}
                {tab === 'approved' && (
                  <>
                    <Button size="sm" variant="outline" icon={<PauseCircle className="size-3.5" />} onClick={() => setAction({ a, d: 'suspend' })}>
                      Suspend
                    </Button>
                    <Button size="sm" variant="danger" icon={<X className="size-3.5" />} onClick={() => setAction({ a, d: 'revoke' })}>
                      Revoke
                    </Button>
                  </>
                )}
                {tab === 'cancelled' && (
                  <>
                    <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => setAction({ a, d: 'reinstate' })}>
                      Reinstate
                    </Button>
                  </>
                )}
              </div>
            )}
            <Link to={`/associations/${a.id}`} className="mt-4 inline-flex items-center gap-1 text-xs text-gold">
              View profile <ExternalLink className="size-3" />
            </Link>
          </Card>
        ))}
      </Page>
      <ReasonSheet
        open={!!action}
        onClose={() => setAction(null)}
        title={action ? SHEET[action.d].title : ''}
        description={action ? SHEET[action.d].description : ''}
        label="Note (shared with the owner)"
        confirm={action ? SHEET[action.d].confirm : ''}
        tone={action?.d === 'reinstate' ? undefined : 'danger'}
        required={action?.d !== 'reinstate'}
        onConfirm={async (note) => {
          await associationService.verify(action!.a.id, action!.d, note)
          toast('Decision recorded')
          reload()
        }}
      />
    </>
  )
}
