import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { CalendarDays, Clock, Download, EyeOff, History, Landmark, MapPin, Pencil, Phone, Share2, Trash2, Undo2, UserRound, Users, XCircle } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { janazahService, type Condolence, type Janazah, type JanazahContact, type Revision } from '@/services/janazah'
import { formatDate, relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import {PublicVenueMap} from '@/components/PublicVenueMap'
import {validPosition} from '@/lib/osmMosques'
import { NotFound } from '@/screens/NotFound'
import { renderCard } from './card'
import { burialLine, canModerate, DetailRow, DUA_AR, DUA_EN, InnaLillah, INNA_LILLAH_EN, prayerLine, ReasonSheet, shareText, shareUrl, StatusBadge, VerifiedMark, whatsappUrl } from './shared'

const ACTION_LABEL: Record<string, string> = {
  submitted: 'Submitted',
  edited: 'Edited by submitter',
  approved: 'Approved and published',
  rejected: 'Not approved',
  changes_requested: 'Corrections requested',
  correction_requested: 'Correction requested',
  correction_approved: 'Correction approved',
  correction_rejected: 'Correction declined',
  corrected: 'Corrected by moderator',
  cancellation_requested: 'Cancellation requested',
  cancellation_rejected: 'Cancellation declined',
  cancelled: 'Withdrawn',
  withdrawn: 'Withdrawn by submitter',
}

export function JanazahDetail() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const toast = useToast()
  const nav = useNavigate()
  const [j, setJ] = useState<Janazah | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [error, setError] = useState<string>()
  const [photo, setPhoto] = useState<string | null>(null)
  const [contact, setContact] = useState<JanazahContact | null>(null)
  const [revisions, setRevisions] = useState<Revision[]>([])
  const [sheet, setSheet] = useState<'cancel' | null>(null)
  const [carding, setCarding] = useState(false)
  const userId = session?.user?.id
  const isOwner = !!j && !!userId && j.submitted_by === userId
  const staff = canModerate(session)

  const load = useCallback(async () => {
    setState('loading')
    try {
      const row = await janazahService.get(id)
      if (!row) return setState('missing')
      setJ(row)
      setState('ready')
      const showPhoto = row.photo_path && (row.photo_approved || row.submitted_by === userId || staff)
      setPhoto(showPhoto ? await janazahService.photoUrl(row.photo_path) : null)
      if (userId) {
        setContact(await janazahService.contact(row.id))
        if (row.submitted_by === userId || staff) setRevisions(await janazahService.revisions(row.id))
      }
    } catch (e) {
      setError((e as Error).message)
      setState('error')
    }
  }, [id, userId, staff])

  useEffect(() => {
    void load()
  }, [load])

  if (state === 'missing') return <NotFound />

  const download = async () => {
    if (!j) return
    setCarding(true)
    try {
      const approvedPhoto = j.photo_approved ? photo : null
      const blob = await renderCard(j, approvedPhoto).catch(() => renderCard(j, null))
      const slug = j.deceased_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-+|-+$/g, '').slice(0, 80) || 'announcement'
      const filename = `janazah-${slug}.png`
      const native = (window as Window & { Capacitor?: {
        getPlatform?: () => string
        Plugins?: { KitaGallery?: { savePng: (options: { filename: string; base64: string }) => Promise<{ uri: string }> } }
        registerPlugin?: (name: string) => { savePng: (options: { filename: string; base64: string }) => Promise<{ uri: string }> }
      } }).Capacitor
      if (native?.getPlatform?.() === 'android') {
        const gallery = native.Plugins?.KitaGallery ?? native.registerPlugin?.('KitaGallery')
        if (!gallery) throw new Error('Gallery saving requires an updated Android app.')
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => {
            const data = typeof reader.result === 'string' ? reader.result.split(',')[1] : null
            if (data) resolve(data)
            else reject(new Error('Could not prepare the card.'))
          }
          reader.onerror = () => reject(new Error('Could not prepare the card.'))
          reader.readAsDataURL(blob)
        })
        const saved = await gallery.savePng({ filename, base64 })
        if (!saved?.uri) throw new Error('Could not confirm the card was saved.')
        toast('Janazah card saved to Gallery · Kita Melayu')
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 30000)
        toast('Download requested. Check your browser downloads.')
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the Janazah card. Please try again.')
    } finally {
      setCarding(false)
    }
  }

  const share = async () => {
    if (!j) return
    if (navigator.share) {
      try {
        await navigator.share({ title: `Janazah · ${j.deceased_name}`, text: shareText(j), url: shareUrl(j.id) })
        return
      } catch {
        /* user dismissed */
        return
      }
    }
    await navigator.clipboard.writeText(shareText(j))
    toast('Announcement copied')
  }

  const cancel = async (reason: string) => {
    if (!j) return
    const r = await janazahService.cancel(j.id, reason)
    toast(r === 'requested' ? 'Cancellation sent for review' : 'Announcement withdrawn')
    if (r === 'cancelled' && !staff) nav('/janazah/mine', { replace: true })
    else void load()
  }

  return (
    <>
      <PageHeader title="Janazah" />
      <Page className="pb-14 pt-6">
        {state === 'loading' && (
          <div className="space-y-4">
            <Skeleton className="h-40 rounded-card" />
            <Skeleton className="h-56 rounded-card" />
          </div>
        )}
        {state === 'error' && <ErrorState message={error} onRetry={load} />}
        {state === 'ready' && j && (
          <div className="flex flex-col gap-6">
            {j.status !== 'approved' && (
              <Card className={j.changes_requested || j.status === 'rejected' ? 'border-red-400/30 p-5' : 'p-5'}>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium">{isOwner ? 'Your submission' : 'Submission'}</p>
                  <StatusBadge j={j} />
                </div>
                <p className="mt-2 text-sm leading-relaxed text-silver">
                  {j.status === 'pending' && !j.changes_requested && 'Only you and community reviewers can see this until it is verified and published.'}
                  {j.changes_requested && `Reviewer’s note: ${j.moderator_note ?? ''}`}
                  {j.status === 'rejected' && `Reviewer’s note: ${j.moderator_note ?? 'Not approved.'}`}
                  {j.status === 'cancelled' && `Withdrawn${j.cancel_reason ? `: ${j.cancel_reason}` : '.'}`}
                </p>
                {isOwner && j.status === 'pending' && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link to={`/janazah/${j.id}/edit`}>
                      <Button size="sm" icon={<Pencil className="size-3.5" />}>
                        {j.changes_requested ? 'Make corrections' : 'Edit submission'}
                      </Button>
                    </Link>
                    <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<Undo2 className="size-3.5" />} onClick={() => setSheet('cancel')}>
                      Withdraw
                    </Button>
                  </div>
                )}
                {staff && !isOwner && j.status === 'pending' && (
                  <Link to="/janazah/moderation" className="mt-4 inline-block">
                    <Button size="sm" variant="outline">
                      Review in moderation queue
                    </Button>
                  </Link>
                )}
              </Card>
            )}

            <Card gold className="px-6 py-8 text-center">
              <InnaLillah size="lg" />
              <p className="mt-1 text-xs text-silver">{INNA_LILLAH_EN}</p>
              {photo && (
                <div className="relative mx-auto mt-7 size-32">
                  <img src={photo} alt={`Photograph of ${j.deceased_name}`} className="size-full rounded-full border border-gold/50 object-cover" />
                  {!j.photo_approved && (
                    <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-pill bg-graphite px-2.5 py-1 text-[0.58rem] uppercase tracking-[0.14em] text-silver">
                      Not yet approved
                    </span>
                  )}
                </div>
              )}
              <h1 className="mt-7 font-display text-[1.7rem] font-semibold leading-tight">{j.deceased_name}</h1>
              <p className="mt-2 text-sm text-silver">{[j.age ? `Aged ${j.age}` : null, j.residential_area, j.district].filter(Boolean).join(' · ')}</p>
              <p className="mt-1 text-sm text-silver">Returned to Allah on {formatDate(j.date_of_death)}</p>
              <VerifiedMark j={j} className="mt-5 justify-center" />
              {j.status === 'approved' && j.verified_role === 'verified_rep' && <p className="mt-1 text-[0.65rem] text-silver">by a verified community representative</p>}
            </Card>

            <Card className="divide-y divide-gunmetal">
              <DetailRow icon={<Clock className="size-4" strokeWidth={1.6} />} label="Janazah prayer">
                {prayerLine(j)}
              </DetailRow>
              {(j.mosque || j.mosque_location || (j.mosque_latitude!=null&&j.mosque_longitude!=null)) && (
                <DetailRow
                  icon={<Landmark className="size-4" strokeWidth={1.6} />}
                  label="Mosque"
                >
                  {j.mosque}
                  {j.mosque_location && <span className="block text-xs text-silver">{j.mosque_location}</span>}
                  <PublicVenueMap position={validPosition(j.mosque_latitude,j.mosque_longitude)} place={[j.mosque,j.mosque_location,'Sri Lanka'].filter(Boolean).join(', ')} mapUrl={j.mosque_location}/>
                </DetailRow>
              )}
              <DetailRow icon={<CalendarDays className="size-4" strokeWidth={1.6} />} label="Burial">
                {burialLine(j)}
              </DetailRow>
              {(j.cemetery || j.cemetery_location || (j.cemetery_latitude!=null&&j.cemetery_longitude!=null)) && (
                <DetailRow
                  icon={<MapPin className="size-4" strokeWidth={1.6} />}
                  label="Cemetery"
                >
                  {j.cemetery}
                  {j.cemetery_location && <span className="block text-xs text-silver">{j.cemetery_location}</span>}
                  <PublicVenueMap position={validPosition(j.cemetery_latitude,j.cemetery_longitude)} place={[j.cemetery,j.cemetery_location,'Sri Lanka'].filter(Boolean).join(', ')} mapUrl={j.cemetery_location}/>
                </DetailRow>
              )}
              {j.family_details && (
                <DetailRow icon={<Users className="size-4" strokeWidth={1.6} />} label="Family">
                  <span className="whitespace-pre-line">{j.family_details}</span>
                </DetailRow>
              )}
              {j.additional_info && (
                <DetailRow icon={<UserRound className="size-4" strokeWidth={1.6} />} label="Additional information">
                  <span className="whitespace-pre-line">{j.additional_info}</span>
                </DetailRow>
              )}
              <DetailRow icon={<Phone className="size-4" strokeWidth={1.6} />} label="Family contact">
                {contact?.contact_phone || contact?.contact_name ? (
                  <>
                    {contact.contact_name}
                    {contact.contact_phone && (
                      <a href={`tel:${contact.contact_phone.replace(/[^\d+]/g, '')}`} className="block text-gold">
                        {contact.contact_phone}
                      </a>
                    )}
                    {contact.visibility === 'staff' && <span className="block text-xs text-silver">Visible to reviewers only</span>}
                  </>
                ) : session?.kind === 'user' ? (
                  <span className="text-silver">Not shared by the family</span>
                ) : (
                  <Link to="/auth/login" className="text-gold">
                    Sign in to view family contact
                  </Link>
                )}
              </DetailRow>
            </Card>

            {j.status === 'approved' && (
              <div className="grid grid-cols-3 gap-2">
                <a href={whatsappUrl(j)} target="_blank" rel="noreferrer">
                  <Button size="sm" block variant="outline" icon={<WhatsAppIcon />}>
                    WhatsApp
                  </Button>
                </a>
                <Button size="sm" variant="outline" loading={carding} icon={<Download className="size-3.5" />} onClick={download}>
                  {carding ? 'Saving…' : 'Save card'}
                </Button>
                <Button size="sm" variant="outline" icon={<Share2 className="size-3.5" />} onClick={share}>
                  Share
                </Button>
              </div>
            )}

            {j.status === 'approved' && (isOwner || staff) && (
              <div className="flex flex-wrap gap-2">
                <Link to={`/janazah/${j.id}/correct`}>
                  <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<Pencil className="size-3.5" />}>
                    {staff && !isOwner ? 'Correct details' : 'Request a correction'}
                  </Button>
                </Link>
                <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<XCircle className="size-3.5" />} onClick={() => setSheet('cancel')}>
                  {staff ? 'Withdraw announcement' : 'Request cancellation'}
                </Button>
              </div>
            )}

            {j.status === 'approved' && <Condolences j={j} />}

            {revisions.length > 0 && (
              <section>
                <h2 className="mb-3 flex items-center gap-2 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">
                  <History className="size-3.5" /> History
                </h2>
                <Card className="divide-y divide-gunmetal">
                  {revisions.map((r) => (
                    <div key={r.id} className="px-5 py-3">
                      <div className="flex justify-between gap-3 text-[0.85rem]">
                        <span>{ACTION_LABEL[r.action] ?? r.action}</span>
                        <span className="shrink-0 text-xs text-silver">{relative(r.created_at)}</span>
                      </div>
                      {r.note && <p className="mt-0.5 text-xs text-silver">{r.note}</p>}
                    </div>
                  ))}
                </Card>
              </section>
            )}
          </div>
        )}
      </Page>

      {j && (
        <ReasonSheet
          open={sheet === 'cancel'}
          onClose={() => setSheet(null)}
          title={j.status === 'pending' ? 'Withdraw submission' : staff ? 'Withdraw announcement' : 'Request cancellation'}
          description={
            j.status === 'pending'
              ? 'Your submission will be withdrawn and will not be published.'
              : staff
                ? 'The announcement will be removed from public view immediately. The family will be notified and this action is recorded.'
                : 'A reviewer will confirm before the announcement is removed from public view.'
          }
          confirm={j.status === 'pending' || staff ? 'Withdraw' : 'Send request'}
          tone="danger"
          onConfirm={cancel}
        />
      )}
    </>
  )
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.5-.3Z" />
    </svg>
  )
}

