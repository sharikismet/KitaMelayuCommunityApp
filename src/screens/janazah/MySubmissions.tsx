import { Link } from 'react-router'
import { FilePlus2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { janazahService } from '@/services/janazah'
import { useAsync } from '@/hooks/useAsync'
import { formatDate, relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { StatusBadge } from './shared'

export function MySubmissions() {
  return (
    <GuestGate title="My submissions" body="Sign in to see the announcements you have submitted.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { session } = useApp()
  const uid = session?.user?.id ?? ''
  const { data, loading, error, reload } = useAsync(async () => {
    const [rows, corrections] = await Promise.all([janazahService.mine(uid), janazahService.myCorrections(uid)])
    return { rows, corrections }
  }, [uid])

  return (
    <>
      <PageHeader
        title="My submissions"
        right={
          <Link to="/janazah/new" aria-label="Submit announcement" className="grid size-10 place-items-center rounded-full text-gold hover:bg-pearl/5">
            <FilePlus2 className="size-5" />
          </Link>
        }
      />
      <Page className="flex flex-col gap-3 py-6 pb-12">
        {loading && [0, 1].map((i) => <Skeleton key={i} className="h-28 rounded-card" />)}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && data.rows.length === 0 && (
          <EmptyState
            title="No submissions yet"
            body="Announcements you submit appear here with their review status."
            action={
              <Link to="/janazah/new">
                <Button variant="outline">Submit announcement</Button>
              </Link>
            }
          />
        )}
        {data?.rows.map((j) => {
          const pending = data.corrections.filter((c) => c.announcement_id === j.id && c.status === 'pending')
          const last = data.corrections.find((c) => c.announcement_id === j.id && c.status !== 'pending')
          return (
            <Link key={j.id} to={`/janazah/${j.id}`}>
              <Card className="p-5 transition-colors hover:border-gold/30">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display font-medium">{j.deceased_name}</p>
                    <p className="mt-0.5 text-xs text-silver">
                      {j.district} · {formatDate(j.date_of_death, 'short')} · submitted {relative(j.created_at)}
                    </p>
                  </div>
                  <StatusBadge j={j} />
                </div>
                {j.moderator_note && j.status !== 'approved' && <p className="mt-3 text-sm text-silver">Reviewer’s note: {j.moderator_note}</p>}
                {pending.length > 0 && <p className="mt-3 text-xs text-gold">{pending.map((c) => (c.kind === 'cancellation' ? 'Cancellation' : 'Correction')).join(', ')} awaiting review</p>}
                {!pending.length && last && (
                  <p className="mt-3 text-xs text-silver">
                    Last {last.kind} {last.status === 'approved' ? 'approved' : 'declined'}
                    {last.review_note ? `: ${last.review_note}` : ''}
                  </p>
                )}
              </Card>
            </Link>
          )
        })}
      </Page>
    </>
  )
}
