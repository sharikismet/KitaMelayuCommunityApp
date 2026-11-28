import { Link } from 'react-router'
import { BookOpen, CalendarDays, GraduationCap, HandHeart, MapPin, Moon, PartyPopper, Trophy, Users, type LucideIcon } from 'lucide-react'
import type { EventCategory, KitaEvent } from '@/services/events'
import { categoryLabel } from '@/services/events'
import { dayBadge, formatRange } from '@/lib/colombo'
import { Songket } from '@/components/brand/Songket'
import { Card, Verified } from '@/components/ui/primitives'
import { cn } from '@/lib/asset'

export const CATEGORY_ICON: Record<EventCategory, LucideIcon> = {
  cultural: PartyPopper,
  sports: Trophy,
  religious: Moon,
  charity: HandHeart,
  youth: Users,
  social: CalendarDays,
  education: GraduationCap,
  meeting: BookOpen,
}

export const eventUrl = (id: string) => `${window.location.origin}${window.location.pathname}#/events/${id}`

export function spotsLabel(e: KitaEvent) {
  if (e.registration_mode !== 'rsvp') return e.registration_mode === 'external' ? 'External tickets' : 'Open to all'
  if (!e.capacity) return `${e.confirmed_count} attending`
  const left = e.capacity - e.confirmed_count
  return left > 0 ? `${left} of ${e.capacity} places left` : e.waitlist_count ? `Full · ${e.waitlist_count} waiting` : 'Full · waiting list open'
}

export function EventCover({ e, url, className, rounded = 'rounded-t-card' }: { e: KitaEvent; url?: string; className?: string; rounded?: string }) {
  const Icon = CATEGORY_ICON[e.category] ?? CalendarDays
  return (
    <div className={cn('relative overflow-hidden bg-gradient-to-br from-graphite to-obsidian', rounded, className)}>
      {url ? (
        <img src={url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <>
          <Songket opacity={0.06} />
          <Icon className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 text-gold/70" strokeWidth={1.2} />
        </>
      )}
      {e.status === 'cancelled' && (
        <span className="absolute left-3 top-3 rounded-pill bg-black/70 px-3 py-1 text-[0.6rem] uppercase tracking-[0.16em] text-red-300 backdrop-blur">Cancelled</span>
      )}
    </div>
  )
}

export function DateBadge({ iso }: { iso: string }) {
  const b = dayBadge(iso)
  return (
    <div className="flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl border hairline-gold bg-carbon">
      <span className="font-display text-lg font-semibold leading-none text-pearl">{b.day}</span>
      <span className="mt-1 text-[0.58rem] font-semibold tracking-[0.18em] text-gold">{b.month}</span>
    </div>
  )
}

/** Vertical card for carousels and grids. */
export function EventCard({ e, cover, className }: { e: KitaEvent; cover?: string; className?: string }) {
  return (
    <Link to={`/events/${e.id}`} className={cn('block', className)}>
      <Card className="h-full transition-colors duration-300 hover:border-gold/40">
        <EventCover e={e} url={cover} className="aspect-[16/9]" />
        <div className="p-5">
          <div className="flex items-start gap-4">
            <DateBadge iso={e.starts_at} />
            <div className="min-w-0">
              <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-gold">{categoryLabel(e.category)}</p>
              <h3 className="mt-1 line-clamp-2 text-[1rem] font-semibold leading-snug text-pearl">{e.title}</h3>
            </div>
          </div>
          <p className="mt-4 flex items-center gap-1.5 truncate text-xs text-silver">
            <MapPin className="size-3 shrink-0" /> {[e.venue, e.district].filter(Boolean).join(', ') || 'Venue to be announced'}
          </p>
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-gunmetal pt-3 text-xs text-silver">
            <span className="flex min-w-0 items-center gap-1 truncate">
              <span className="truncate">{e.association?.name}</span>
              {e.association?.verified && <Verified className="size-3" />}
            </span>
            <span className="shrink-0 text-gold">{spotsLabel(e)}</span>
          </div>
        </div>
      </Card>
    </Link>
  )
}

/** Compact list row. */
export function EventRow({ e, cover }: { e: KitaEvent; cover?: string }) {
  return (
    <Link to={`/events/${e.id}`} className="block">
      <Card className="flex gap-4 p-3 transition-colors hover:border-gold/40">
        <EventCover e={e} url={cover} rounded="rounded-2xl" className="size-24 shrink-0" />
        <div className="min-w-0 flex-1 py-1">
          <p className="text-[0.6rem] font-semibold uppercase tracking-[0.18em] text-gold">{categoryLabel(e.category)}</p>
          <h3 className="mt-1 line-clamp-1 text-[0.95rem] font-semibold text-pearl">{e.title}</h3>
          <p className="mt-1 text-xs text-silver">{formatRange(e.starts_at, e.end_at)}</p>
          <p className="mt-0.5 truncate text-xs text-silver">{[e.venue, e.district].filter(Boolean).join(', ')}</p>
        </div>
      </Card>
    </Link>
  )
}

export function EventStatus({ e }: { e: KitaEvent }) {
  const map = {
    pending: ['Awaiting approval', 'border-gunmetal text-silver'],
    approved: ['Published', 'border-gold/50 text-gold'],
    rejected: ['Not approved', 'border-red-400/40 text-red-300 light:text-red-700'],
    cancelled: ['Cancelled', 'border-red-400/40 text-red-300 light:text-red-700'],
  } as const
  const [label, tone] = map[e.status]
  return <span className={cn('inline-flex shrink-0 rounded-pill border px-2.5 py-1 text-[0.6rem] font-medium uppercase tracking-[0.14em]', tone)}>{label}</span>
}
