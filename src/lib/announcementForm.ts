import { fromIso, toColomboIso } from './colombo'

export function announcementScheduleInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const {date,time}=fromIso(iso)
  return date+'T'+time
}
export function announcementScheduleIso(value: string): string | null {
  if (!value) return null
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Enter a valid Sri Lanka date and time.')
  const [date,time]=value.split('T')
  const iso=toColomboIso(date,time)
  if (!Number.isFinite(Date.parse(iso)) || announcementScheduleInput(iso)!==value) throw new Error('Enter a valid Sri Lanka date and time.')
  return iso
}
export function announcementFormError(title: string, body: string, schedule: string): string | null {
  const t=[...title.trim()].length,b=[...body.trim()].length
  if(t<3||t>140)return 'Enter a title between 3 and 140 characters.'
  if(b<3||b>4000)return 'Enter a message between 3 and 4,000 characters.'
  try{announcementScheduleIso(schedule)}catch{return 'Enter a valid Sri Lanka date and time.'}
  return null
}
