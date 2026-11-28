import { useState, type ReactNode } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { Session } from '@/services/auth'
import type { ArrangementStatus, Janazah } from '@/services/janazah'
import { formatDate, formatTime } from '@/lib/colombo'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Sheet } from '@/components/ui/Sheet'
import { cn } from '@/lib/asset'

export const INNA_LILLAH = 'إِنَّا لِلَّٰهِ وَإِنَّا إِلَيْهِ رَاجِعُونَ'
export const INNA_LILLAH_EN = 'Indeed, to Allah we belong and to Him we shall return.'
export const DUA_AR = 'اللَّهُمَّ اغْفِرْ لَهُ وَارْحَمْهُ'
export const DUA_EN = 'O Allah, forgive them and have mercy upon them.'

export const canModerate = (s: Session | null) => !!s?.user?.roles.some((r) => r === 'verified_rep' || r === 'moderator' || r === 'admin')

export function InnaLillah({ className, size = 'base' }: { className?: string; size?: 'base' | 'lg' }) {
  return (
    <p lang="ar" dir="rtl" className={cn('font-arabic leading-loose text-platinum', size === 'lg' ? 'text-2xl' : 'text-base', className)}>
      {INNA_LILLAH}
    </p>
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
    '',
    '*Janazah Announcement*',
    `*${j.deceased_name}*${j.age ? `, aged ${j.age}` : ''}`,
    [j.residential_area, j.district].filter(Boolean).join(', '),
    `Returned to Allah: ${formatDate(j.date_of_death)}`,
    '',
    `Janazah prayer: ${prayerLine(j)}`,
    j.mosque ? `Mosque: ${j.mosque}` : null,
    `Burial: ${burialLine(j)}`,
    j.cemetery ? `Cemetery: ${j.cemetery}` : null,
    '',
    `Verified on Kita Melayu: ${shareUrl(j.id)}`,
  ]
  return lines.filter((l) => l !== null).join('\n')
}

export const whatsappUrl = (j: Janazah) => `https://wa.me/?text=${encodeURIComponent(shareText(j))}`

/** A sheet asking for a reason/note before a consequential action. */
export function ReasonSheet({
  open,
  onClose,
  title,
  description,
  label = 'Reason',
  confirm,
  tone = 'primary',
  required = true,
  onConfirm,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  label?: string
  confirm: string
  tone?: 'primary' | 'danger'
  required?: boolean
  onConfirm: (note: string) => Promise<void>
  children?: ReactNode
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const submit = async () => {
    if (required && note.trim().length < 5) return setError('Please write at least a few words.')
    setBusy(true)
    setError(undefined)
    try {
      await onConfirm(note.trim())
      setNote('')
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-5">
        {description && <p className="text-sm leading-relaxed text-silver">{description}</p>}
        {children}
        <TextArea label={required ? label : `${label} (optional)`} value={note} onChange={setNote} rows={3} />
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} block loading={busy} onClick={submit}>
          {confirm}
        </Button>
      </div>
    </Sheet>
  )
}

export function DetailRow({ icon, label, children, action }: { icon: ReactNode; label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex gap-4 px-5 py-4">
      <span className="mt-0.5 text-gold">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.64rem] font-semibold uppercase tracking-[0.2em] text-silver">{label}</p>
        <div className="mt-1 text-[0.92rem] leading-relaxed text-pearl">{children}</div>
      </div>
      {action}
    </div>
  )
}
