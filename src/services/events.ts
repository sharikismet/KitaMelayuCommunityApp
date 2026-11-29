/** Kita Events. Publishing, registration, capacity and check-in are server functions (0004, 0005). */
import { friendlyError, supabase } from '@/lib/supabase'
import type { GalleryItem } from './associations'

export type EventCategory = 'cultural' | 'sports' | 'religious' | 'charity' | 'youth' | 'social' | 'education' | 'meeting'
export type KitaEvent = {
  id: string
  association_id: string
  title: string
  description: string | null
  category: EventCategory
  starts_at: string
  end_at: string | null
  district: string | null
  venue: string | null
  maps_url: string | null
  cover_path: string | null
  registration_mode: 'rsvp' | 'external' | 'open'
  external_url: string | null
  registration_deadline: string | null
  capacity: number | null
  contact_name: string | null
  contact_phone: string | null
  contact_email: string | null
  visibility: 'public' | 'members'
  featured: boolean
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  created_by: string | null
  moderator_note: string | null
  published_at: string | null
  published_by: string | null
  removed_by_platform: boolean
  cancel_reason: string | null
  confirmed_count: number
  waitlist_count: number
  created_at: string
  association?: { id: string; name: string; logo_path: string | null; verified: boolean; status: string } | null
}
export type EventInput = Pick<
  KitaEvent,
  | 'association_id' | 'title' | 'description' | 'category' | 'starts_at' | 'end_at' | 'district' | 'venue' | 'maps_url'
  | 'registration_mode' | 'external_url' | 'registration_deadline' | 'capacity' | 'contact_name' | 'contact_phone' | 'contact_email' | 'visibility'
>
export type Registration = { event_id: string; user_id: string; status: 'confirmed' | 'waitlisted' | 'cancelled'; ticket_code: string | null; registered_at: string; checked_in_at: string | null }
export type Attendee = { user_id: string; full_name: string; status: 'confirmed' | 'waitlisted'; registered_at: string; checked_in_at: string | null }
export type CheckInResult = { result: 'checked_in' | 'already_checked_in'; name: string | null; checked_in_at: string }

export const CATEGORIES: { id: EventCategory; label: string }[] = [
  { id: 'cultural', label: 'Cultural festivals' },
  { id: 'sports', label: 'Sports tournaments' },
  { id: 'religious', label: 'Religious gatherings' },
  { id: 'charity', label: 'Charity events' },
  { id: 'youth', label: 'Youth programmes' },
  { id: 'social', label: 'Social gatherings' },
  { id: 'education', label: 'Educational programmes' },
  { id: 'meeting', label: 'Association meetings' },
]
export const categoryLabel = (c: string) => CATEGORIES.find((x) => x.id === c)?.label ?? c

const SELECT = '*, association:associations(id, name, logo_path, verified, status)'
const clean = (q: string) => q.replace(/[%_,()*\\.]/g, ' ').replace(/\s+/g, ' ').trim()
const ok = <T,>(r: { data: T | null; error: unknown }) => {
  if (r.error) throw friendlyError(r.error as never)
  return r.data as T
}

