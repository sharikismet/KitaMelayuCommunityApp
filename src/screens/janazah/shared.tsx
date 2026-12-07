import { ShieldCheck } from 'lucide-react'
import type { Session } from '@/services/auth'
import type { ArrangementStatus, Janazah } from '@/services/janazah'
import { formatDate, formatTime } from '@/lib/colombo'
import { cn } from '@/lib/asset'

export const INNA_LILLAH = 'إِنَّا لِلَّٰهِ وَإِنَّا إِلَيْهِ رَاجِعُونَ'
export const INNA_LILLAH_TRANSLITERATION = "Inna lillahi wa inna ilayhi raji'un"
export const INNA_LILLAH_EN = 'Indeed, to Allah we belong and to Him we shall return.'
export const DUA_AR = 'اللَّهُمَّ اغْفِرْ لَهُ وَارْحَمْهُ'
export const DUA_EN = 'O Allah, forgive them and have mercy upon them.'

export const canModerate = (s: Session | null) => !!s?.user?.roles.some((r) => r === 'verified_rep' || r === 'moderator' || r === 'admin')

export function InnaLillah({ className, size = 'base' }: { className?: string; size?: 'base' | 'lg' }) {
  return (
    <div><p lang="ar" dir="rtl" className={cn('font-arabic leading-loose text-platinum', size === 'lg' ? 'text-2xl' : 'text-base', className)}>
      {INNA_LILLAH}
    </p><p className="text-xs text-silver">{INNA_LILLAH_TRANSLITERATION}</p></div>
  )
}

export function VerifiedMark({ j, className }: { j: Janazah; className?: string }) {
  if (j.status !== 'approved') return null
  const by = j.verified_role === 'verified_rep' ? 'Verified by community representative' : 'Verified by moderator'
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[0.65rem] uppercase tracking-[0.16em] text-gold', className)} title={by}>
      <ShieldCheck className="size-3.5" strokeWidth={1.7} /> Verified
    </span>
  )
}

export function StatusBadge({ j }: { j: Janazah }) {
  const label =
    j.status === 'approved' ? 'Published' : j.status === 'rejected' ? 'Not approved' : j.status === 'cancelled' ? 'Withdrawn' : j.changes_requested ? 'Corrections requested' : 'Awaiting review'
  const tone = j.status === 'approved' ? 'border-gold/50 text-gold' : j.changes_requested || j.status === 'rejected' ? 'border-red-400/40 text-red-300 light:text-red-700' : 'border-gunmetal text-silver'
  return <span className={cn('inline-flex shrink-0 rounded-pill border px-2.5 py-1 text-[0.6rem] font-medium uppercase tracking-[0.14em]', tone)}>{label}</span>
}

const STATUS_WORD: Record<ArrangementStatus, string> = { confirmed: '', tentative: 'To be confirmed', tba: 'To be announced' }

/** Human summary of a prayer/burial arrangement without inventing missing details. */
export function arrangement(status: ArrangementStatus, date: string | null, time: string | null, note: string | null) {
  if (status === 'tba' && !date && !time && !note) return 'To be announced'
  const bits = [date ? formatDate(date, 'short') : null, time ? formatTime(time) : null, note].filter(Boolean)
  const text = bits.join(' · ')
  return status === 'tentative' ? `${text || 'Details'} (to be confirmed)` : text || STATUS_WORD[status] || 'To be announced'
}

export const prayerLine = (j: Janazah) => arrangement(j.prayer_status, j.prayer_date, j.prayer_time, j.prayer_note)
export const burialLine = (j: Janazah) => arrangement(j.burial_status, j.burial_date, j.burial_time, j.burial_note)

/** Directions link; a pasted Google Maps URL is used as-is. */
export const mapsUrl = (place: string) =>
  /^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(place.trim())
    ? place.trim()
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`

export const shareUrl = (id: string) => `${window.location.origin}${window.location.pathname}#/janazah/${id}`

export function shareText(j: Janazah) {
  const lines = [
    INNA_LILLAH,
    INNA_LILLAH_TRANSLITERATION,
    '',
    '*Janazah Announcement*',
    `*${j.deceased_name}*${j.age ? `, aged ${j.age}` : ''}`,
    [j.residential_area, j.district].filter(Boolean).join(', '),
    `Returned to Allah: ${formatDate(j.date_of_death)}`,
    '',
    `Janazah prayer: ${prayerLine(j)}`,
    j.mosque ? `Mosque: ${j.mosque}` : null,
    j.mosque_location ? `Location: ${j.mosque_location}` : null,
    `Burial: ${burialLine(j)}`,
    j.cemetery ? `Cemetery: ${j.cemetery}` : null,
    j.cemetery_location ? `Location: ${j.cemetery_location}` : null,
    '',
    `Verified on Kita Melayu: ${shareUrl(j.id)}`,
  ]
  return lines.filter((l) => l !== null).join('\n')
}

export const whatsappUrl = (j: Janazah) => `https://wa.me/?text=${encodeURIComponent(shareText(j))}`

export { DetailRow, ReasonSheet } from '@/components/ui/FormBits'
