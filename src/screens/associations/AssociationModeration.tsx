import { useState } from 'react'
import { Link } from 'react-router'
import { Check, ClipboardCheck, ExternalLink, ShieldAlert, X } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, type Association } from '@/services/associations'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { AssocLogo } from './shared'

export function AssociationModeration() {
  const { session } = useApp()
  if (!session?.user?.roles.includes('admin'))
    return (
      <>
        <PageHeader title="Organisation verification" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Administrators only" body="Associations are verified by Kita Melayu administrators." />
        </Page>
      </>
    )
  return <Queue />
}

function Queue() {
  const { session } = useApp()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [reject, setReject] = useState<Association | null>(null)
  const { data, loading, error, reload } = useAsync(() => associationService.pendingVerification())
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
        <p className="text-xs leading-relaxed text-silver">Confirm the association is genuine — for example registration documents or a known committee — before verifying. You cannot verify an association you belong to. Every decision is recorded.</p>
        {loading && <Skeleton className="h-40 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data?.length === 0 && <EmptyState icon={<ClipboardCheck className="size-5" strokeWidth={1.5} />} title="No associations awaiting verification" />}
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
            </div>
            {a.description && <p className="mt-3 line-clamp-4 text-sm text-silver">{a.description}</p>}
            <p className="mt-3 text-xs text-silver">{[a.contact_email, a.contact_phone, a.website].filter(Boolean).join(' · ') || 'No public contact provided'}</p>
            {a.owner_id === session?.user?.id ? (
              <p className="mt-4 text-xs text-gold">You registered this association — another administrator must verify it.</p>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button size="sm" loading={busy === a.id} icon={<Check className="size-3.5" />} onClick={() => approve(a)}>
                  Verify
                </Button>
                <Button size="sm" variant="danger" icon={<X className="size-3.5" />} onClick={() => setReject(a)}>
                  Decline
                </Button>
              </div>
            )}
            <Link to={`/associations/${a.id}`} className="mt-4 inline-flex items-center gap-1 text-xs text-gold">
              View profile <ExternalLink className="size-3" />
            </Link>
          </Card>
        ))}
      </Page>
      <ReasonSheet
        open={!!reject}
        onClose={() => setReject(null)}
        title="Decline verification"
        description="The registrant will be notified with your note."
        label="Note to the registrant"
        confirm="Decline"
        tone="danger"
        onConfirm={async (note) => {
          await associationService.verify(reject!.id, 'reject', note)
          toast('Decision recorded')
          reload()
        }}
      />
    </>
  )
}
