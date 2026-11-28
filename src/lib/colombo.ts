/**
 * Asia/Colombo date & time helpers. Sri Lanka observes UTC+05:30 all year
 * (no daylight saving), so form values are stored as explicit +05:30 instants
 * and always displayed in Asia/Colombo regardless of the device's timezone.
 */
export const TZ = 'Asia/Colombo'

const parts = (d: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>

/** Today's date in Colombo as YYYY-MM-DD. */
export function todayColombo(offsetDays = 0) {
  const p = parts(new Date(Date.now() + offsetDays * 86400000))
  return `${p.year}-${p.month}-${p.day}`
}

/** Combine a Colombo calendar date and HH:MM into an ISO instant. */
export function toColomboIso(date: string, time: string) {
  return `${date}T${time}:00+05:30`
}

/** Split an ISO instant into Colombo-local date and time strings for form inputs. */
export function fromIso(iso: string | null | undefined) {
  if (!iso) return { date: '', time: '' }
  const p = parts(new Date(iso))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

const asDate = (d: string) => (d.length === 10 ? new Date(`${d}T12:00:00+05:30`) : new Date(d))

export function formatDate(d: string | null | undefined, style: 'long' | 'short' = 'long') {
  if (!d) return ''
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    weekday: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    month: style === 'long' ? 'long' : 'short',
    year: 'numeric',
  }).format(asDate(d))
}

export function formatTime(iso: string | null | undefined) {
  if (!iso) return ''
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).toUpperCase()
}

/** Relative label for feeds and notifications ("5 min ago", "Yesterday", "27 Nov"). */
export function relative(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60) return 'Just now'
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`
  if (diff < 172800) return 'Yesterday'
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' }).format(new Date(iso))
}

/** "Sat 14 Dec, 6:30 PM – 9:30 PM" (or across days), always in Sri Lanka time. */
export function formatRange(start: string, end?: string | null) {
  const s = fromIso(start)
  const head = `${formatDate(start, 'short')}, ${formatTime(start)}`
  if (!end) return head
  const e = fromIso(end)
  return e.date === s.date ? `${head} – ${formatTime(end)}` : `${head} – ${formatDate(end, 'short')}, ${formatTime(end)}`
}

/** Day and short month for date badges, in Colombo. */
export function dayBadge(iso: string) {
  const d = new Date(iso)
  return {
    day: new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit' }).format(d),
    month: new Intl.DateTimeFormat('en-GB', { timeZone: TZ, month: 'short' }).format(d).toUpperCase(),
  }
}
