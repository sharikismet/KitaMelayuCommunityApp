import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { CalendarPlus, CheckCircle2, Download, Navigation } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { eventService, type KitaEvent, type Registration } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { buildIcs, downloadFile } from '@/lib/ics'
import { formatRange, formatTime, formatDate } from '@/lib/colombo'
import { drawQr, formatTicket, ticketPayload } from '@/lib/qr'
import { GuestGate } from '@/components/GuestGate'
import { Logo } from '@/components/brand/Logo'
import { Songket } from '@/components/brand/Songket'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { QrCode } from '@/components/ui/QrCode'
import { useToast } from '@/components/ui/Toast'
import { mapsUrl } from '@/screens/janazah/shared'
import { eventUrl } from './shared'

export function EventTicket() {
  return (
    <GuestGate title="Your ticket" body="Sign in to view your event tickets.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id ?? ''
  const name = session?.user?.name ?? ''
  const [busy, setBusy] = useState(false)
  const { data, loading, error, reload } = useAsync(async () => {
    const [event, reg] = await Promise.all([eventService.get(id), eventService.myRegistration(id, uid)])
    return { event, reg }
  }, [id, uid])

  const download = async (e: KitaEvent, r: Registration) => {
    setBusy(true)
    try {
      downloadFile(`kita-ticket-${e.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`, await renderTicket(e, r, name), 'image/png')
      toast('Ticket downloaded')
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Ticket" />
      <Page className="py-6 pb-14">
        {loading && <Skeleton className="mx-auto h-[34rem] max-w-sm rounded-sheet" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && (!data.event || !data.reg || data.reg.status !== 'confirmed' || !data.reg.ticket_code) && (
          <EmptyState
            title={data.reg?.status === 'waitlisted' ? 'You are on the waiting list' : 'No ticket for this event'}
            body={data.reg?.status === 'waitlisted' ? 'Your ticket will appear here if a place opens — we will notify you.' : 'Register for the event to receive a ticket.'}
            action={
              <Link to={`/events/${id}`}>
                <Button variant="outline">View event</Button>
              </Link>
            }
          />
        )}
        {data?.event && data.reg?.status === 'confirmed' && data.reg.ticket_code && (
          <div className="mx-auto max-w-sm">
            <div className="relative overflow-hidden rounded-sheet border hairline-gold bg-gradient-to-b from-graphite to-obsidian shadow-gold">
              <Songket opacity={0.05} className="[mask-image:linear-gradient(to_bottom,black,transparent_45%)]" />
              <div className="relative px-6 pb-6 pt-7 text-center">
                <div className="flex items-center justify-center gap-2">
                  <Logo size={22} />
                  <span className="font-brand text-[0.7rem] tracking-[0.3em] text-pearl">KITA MELAYU</span>
                </div>
                <p className="mt-5 text-[0.6rem] font-semibold uppercase tracking-[0.26em] text-gold">Entry ticket</p>
                <h1 className="mt-2 text-xl font-semibold leading-snug">{data.event.title}</h1>
                <p className="mt-2 text-sm text-silver">{formatRange(data.event.starts_at, data.event.end_at)}</p>
                <p className="text-sm text-silver">{[data.event.venue, data.event.district].filter(Boolean).join(', ')}</p>
              </div>
              <div className="relative flex items-center">
                <span className="absolute -left-3 size-6 rounded-full bg-obsidian" />
                <span className="mx-5 h-px flex-1 border-t border-dashed border-gold/30" />
                <span className="absolute -right-3 size-6 rounded-full bg-obsidian" />
              </div>
              <div className="relative flex flex-col items-center px-6 pb-7 pt-6">
                {data.event.status === 'approved' && data.event.association && data.event.association.status !== 'approved' && (
                  <p className="mb-4 rounded-2xl border border-amber-400/30 px-4 py-2.5 text-center text-xs text-silver">The organising body is temporarily not verified on Kita Melayu. Your registration is kept — please check with the organisers before attending.</p>
                )}
                {data.event.status === 'cancelled' || data.event.status === 'rejected' ? (
                  <p className="py-16 text-center text-sm text-red-300 light:text-red-700">{data.event.status === 'cancelled' ? 'This event has been cancelled.' : 'This event was removed by Kita Melayu.'} The ticket is no longer valid.</p>
                ) : data.reg.checked_in_at ? (
                  <div className="flex flex-col items-center py-10 text-center">
                    <CheckCircle2 className="size-12 text-gold" strokeWidth={1.2} />
                    <p className="mt-4 text-sm">Checked in</p>
                    <p className="text-xs text-silver">
                      {formatDate(data.reg.checked_in_at, 'short')}, {formatTime(data.reg.checked_in_at)}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#F5F5F5] p-2">
                    <QrCode value={ticketPayload(data.reg.ticket_code)} size={208} />
                  </div>
                )}
                <p className="mt-5 font-display text-lg tracking-[0.18em] text-pearl">{formatTicket(data.reg.ticket_code)}</p>
                <p className="mt-1 text-xs text-silver">{name}</p>
                <p className="mt-4 text-center text-[0.68rem] leading-relaxed text-silver">Show this code at the entrance. It is valid for one check-in and contains no personal details.</p>
              </div>
            </div>
            <div className="mt-6 grid grid-cols-3 gap-2">
              <Button size="sm" variant="outline" loading={busy} icon={<Download className="size-3.5" />} onClick={() => download(data.event!, data.reg!)}>
                Save
              </Button>
              <Button size="sm" variant="outline" icon={<CalendarPlus className="size-3.5" />} onClick={() => downloadFile('kita-event.ics', buildIcs({ ...data.event!, url: eventUrl(id) }))}>
                Calendar
              </Button>
              <a href={data.event.maps_url ?? mapsUrl([data.event.venue, data.event.district].filter(Boolean).join(', '))} target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline" block icon={<Navigation className="size-3.5" />}>
                  Directions
                </Button>
              </a>
            </div>
          </div>
        )}
      </Page>
    </>
  )
}

async function renderTicket(e: KitaEvent, r: Registration, name: string): Promise<Blob> {
  await Promise.all([document.fonts.load('600 40px "Plus Jakarta Sans"'), document.fonts.load('600 24px Cinzel'), document.fonts.load('400 26px Inter')]).catch(() => {})
  const W = 900
  const H = 1500
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#080808'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = 'rgba(201,170,115,0.5)'
  ctx.lineWidth = 2
  ctx.strokeRect(40, 40, W - 80, H - 80)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#C9AA73'
  ctx.font = '600 26px Cinzel'
  ctx.letterSpacing = '8px'
  ctx.fillText('KITA MELAYU', W / 2, 130)
  ctx.font = '600 20px Cinzel'
  ctx.fillText('ENTRY TICKET', W / 2, 180)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = '#F5F5F5'
  ctx.font = '600 44px "Plus Jakarta Sans"'
  let y = 270
  const words = e.title.split(' ')
  let line = ''
  for (const w of words) {
    if (ctx.measureText(`${line} ${w}`).width > W - 180 && line) {
      ctx.fillText(line, W / 2, y)
      y += 56
      line = w
    } else line = line ? `${line} ${w}` : w
  }
  ctx.fillText(line, W / 2, y)
  ctx.fillStyle = '#969696'
  ctx.font = '400 26px Inter'
  y += 60
  ctx.fillText(`${formatRange(e.starts_at, e.end_at)} (Sri Lanka time)`, W / 2, y)
  y += 40
  ctx.fillText([e.venue, e.district].filter(Boolean).join(', '), W / 2, y)
  const qrSize = 480
  drawQr(ctx, ticketPayload(r.ticket_code!), (W - qrSize) / 2, y + 60, qrSize)
  y += 60 + qrSize + 80
  ctx.fillStyle = '#F5F5F5'
  ctx.font = '600 40px "Plus Jakarta Sans"'
  ctx.letterSpacing = '6px'
  ctx.fillText(formatTicket(r.ticket_code!), W / 2, y)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = '#969696'
  ctx.font = '400 26px Inter'
  ctx.fillText(name, W / 2, y + 50)
  ctx.fillStyle = '#C9AA73'
  ctx.font = '400 20px Inter'
  ctx.fillText('Uniting all Sri Lankan Malays · Valid for one check-in', W / 2, H - 90)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not create the ticket image.'))), 'image/png'))
}
