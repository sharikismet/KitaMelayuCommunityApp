import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Check, ClipboardCheck, ExternalLink, MessageSquareWarning, ShieldAlert, X } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { janazahService, type Correction, type Janazah } from '@/services/janazah'
import { useAsync } from '@/hooks/useAsync'
import { formatDate, formatTime, relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { burialLine, canModerate, prayerLine, ReasonSheet } from './shared'

const FIELD_LABEL: Record<string, string> = {
  deceased_name: 'Name', age: 'Age', residential_area: 'Residential area', district: 'District', date_of_death: 'Date of death',
  family_details: 'Family details', prayer_status: 'Prayer status', prayer_date: 'Prayer date', prayer_time: 'Prayer time', prayer_note: 'Prayer note',
  mosque: 'Mosque', mosque_location: 'Mosque location', burial_status: 'Burial status', burial_date: 'Burial date', burial_time: 'Burial time',
  burial_note: 'Burial note', cemetery: 'Cemetery', cemetery_location: 'Cemetery location', additional_info: 'Additional information',
  photo_path: 'Photograph', contact_name: 'Contact name', contact_phone: 'Contact number', contact_visibility: 'Contact visibility',
}

const show = (k: string, v: unknown) => {
  if (v === null || v === undefined || v === '') return '—'
  if (k === 'photo_path') return 'New photograph'
  if (k.endsWith('_time')) return formatTime(String(v))
  if (k.endsWith('_date') || k === 'date_of_death') return formatDate(String(v), 'short')
  return String(v)
}

type Sheet = { kind: 'reject' | 'request_changes'; j: Janazah } | { kind: 'decline'; c: Correction } | null

export function Moderation() {
  const { session } = useApp()
  if (!canModerate(session)) {
    return (
      <>
        <PageHeader title="Janazah moderation" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Reviewers only" body="The moderation queue is available to moderators and verified community representatives." />
        </Page>
      </>
    )
  }
  return <Queue />
}

function Queue() {
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id
  const [tab, setTab] = useState<'submissions' | 'corrections'>('submissions')
  const [sheet, setSheet] = useState<Sheet>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [approvePhoto, setApprovePhoto] = useState<Record<string, boolean>>({})
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const { data, loading, error, reload } = useAsync(async () => {
    const [queue, corrections] = await Promise.all([janazahService.queue(), janazahService.pendingCorrections()])
    return { queue, corrections }
  })

  useEffect(() => {
    data?.queue.forEach((j) => {
      if (j.photo_path && photos[j.id] === undefined) void janazahService.photoUrl(j.photo_path).then((u) => setPhotos((p) => ({ ...p, [j.id]: u })))
    })
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  const approve = async (j: Janazah) => {
    setBusy(j.id)
    try {
      await janazahService.review(j.id, 'approve', '', !!approvePhoto[j.id])
      toast('Approved and published')
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const acceptCorrection = async (c: Correction) => {
    setBusy(c.id)
    try {
      await janazahService.reviewCorrection(c.id, true, '')
      toast(c.kind === 'cancellation' ? 'Announcement withdrawn' : 'Correction published')
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const awaiting = data?.queue.filter((j) => !j.changes_requested) ?? []
  const withFamily = data?.queue.filter((j) => j.changes_requested) ?? []

  return (
    <>
      <PageHeader title="Janazah moderation" />
      <Page className="py-6 pb-14">
        <div className="flex gap-2">
          <Chip active={tab === 'submissions'} onClick={() => setTab('submissions')}>
            Submissions{awaiting.length ? ` · ${awaiting.length}` : ''}
          </Chip>
          <Chip active={tab === 'corrections'} onClick={() => setTab('corrections')}>
            Corrections{data?.corrections.length ? ` · ${data.corrections.length}` : ''}
          </Chip>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-silver">Verify details with the family or mosque before approving. You cannot review your own submissions. Every decision is recorded.</p>

        <div className="mt-5 flex flex-col gap-4">
          {loading && [0, 1].map((i) => <Skeleton key={i} className="h-56 rounded-card" />)}
          {error && <ErrorState message={error.message} onRetry={reload} />}

          {data && tab === 'submissions' && (
            <>
              {awaiting.length === 0 && <EmptyState icon={<ClipboardCheck className="size-5" strokeWidth={1.5} />} title="Nothing awaiting review" body="New submissions will appear here." />}
              {awaiting.map((j) => {
                const own = j.submitted_by === uid
                return (
                  <Card key={j.id} className="p-5">
                    <div className="flex items-start gap-4">
                      {photos[j.id] && <img src={photos[j.id]!} alt="" className="size-16 shrink-0 rounded-full border border-gunmetal object-cover" />}
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-[1rem] font-medium">{j.deceased_name}</p>
                        <p className="mt-0.5 text-xs text-silver">
                          {[j.age ? `Aged ${j.age}` : null, j.residential_area, j.district].filter(Boolean).join(' · ')}
                        </p>
                        <p className="mt-0.5 text-xs text-silver">Died {formatDate(j.date_of_death, 'short')} · submitted {relative(j.created_at)}</p>
                      </div>
                    </div>
                    <dl className="mt-4 grid gap-1.5 border-t border-gunmetal pt-4 text-[0.8rem]">
                      <Line k="Prayer" v={`${prayerLine(j)}${j.mosque ? ` — ${j.mosque}` : ''}`} />
                      <Line k="Burial" v={`${burialLine(j)}${j.cemetery ? ` — ${j.cemetery}` : ''}`} />
                      <Line k="Consent" v={j.family_consent ? 'Family consent confirmed by submitter' : 'Missing'} />
                    </dl>
                    {j.photo_path && (
                      <label className="mt-4 flex items-center gap-3 text-sm text-silver">
                        <input type="checkbox" className="size-4 accent-[var(--km-gold)]" checked={!!approvePhoto[j.id]} onChange={(e) => setApprovePhoto((p) => ({ ...p, [j.id]: e.target.checked }))} />
                        Approve the photograph for public display
                      </label>
                    )}
                    {own ? (
                      <p className="mt-4 text-xs text-gold">This is your submission — another reviewer must approve it.</p>
                    ) : (
                      <div className="mt-5 grid grid-cols-3 gap-2">
                        <Button size="sm" loading={busy === j.id} icon={<Check className="size-3.5" />} onClick={() => approve(j)}>
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" icon={<MessageSquareWarning className="size-3.5" />} onClick={() => setSheet({ kind: 'request_changes', j })}>
                          Changes
                        </Button>
                        <Button size="sm" variant="danger" icon={<X className="size-3.5" />} onClick={() => setSheet({ kind: 'reject', j })}>
                          Reject
                        </Button>
                      </div>
                    )}
                    <Link to={`/janazah/${j.id}`} className="mt-4 inline-flex items-center gap-1 text-xs text-gold">
                      View full details <ExternalLink className="size-3" />
                    </Link>
                  </Card>
                )
              })}
              {withFamily.length > 0 && (
                <section className="mt-4">
                  <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Waiting on the family</h2>
                  <Card className="divide-y divide-gunmetal">
                    {withFamily.map((j) => (
                      <Link key={j.id} to={`/janazah/${j.id}`} className="block px-5 py-3.5">
                        <p className="text-sm">{j.deceased_name}</p>
                        <p className="text-xs text-silver">Requested: {j.moderator_note}</p>
                      </Link>
                    ))}
                  </Card>
                </section>
              )}
            </>
          )}

          {data && tab === 'corrections' && (
            <>
              {data.corrections.length === 0 && <EmptyState icon={<ClipboardCheck className="size-5" strokeWidth={1.5} />} title="No pending corrections" />}
              {data.corrections.map((c) => {
                const own = c.requested_by === uid
                return (
                  <Card key={c.id} className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[0.64rem] font-semibold uppercase tracking-[0.2em] text-gold">{c.kind === 'cancellation' ? 'Cancellation request' : 'Correction request'}</p>
                        <p className="mt-1 font-display font-medium">{c.announcement?.deceased_name}</p>
                      </div>
                      <span className="text-xs text-silver">{relative(c.created_at)}</span>
                    </div>
                    <p className="mt-3 text-sm text-silver">“{c.reason}”</p>
                    {c.kind === 'correction' && (
                      <dl className="mt-4 grid gap-2 border-t border-gunmetal pt-4 text-[0.8rem]">
                        {Object.entries(c.changes).map(([k, v]) => (
                          <div key={k}>
                            <dt className="text-[0.65rem] uppercase tracking-[0.14em] text-silver">{FIELD_LABEL[k] ?? k}</dt>
                            <dd>
                              <span className="text-silver line-through">{show(k, (c.announcement as Record<string, unknown> | undefined)?.[k])}</span>
                              <span className="mx-2 text-gold">→</span>
                              {show(k, v)}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {own ? (
                      <p className="mt-4 text-xs text-gold">You requested this — another reviewer must decide.</p>
                    ) : (
                      <div className="mt-5 grid grid-cols-2 gap-2">
                        <Button size="sm" loading={busy === c.id} icon={<Check className="size-3.5" />} onClick={() => acceptCorrection(c)}>
                          {c.kind === 'cancellation' ? 'Withdraw notice' : 'Publish'}
                        </Button>
                        <Button size="sm" variant="outline" icon={<X className="size-3.5" />} onClick={() => setSheet({ kind: 'decline', c })}>
                          Decline
                        </Button>
                      </div>
                    )}
                    <Link to={`/janazah/${c.announcement_id}`} className="mt-4 inline-flex items-center gap-1 text-xs text-gold">
                      View announcement <ExternalLink className="size-3" />
                    </Link>
                  </Card>
                )
              })}
            </>
          )}
        </div>
      </Page>

      <ReasonSheet
        open={!!sheet}
        onClose={() => setSheet(null)}
        title={sheet?.kind === 'reject' ? 'Reject submission' : sheet?.kind === 'request_changes' ? 'Request corrections' : 'Decline request'}
        description={sheet?.kind === 'request_changes' ? 'The submitter will be notified with your note and can resubmit.' : 'The submitter will be notified with your note.'}
        label="Note to the family"
        confirm={sheet?.kind === 'reject' ? 'Reject' : sheet?.kind === 'request_changes' ? 'Send request' : 'Decline'}
        tone={sheet?.kind === 'request_changes' ? 'primary' : 'danger'}
        onConfirm={async (note) => {
          if (!sheet) return
          if (sheet.kind === 'decline') await janazahService.reviewCorrection(sheet.c.id, false, note)
          else await janazahService.review(sheet.j.id, sheet.kind, note, false)
          toast('Decision recorded')
          reload()
        }}
      />
    </>
  )
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-3">
      <dt className="w-16 shrink-0 text-silver">{k}</dt>
      <dd className="min-w-0 text-pearl/90">{v}</dd>
    </div>
  )
}
