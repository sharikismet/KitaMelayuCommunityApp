import { useState } from 'react'
import { Link } from 'react-router'
import { Check, ClipboardCheck, ExternalLink, ShieldAlert, X } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { eventService, categoryLabel, type KitaEvent } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { formatRange, relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'

export function EventModeration() {
  const { session } = useApp()
  const staff = !!session?.user?.roles.some((r) => r === 'moderator' || r === 'admin')
  if (!staff)
    return (
      <>
        <PageHeader title="Event approvals" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Moderators only" body="Event approvals are handled by Kita moderators and administrators." />
        </Page>
      </>
    )
  return <Queue />
}

function Queue() {
  const { session } = useApp()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [reject, setReject] = useState<KitaEvent | null>(null)
  const { data, loading, error, reload } = useAsync(() => eventService.pending())

  const approve = async (e: KitaEvent) => {
    setBusy(e.id)
    try {
      await eventService.review(e.id, 'approve', '')
      toast('Event published')
      reload()
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Event approvals" />
      <Page className="flex flex-col gap-4 py-6 pb-14">
        <p className="text-xs leading-relaxed text-silver">Check the details are appropriate and accurate. You cannot approve events for associations you organise. Followers are notified when an event is published.</p>
        {loading && <Skeleton className="h-48 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data?.length === 0 && <EmptyState icon={<ClipboardCheck className="size-5" strokeWidth={1.5} />} title="No events awaiting approval" />}
        {data?.map((e) => (
          <Card key={e.id} className="p-5">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-gold">{categoryLabel(e.category)}{e.visibility === 'members' ? ' · Members only' : ''}</p>
            <p className="mt-1 font-display text-[1rem] font-medium">{e.title}</p>
            <p className="mt-1 text-xs text-silver">{e.association?.name} · submitted {relative(e.created_at)}</p>
            <dl className="mt-4 grid gap-1.5 border-t border-gunmetal pt-4 text-[0.8rem]">
              <div className="flex gap-3"><dt className="w-20 shrink-0 text-silver">When</dt><dd>{formatRange(e.starts_at, e.end_at)}</dd></div>
              <div className="flex gap-3"><dt className="w-20 shrink-0 text-silver">Where</dt><dd>{[e.venue, e.district].filter(Boolean).join(', ') || '—'}</dd></div>
              <div className="flex gap-3"><dt className="w-20 shrink-0 text-silver">Admission</dt><dd>{e.registration_mode === 'rsvp' ? `Free registration${e.capacity ? ` · ${e.capacity} places` : ''}` : e.registration_mode === 'external' ? `External: ${e.external_url}` : 'Open'}</dd></div>
            </dl>
            {e.description && <p className="mt-3 line-clamp-4 text-sm text-silver">{e.description}</p>}
            {e.created_by === session?.user?.id ? (
              <p className="mt-4 text-xs text-gold">You submitted this event — another moderator must approve it.</p>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button size="sm" loading={busy === e.id} icon={<Check className="size-3.5" />} onClick={() => approve(e)}>
                  Approve
                </Button>
                <Button size="sm" variant="danger" icon={<X className="size-3.5" />} onClick={() => setReject(e)}>
                  Reject
                </Button>
              </div>
            )}
            <Link to={`/events/${e.id}`} className="mt-4 inline-flex items-center gap-1 text-xs text-gold">
              View full details <ExternalLink className="size-3" />
            </Link>
          </Card>
        ))}
      </Page>
      <ReasonSheet
        open={!!reject}
        onClose={() => setReject(null)}
        title="Reject event"
        description="The organiser will be notified with your note."
        label="Note to the organiser"
        confirm="Reject"
        tone="danger"
        onConfirm={async (note) => {
          await eventService.review(reject!.id, 'reject', note)
          toast('Decision recorded')
          reload()
        }}
      />
    </>
  )
}
