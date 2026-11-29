import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Bookmark, CalendarPlus, Clock, ExternalLink, Mail, MapPin, Navigation, Pencil, Phone, Settings2, Share2, ShieldAlert, Star, Ticket, Users, XCircle } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { eventService, categoryLabel, type KitaEvent, type Registration } from '@/services/events'
import { associationService, canOrganize } from '@/services/associations'
import { useMedia } from '@/hooks/useMedia'
import { buildIcs, downloadFile } from '@/lib/ics'
import { formatRange } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton, Verified } from '@/components/ui/primitives'
import { DetailRow, ReasonSheet } from '@/components/ui/FormBits'
import { useToast } from '@/components/ui/Toast'
import { NotFound } from '@/screens/NotFound'
import { mapsUrl } from '@/screens/janazah/shared'
import { cn } from '@/lib/asset'
import { EventCover, eventUrl, spotsLabel } from './shared'
import { Gallery } from './Gallery'
import { DraftActions } from './DraftActions'

export function EventDetail() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id
  const staff = !!session?.user?.roles.some((r) => r === 'moderator' || r === 'admin')
  const [e, setE] = useState<KitaEvent | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [error, setError] = useState<string>()
  const [reg, setReg] = useState<Registration | null>(null)
  const [saved, setSaved] = useState(false)
  const [organizer, setOrganizer] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'cancel' | 'remove' | null>(null)
  const covers = useMedia([e?.cover_path])

  const load = useCallback(async () => {
    try {
      const row = await eventService.get(id)
      if (!row) return setState('missing')
      setE(row)
      setState('ready')
      if (uid) {
        const [r, s, m] = await Promise.all([eventService.myRegistration(id, uid), eventService.isSaved(id, uid), associationService.membership(row.association_id, uid)])
        setReg(r)
        setSaved(s)
        setOrganizer(m?.status === 'active' && canOrganize(m.role))
      }
    } catch (err) {
      setError((err as Error).message)
      setState('error')
    }
  }, [id, uid])
  useEffect(() => {
    void load()
  }, [load])

  if (state === 'missing') return <NotFound />

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const register = () =>
    act('register', async () => {
      const r = await eventService.register(id)
      toast(r.includes('confirmed') ? 'You are registered — your ticket is ready' : 'You are on the waiting list')
      await load()
    })
  const unregister = () =>
    act('unregister', async () => {
      await eventService.cancelRegistration(id)
      toast(reg?.status === 'waitlisted' ? 'Removed from the waiting list' : 'Registration cancelled')
      await load()
    })
  const toggleSave = () =>
    act('save', async () => {
      await eventService.setSaved(id, uid!, !saved)
      setSaved(!saved)
      toast(saved ? 'Removed from saved events' : 'Event saved')
    })
  const feature = () =>
    act('feature', async () => {
      await eventService.setFeatured(id, !e!.featured)
      toast(e!.featured ? 'Removed from featured' : 'Featured on Kita Events')
      await load()
    })
  const share = async () => {
    if (!e) return
    const text = `${e.title}\n${formatRange(e.starts_at, e.end_at)} (Sri Lanka time)\n${[e.venue, e.district].filter(Boolean).join(', ')}`
    if (navigator.share) return navigator.share({ title: e.title, text, url: eventUrl(e.id) }).catch(() => {})
    await navigator.clipboard.writeText(`${text}\n${eventUrl(e.id)}`)
    toast('Event link copied')
  }
  const ics = () => e && downloadFile(`${e.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.ics`, buildIcs({ ...e, url: eventUrl(e.id) }))

  const now = Date.now()
  const started = e ? new Date(e.starts_at).getTime() <= now : false
  const closed = e ? now > new Date(e.registration_deadline ?? e.starts_at).getTime() : true
  const full = !!e?.capacity && e.confirmed_count >= e.capacity
  const active = reg && reg.status !== 'cancelled'
  // Events of suspended or revoked organisations stay readable for registrants but take no new registrations.
  const orgOk = (e?.association?.status ?? 'approved') === 'approved'

  return (
    <>
      <PageHeader
        title={e?.title ?? 'Event'}
        right={
          session?.kind === 'user' && e?.status === 'approved' ? (
            <button onClick={toggleSave} aria-label={saved ? 'Remove from saved' : 'Save event'} aria-pressed={saved} className={cn('grid size-10 place-items-center rounded-full hover:bg-pearl/5', saved ? 'text-gold' : 'text-silver')}>
              <Bookmark className={cn('size-[1.1rem]', saved && 'fill-gold')} />
            </button>
          ) : undefined
        }
      />
      {state === 'loading' && (
        <Page className="space-y-4 py-6">
          <Skeleton className="aspect-[16/9] rounded-card" />
          <Skeleton className="h-48 rounded-card" />
        </Page>
      )}
      {state === 'error' && (
        <Page className="py-6">
          <ErrorState message={error} onRetry={load} />
        </Page>
      )}
      {state === 'ready' && e && (
        <Page className="flex flex-col gap-6 py-6 pb-14">
          {e.status === 'pending' && (
            <Card gold className="p-5">
              <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">Draft preview</p>
              <p className="mt-1.5 text-sm text-silver">This is how your event will look once published. Only your organisation’s owner, president and event organisers can see it.</p>
              {organizer && (
                <div className="mt-4">
                  <DraftActions e={e} preview={false} verified={orgOk} onChanged={() => void load()} />
                </div>
              )}
            </Card>
          )}
          {(e.status === 'rejected' || e.status === 'cancelled') && (
            <Card className="border-red-400/30 p-5">
              <p className="text-sm font-medium">{e.status === 'rejected' ? (e.removed_by_platform ? 'Removed by Kita Melayu' : 'This event is unavailable') : 'This event has been cancelled'}</p>
              <p className="mt-1 text-sm text-silver">{e.status === 'rejected' ? (e.moderator_note ?? '') : (e.cancel_reason ?? '')}</p>
            </Card>
          )}
          {e.status === 'approved' && !orgOk && (
            <Card className="border-amber-400/30 p-5">
              <p className="text-sm font-medium">Temporarily unavailable</p>
              <p className="mt-1 text-sm text-silver">The organising body is currently not verified on Kita Melayu, so this event is hidden and new registrations are paused. If you are registered, your ticket remains available here.</p>
            </Card>
          )}

          <div className="overflow-hidden rounded-card border border-gunmetal">
            <EventCover e={e} url={covers[e.cover_path ?? '']} rounded="" className="aspect-[16/9]" />
            <div className="bg-carbon p-6">
              <p className="text-[0.64rem] font-semibold uppercase tracking-[0.2em] text-gold">
                {categoryLabel(e.category)}
                {e.visibility === 'members' && ' · Members only'}
                {e.featured && ' · Featured'}
              </p>
              <h1 className="mt-2 text-[1.6rem] font-semibold leading-tight">{e.title}</h1>
              {e.association && (
                <Link to={`/associations/${e.association.id}`} className="mt-3 inline-flex items-center gap-1.5 text-sm text-silver hover:text-pearl">
                  Organised by <span className="text-pearl">{e.association.name}</span> {e.association.verified && <Verified className="size-3.5" />}
                </Link>
              )}
            </div>
          </div>

          <Card className="divide-y divide-gunmetal">
            <DetailRow icon={<Clock className="size-4" strokeWidth={1.6} />} label="When (Sri Lanka time)">
              {formatRange(e.starts_at, e.end_at)}
            </DetailRow>
            <DetailRow
              icon={<MapPin className="size-4" strokeWidth={1.6} />}
              label="Where"
              action={
                (e.maps_url || e.venue) && (
                  <a href={e.maps_url ?? mapsUrl([e.venue, e.district].filter(Boolean).join(', '))} target="_blank" rel="noreferrer" aria-label="Directions" className="grid size-10 shrink-0 place-items-center rounded-full border border-gunmetal text-gold hover:border-gold/50">
                    <Navigation className="size-4" />
                  </a>
                )
              }
            >
              {[e.venue, e.district].filter(Boolean).join(', ') || 'To be announced'}
            </DetailRow>
            <DetailRow icon={<Users className="size-4" strokeWidth={1.6} />} label="Attendance">
              {spotsLabel(e)}
              {e.registration_mode === 'rsvp' && e.registration_deadline && <span className="block text-xs text-silver">Registration closes {formatRange(e.registration_deadline)}</span>}
            </DetailRow>
            {(e.contact_name || e.contact_phone || e.contact_email) && (
              <DetailRow icon={<Phone className="size-4" strokeWidth={1.6} />} label="Organiser contact">
                {e.contact_name}
                {e.contact_phone && (
                  <a href={`tel:${e.contact_phone.replace(/[^\d+]/g, '')}`} className="block text-gold">
                    {e.contact_phone}
                  </a>
                )}
                {e.contact_email && (
                  <a href={`mailto:${e.contact_email}`} className="flex items-center gap-1 text-gold">
                    <Mail className="size-3" /> {e.contact_email}
                  </a>
                )}
              </DetailRow>
            )}
          </Card>

          {e.status === 'approved' && !started && (
            <Card gold className="p-5">
              {e.registration_mode === 'rsvp' && (
                <>
                  {!session || session.kind === 'guest' ? (
                    <Link to="/auth/login">
                      <Button block>Sign in to register</Button>
                    </Link>
                  ) : active ? (
                    <div className="flex flex-col gap-3">
                      <p className="text-center text-sm">
                        {reg!.status === 'confirmed' ? 'You are registered for this event.' : 'You are on the waiting list. We will notify you if a place opens.'}
                      </p>
                      {reg!.status === 'confirmed' && (
                        <Link to={`/events/${e.id}/ticket`}>
                          <Button block icon={<Ticket className="size-4" />}>
                            View my ticket
                          </Button>
                        </Link>
                      )}
                      <Button variant="ghost" className="border border-gunmetal" block loading={busy === 'unregister'} onClick={unregister}>
                        {reg!.status === 'confirmed' ? 'Cancel registration' : 'Leave waiting list'}
                      </Button>
                    </div>
                  ) : !orgOk ? (
                    <p className="text-center text-sm text-silver">New registrations are paused.</p>
                  ) : closed ? (
                    <p className="text-center text-sm text-silver">Registration has closed.</p>
                  ) : (
                    <Button block loading={busy === 'register'} onClick={register}>
                      {full ? 'Join the waiting list' : 'Register — free'}
                    </Button>
                  )}
                </>
              )}
              {e.registration_mode === 'external' && e.external_url && (
                <>
                  <a href={e.external_url} target="_blank" rel="noreferrer noopener">
                    <Button block icon={<ExternalLink className="size-4" />}>
                      Tickets & registration
                    </Button>
                  </a>
                  <p className="mt-3 text-center text-xs text-silver">Tickets are handled by the organiser on an external site. Kita Melayu does not process payments.</p>
                </>
              )}
              {e.registration_mode === 'open' && <p className="text-center text-sm text-silver">No registration required — all are welcome.</p>}
            </Card>
          )}
          {e.status === 'approved' && started && active && reg?.status === 'confirmed' && (
            <Link to={`/events/${e.id}/ticket`}>
              <Button block variant="outline" icon={<Ticket className="size-4" />}>
                {reg.checked_in_at ? 'You attended this event' : 'View my ticket'}
              </Button>
            </Link>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="outline" icon={<CalendarPlus className="size-3.5" />} onClick={ics}>
              Add to calendar
            </Button>
            <Button size="sm" variant="outline" icon={<Share2 className="size-3.5" />} onClick={share}>
              Share
            </Button>
          </div>

          {e.description && (
            <section>
              <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">About this event</h2>
              <p className="whitespace-pre-line text-[0.95rem] leading-relaxed text-pearl/90">{e.description}</p>
            </section>
          )}

          {organizer && e.status !== 'pending' && (
            <section>
              <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Organiser tools</h2>
              <div className="flex flex-wrap gap-2">
                {e.status !== 'rejected' && (
                  <Link to={`/events/${e.id}/manage`}>
                    <Button size="sm" icon={<Settings2 className="size-3.5" />}>
                      Attendance & check-in
                    </Button>
                  </Link>
                )}
                {e.status === 'approved' && (
                  <Link to={`/events/${e.id}/edit`}>
                    <Button size="sm" variant="outline" icon={<Pencil className="size-3.5" />}>
                      Edit
                    </Button>
                  </Link>
                )}
                {e.status === 'approved' && (
                  <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<XCircle className="size-3.5" />} onClick={() => setSheet('cancel')}>
                    Cancel event
                  </Button>
                )}
              </div>
            </section>
          )}

          {staff && e.status === 'approved' && (
            <section className="rounded-card border border-dashed border-gunmetal p-5">
              <h2 className="flex items-center gap-2 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">
                <ShieldAlert className="size-3.5" /> Platform safety
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-silver">Organisations publish their own events. Remove an event only for safety, legal or policy reasons — the action is recorded in the audit log and the organisers are notified.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" loading={busy === 'feature'} icon={<Star className={cn('size-3.5', e.featured && 'fill-gold')} />} onClick={feature}>
                  {e.featured ? 'Unfeature' : 'Feature'}
                </Button>
                <Button size="sm" variant="ghost" className="border border-red-400/30 text-red-300 light:text-red-700" icon={<ShieldAlert className="size-3.5" />} onClick={() => setSheet('remove')}>
                  Remove for safety
                </Button>
              </div>
            </section>
          )}

          {e.status !== 'pending' && <Gallery kind="event" ownerId={e.id} canEdit={organizer && orgOk && e.status !== 'rejected'} title={started ? 'Gallery' : 'Photos'} />}
        </Page>
      )}

      <ReasonSheet
        open={sheet === 'cancel'}
        onClose={() => setSheet(null)}
        title="Cancel event"
        description="Everyone registered or on the waiting list will be notified. This cannot be undone."
        confirm="Cancel event"
        tone="danger"
        onConfirm={async (reason) => {
          await eventService.cancel(id, reason)
          toast('Event cancelled')
          await load()
        }}
      />
      <ReasonSheet
        open={sheet === 'remove'}
        onClose={() => setSheet(null)}
        title="Remove for safety"
        description="Use only for safety, legal or policy violations. Registrants and organisers are notified and the action is audited. Minimum 10 characters."
        confirm="Remove event"
        tone="danger"
        onConfirm={async (reason) => {
          await eventService.platformRemove(id, reason)
          toast('Event removed')
          await load()
        }}
      />
    </>
  )
}