export const eventService = {
  async list(opts: { scope: 'upcoming' | 'past'; q?: string; district?: string; category?: string; from?: string; to?: string; limit?: number }) {
    const now = new Date().toISOString()
    let query = supabase.from('events').select(SELECT).in('status', ['approved', 'cancelled']).not('published_at', 'is', null)
    query = opts.scope === 'upcoming' ? query.gte('starts_at', opts.from ?? now) : query.lt('starts_at', now)
    if (opts.to) query = query.lt('starts_at', opts.to)
    if (opts.district) query = query.eq('district', opts.district)
    if (opts.category) query = query.eq('category', opts.category)
    const q = clean(opts.q ?? '')
    if (q) {
      // Organiser search: match association names first, then OR them in.
      const orgs = ok(await supabase.from('associations').select('id').eq('status', 'approved').ilike('name', `%${q}%`).limit(50)) as { id: string }[]
      const ors = [`title.ilike.%${q}%`, `venue.ilike.%${q}%`]
      if (orgs.length) ors.push(`association_id.in.(${orgs.map((o) => o.id).join(',')})`)
      query = query.or(ors.join(','))
    }
    const rows = ok(await query.order('starts_at', { ascending: opts.scope === 'upcoming' }).limit(opts.limit ?? 60)) as KitaEvent[]
    return rows
  },
  async featured() {
    return ok(await supabase.from('events').select(SELECT).eq('status', 'approved').eq('featured', true).gte('starts_at', new Date().toISOString()).order('starts_at').limit(6)) as KitaEvent[]
  },
  async upcoming(limit = 6) {
    return ok(await supabase.from('events').select(SELECT).eq('status', 'approved').gte('starts_at', new Date().toISOString()).order('starts_at').limit(limit)) as KitaEvent[]
  },
  async byAssociation(id: string, includeUnpublished = false) {
    let q = supabase.from('events').select(SELECT).eq('association_id', id)
    if (!includeUnpublished) q = q.in('status', ['approved', 'cancelled']).not('published_at', 'is', null)
    return ok(await q.order('starts_at', { ascending: false }).limit(100)) as KitaEvent[]
  },
  async get(id: string) {
    return ok(await supabase.from('events').select(SELECT).eq('id', id).maybeSingle()) as KitaEvent | null
  },
  async create(input: EventInput, userId: string) {
    return ok(await supabase.from('events').insert({ ...input, created_by: userId }).select(SELECT).single()) as KitaEvent
  },
  async update(id: string, patch: Partial<EventInput & { cover_path: string | null }>) {
    return ok(await supabase.from('events').update(patch).eq('id', id).select(SELECT).single()) as KitaEvent
  },
  async cancel(id: string, reason: string) {
    ok(await supabase.rpc('cancel_event', { _id: id, _reason: reason }))
  },
  /** Officers (owner, president, event organiser) of a verified organisation publish directly. */
  async publish(id: string) {
    ok(await supabase.rpc('publish_event', { _id: id }))
  },
  async deleteDraft(id: string) {
    ok(await supabase.rpc('delete_event_draft', { _id: id }))
  },
  /** Separate, audited platform safety action (moderators/admins only). */
  async platformRemove(id: string, reason: string) {
    ok(await supabase.rpc('platform_remove_event', { _id: id, _reason: reason }))
  },
  async setFeatured(id: string, featured: boolean) {
    ok(await supabase.rpc('set_event_featured', { _id: id, _featured: featured }))
  },
  /** Drafts visible to the caller — RLS limits these to organisations they organise. */
  async drafts() {
    return ok(await supabase.from('events').select(SELECT).eq('status', 'pending').order('starts_at')) as KitaEvent[]
  },
  async myRegistration(id: string, userId: string) {
    return ok(await supabase.from('event_rsvps').select('event_id, user_id, status, ticket_code, registered_at, checked_in_at').eq('event_id', id).eq('user_id', userId).maybeSingle()) as Registration | null
  },
  async myRegistrations(userId: string) {
    const regs = ok(await supabase.from('event_rsvps').select('event_id, user_id, status, ticket_code, registered_at, checked_in_at').eq('user_id', userId).neq('status', 'cancelled').order('registered_at', { ascending: false })) as Registration[]
    if (!regs.length) return []
    const events = ok(await supabase.from('events').select(SELECT).in('id', regs.map((r) => r.event_id))) as KitaEvent[]
    return regs.map((r) => ({ reg: r, event: events.find((e) => e.id === r.event_id)! })).filter((x) => x.event)
  },
  async register(id: string) {
    return ok(await supabase.rpc('register_for_event', { _id: id })) as 'confirmed' | 'waitlisted' | 'already_confirmed' | 'already_waitlisted'
  },
  async cancelRegistration(id: string) {
    ok(await supabase.rpc('cancel_event_registration', { _id: id }))
  },
  async attendees(id: string) {
    return ok(await supabase.rpc('event_attendees', { _event: id })) as Attendee[]
  },
  async checkIn(id: string, code: string) {
    return ok(await supabase.rpc('check_in_ticket', { _event: id, _code: code })) as CheckInResult
  },
  async setCheckIn(id: string, user: string, checkedIn: boolean) {
    ok(await supabase.rpc('set_attendee_check_in', { _event: id, _user: user, _checked_in: checkedIn }))
  },
  async isSaved(id: string, userId: string) {
    return !!ok(await supabase.from('event_bookmarks').select('event_id').eq('event_id', id).eq('user_id', userId).maybeSingle())
  },
  async setSaved(id: string, userId: string, on: boolean) {
    const r = on
      ? await supabase.from('event_bookmarks').insert({ event_id: id, user_id: userId })
      : await supabase.from('event_bookmarks').delete().eq('event_id', id).eq('user_id', userId)
    if (r.error && r.error.code !== '23505') throw friendlyError(r.error)
  },
  async saved(userId: string) {
    const rows = ok(await supabase.from('event_bookmarks').select('event_id').eq('user_id', userId).order('created_at', { ascending: false })) as { event_id: string }[]
    if (!rows.length) return []
    return ok(await supabase.from('events').select(SELECT).in('id', rows.map((r) => r.event_id)).order('starts_at')) as KitaEvent[]
  },
  async gallery(id: string) {
    return ok(await supabase.from('event_gallery').select('id, path, caption, created_at').eq('event_id', id).order('created_at', { ascending: false }).limit(60)) as GalleryItem[]
  },
  async addGallery(id: string, userId: string, path: string, caption: string | null) {
    ok(await supabase.from('event_gallery').insert({ event_id: id, uploaded_by: userId, path, caption }))
  },
  async deleteGallery(itemId: string) {
    ok(await supabase.from('event_gallery').delete().eq('id', itemId))
  },
  /** Idempotent server function; scheduled via pg_cron when enabled, also nudged by active clients. */
  async nudgeReminders() {
    await supabase.rpc('send_event_reminders')
  },
}
