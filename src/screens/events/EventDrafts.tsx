import { Link } from 'react-router'
import { FilePlus2, FileText } from 'lucide-react'
import { eventService } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { useMyOrganisations } from '@/hooks/useMyOrganisations'
import { formatRange, relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { DraftActions } from './DraftActions'

/** Organisation-scoped drafts and publishing for owners, presidents and event organisers. */
export function EventDrafts() {
  return (
    <GuestGate title="Event drafts" body="Sign in as an organisation officer to manage event drafts.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const orgs = useMyOrganisations()
  const { data, loading, error, reload } = useAsync(() => eventService.drafts(), [])
  const verified = new Set(orgs.organiserOf.map((m) => m.association.id))

  if (!orgs.loading && orgs.dashboards.length === 0)
    return (
      <>
        <PageHeader title="Event drafts" />
        <Page className="py-10">
          <EmptyState
            icon={<FileText className="size-5" strokeWidth={1.5} />}
            title="Organisation officers only"
            body="Drafts are managed by an organisation’s owner, president and event organisers. Ask your organisation’s owner if you need one of these roles."
            action={
              <Link to="/associations">
                <Button variant="outline">Organisations & Associations</Button>
              </Link>
            }
          />
        </Page>
      </>
    )

  return (
    <>
      <PageHeader
        title="Event drafts"
        right={
          orgs.organiserOf.length > 0 ? (
            <Link to="/events/new" aria-label="New event" className="grid size-10 place-items-center rounded-full text-gold hover:bg-pearl/5">
              <FilePlus2 className="size-5" />
            </Link>
          ) : undefined
        }
      />
      <Page className="flex flex-col gap-4 py-6 pb-14">
        <p className="text-xs leading-relaxed text-silver">Drafts are visible only to your organisation’s owner, president and event organisers. Publishing makes an event live immediately — no platform approval is needed.</p>
        {(loading || orgs.loading) && <Skeleton className="h-40 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data?.length === 0 && !loading && <EmptyState icon={<FileText className="size-5" strokeWidth={1.5} />} title="No drafts" body="Save an event as a draft to review it with your fellow officers before publishing." />}
        {data?.map((e) => (
          <Card key={e.id} className="p-5">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-gold">{e.association?.name}</p>
            <p className="mt-1 font-display text-[1rem] font-medium">{e.title}</p>
            <p className="mt-1 text-xs text-silver">
              {formatRange(e.starts_at, e.end_at)} · draft saved {relative(e.created_at)}
            </p>
            <div className="mt-4">
              <DraftActions e={e} onChanged={reload} verified={verified.has(e.association_id)} />
            </div>
          </Card>
        ))}
      </Page>
    </>
  )
}