function Condolences({ j }: { j: Janazah }) {
  const { session } = useApp()
  const toast = useToast()
  const userId = session?.user?.id
  const staff = canModerate(session)
  const [items, setItems] = useState<Condolence[] | null>(null)
  const [error, setError] = useState<string>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<'dua' | 'condolence' | null>(null)

  const load = useCallback(() => {
    janazahService
      .condolences(j.id)
      .then(setItems)
      .catch((e: Error) => setError(e.message))
  }, [j.id])
  useEffect(load, [load])

  const duas = items?.filter((c) => c.kind === 'dua') ?? []
  const messages = items?.filter((c) => c.kind === 'condolence') ?? []
  const madeDua = !!userId && duas.some((d) => d.author_id === userId)

  const add = async (kind: 'dua' | 'condolence', e?: FormEvent) => {
    e?.preventDefault()
    if (kind === 'condolence' && !message.trim()) return
    setBusy(kind)
    try {
      const row = await janazahService.addCondolence(j.id, kind, kind === 'dua' ? null : message.trim().slice(0, 1000))
      setItems((prev) => [row, ...(prev ?? [])])
      if (kind === 'condolence') setMessage('')
      toast(kind === 'dua' ? 'May Allah accept your dua' : 'Condolence shared with the family')
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (c: Condolence) => {
    try {
      if (c.author_id === userId) await janazahService.deleteCondolence(c.id)
      else await janazahService.hideCondolence(c.id)
      setItems((prev) => prev?.filter((x) => x.id !== c.id) ?? null)
      toast(c.author_id === userId ? 'Removed' : 'Hidden from public view')
    } catch (err) {
      toast((err as Error).message)
    }
  }

  return (
    <section>
      <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Condolences & duas</h2>
      <Card className="p-5 text-center">
        <p lang="ar" dir="rtl" className="font-arabic text-xl leading-loose text-platinum">
          {DUA_AR}
        </p>
        <p className="text-xs text-silver">{DUA_EN}</p>
        <p className="mt-4 text-sm text-pearl">
          {duas.length} {duas.length === 1 ? 'member has' : 'members have'} made dua
        </p>
        {session?.kind === 'user' ? (
          <Button size="sm" variant={madeDua ? 'ghost' : 'outline'} className="mt-4" disabled={madeDua} loading={busy === 'dua'} onClick={() => add('dua')}>
            {madeDua ? 'You made dua' : 'I made dua'}
          </Button>
        ) : (
          <Link to="/auth/login" className="mt-4 inline-block text-sm text-gold">
            Sign in to share condolences
          </Link>
        )}
      </Card>

      {session?.kind === 'user' && (
        <form onSubmit={(e) => add('condolence', e)} className="mt-4 flex flex-col gap-3">
          <TextArea label="Write a condolence" value={message} onChange={setMessage} rows={3} placeholder="May Allah grant them Jannatul Firdaus and give the family patience." />
          <Button type="submit" size="sm" className="self-end" disabled={!message.trim()} loading={busy === 'condolence'}>
            Share condolence
          </Button>
        </form>
      )}

      <div className="mt-4 flex flex-col gap-3">
        {error && <ErrorState message={error} onRetry={load} />}
        {items === null && !error && <Skeleton className="h-20 rounded-card" />}
        {items && messages.length === 0 && <EmptyState title="No condolences yet" body="Words of comfort shared here are seen by the family and community." />}
        {messages.map((c) => (
          <Card key={c.id} className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[0.85rem] font-medium">{c.author_name}</p>
                <p className="text-[0.68rem] text-silver">{relative(c.created_at)}</p>
              </div>
              {(c.author_id === userId || staff) && (
                <button onClick={() => remove(c)} aria-label={c.author_id === userId ? 'Delete condolence' : 'Hide condolence'} className="grid size-8 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
                  {c.author_id === userId ? <Trash2 className="size-3.5" /> : <EyeOff className="size-3.5" />}
                </button>
              )}
            </div>
            <p className="mt-2 whitespace-pre-line text-[0.9rem] leading-relaxed text-pearl/90">{c.message}</p>
          </Card>
        ))}
      </div>
    </section>
  )
}
