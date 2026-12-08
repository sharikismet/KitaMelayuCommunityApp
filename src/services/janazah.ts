import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { queueAbandonedUpload } from '@/lib/abandonedUpload'
/**
 * Kita Janazah data access. Every rule (who may read, submit, review, correct
 * or cancel) is enforced in Postgres by RLS and SECURITY DEFINER functions;
 * see supabase/migrations/0003_janazah.sql.
 */
import { friendlyError, supabase } from '@/lib/supabase'
import { todayColombo, toColomboIso } from '@/lib/colombo'

export type ArrangementStatus = 'confirmed' | 'tentative' | 'tba'
export type JanazahStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export type Janazah = {
  id: string
  submitted_by: string | null
  deceased_name: string
  age: number | null
  residential_area: string | null
  district: string
  date_of_death: string
  family_details: string | null
  photo_path: string | null
  photo_consent: boolean
  photo_approved: boolean
  prayer_status: ArrangementStatus
  prayer_date: string | null
  prayer_time: string | null
  prayer_note: string | null
  mosque: string | null
  mosque_location: string | null
  mosque_latitude?: number | null
  mosque_longitude?: number | null
  burial_status: ArrangementStatus
  burial_date: string | null
  burial_time: string | null
  burial_note: string | null
  cemetery: string | null
  cemetery_location: string | null
  cemetery_latitude?: number | null
  cemetery_longitude?: number | null
  additional_info: string | null
  family_consent: boolean
  status: JanazahStatus
  changes_requested: boolean
  moderator_note: string | null
  verified_role: 'member' | 'verified_rep' | 'moderator' | 'admin' | null
  published_at: string | null
  reviewed_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  created_at: string
  updated_at: string
}

export type JanazahContact = { announcement_id: string; contact_name: string | null; contact_phone: string | null; visibility: 'members' | 'staff' }
export type Condolence = { id: string; announcement_id: string; author_id: string | null; author_name: string; kind: 'condolence' | 'dua'; message: string | null; hidden: boolean; created_at: string }
export type Correction = {
  id: string
  announcement_id: string
  requested_by: string | null
  kind: 'correction' | 'cancellation'
  changes: Record<string, unknown>
  reason: string
  status: JanazahStatus
  review_note: string | null
  created_at: string
  announcement?: Janazah
}
export type Revision = { id: number; action: string; note: string | null; created_at: string; actor_id: string | null }

/** Editable announcement fields (shared by submission, edit and correction). */
export type JanazahInput = Pick<
  Janazah,
  | 'deceased_name' | 'age' | 'residential_area' | 'district' | 'date_of_death' | 'family_details'
  | 'prayer_status' | 'prayer_date' | 'prayer_time' | 'prayer_note' | 'mosque' | 'mosque_location' | 'mosque_latitude' | 'mosque_longitude'
  | 'burial_status' | 'burial_date' | 'burial_time' | 'burial_note' | 'cemetery' | 'cemetery_location' | 'cemetery_latitude' | 'cemetery_longitude' | 'additional_info'
>
export type ContactInput = { contact_name: string | null; contact_phone: string | null; visibility: 'members' | 'staff' }

export const RECENT_DAYS = 14
const PAGE = 20
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const clean = (q: string) => q.replace(/[%_,()*\\]/g, ' ').replace(/\s+/g, ' ').trim()

async function uploadPhoto(userId: string, file: File) {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error('Please choose a JPEG, PNG or WebP image.')
  if (file.size > 5 * 1024 * 1024) throw new Error('Photographs must be smaller than 5 MB.')
  file = await optimizeDisplayImage(file, 1600, 0.85)
  const path = `${userId}/${crypto.randomUUID()}.${file.type.split('/')[1].replace('jpeg', 'jpg')}`
  const { error } = await supabase.storage.from('janazah-photos').upload(path, file, { contentType: file.type })
  if (error) throw friendlyError(error)
  return path
}

export const janazahService = {
  async list(opts: { scope: 'recent' | 'archive'; district?: string; q?: string; page?: number }) {
    const cutoff = toColomboIso(todayColombo(-RECENT_DAYS), '00:00')
    let query = supabase.from('janazah_announcements').select('*').eq('status', 'approved')
    query = opts.scope === 'recent' ? query.gte('published_at', cutoff) : query.or(`published_at.lt.${cutoff},published_at.is.null`)
    if (opts.district) query = query.eq('district', opts.district)
    const q = clean(opts.q ?? '')
    if (q) query = query.ilike('deceased_name', `%${q}%`)
    const from = (opts.page ?? 0) * PAGE
    const { data, error } = await query.order('published_at', { ascending: false, nullsFirst: false }).order('date_of_death', { ascending: false }).order('id', { ascending: false }).range(from, from + PAGE - 1)
    if (error) throw friendlyError(error)
    return { items: (data ?? []) as Janazah[], more: (data?.length ?? 0) === PAGE }
  },

  async latest(limit = 3) {
    const { data, error } = await supabase
      .from('janazah_announcements')
      .select('*')
      .eq('status', 'approved')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('date_of_death', { ascending: false })
      .limit(limit)
    if (error) throw friendlyError(error)
    return (data ?? []) as Janazah[]
  },

  async get(id: string) {
    const { data, error } = await supabase.from('janazah_announcements').select('*').eq('id', id).maybeSingle()
    if (error) throw friendlyError(error)
    return data as Janazah | null
  },

  async mine(userId: string) {
    const { data, error } = await supabase.from('janazah_announcements').select('*').eq('submitted_by', userId).order('created_at', { ascending: false })
    if (error) throw friendlyError(error)
    return (data ?? []) as Janazah[]
  },

  /** Returns null when the viewer is not permitted to see the contact. */
  async contact(id: string) {
    const { data, error } = await supabase.from('janazah_contacts').select('*').eq('announcement_id', id).maybeSingle()
    if (error) return null
    return data as JanazahContact | null
  },

  async photoUrl(path: string | null) {
    if (!path) return null
    const { data } = await supabase.storage.from('janazah-photos').createSignedUrl(path, 60 * 60)
    return data?.signedUrl ?? null
  },

  async submit(userId: string, input: JanazahInput, contact: ContactInput, photo: File | null) {
    const photo_path = photo ? await uploadPhoto(userId, photo) : null
    const { data, error } = await supabase
      .from('janazah_announcements')
      .insert({ ...input, submitted_by: userId, family_consent: true, photo_path, photo_consent: !!photo_path })
      .select('*')
      .single()
    if (error) {
      if (photo_path) await queueAbandonedUpload('janazah-photos',photo_path)
      throw friendlyError(error)
    }
    const row = data as Janazah
    if (contact.contact_name || contact.contact_phone) {
      const { error: cErr } = await supabase.from('janazah_contacts').insert({ announcement_id: row.id, ...contact })
      if (cErr) throw new Error(`Announcement submitted, but the contact could not be saved: ${friendlyError(cErr).message}`)
    }
    return row
  },

  /** Edit an own pending submission (also resubmits after requested changes). */
  async updatePending(userId: string, current: Janazah, input: JanazahInput, contact: ContactInput, photo: { file: File | null; remove: boolean }) {
    let photo_path = current.photo_path
    if (photo.file) photo_path = await uploadPhoto(userId, photo.file)
    else if (photo.remove) photo_path = null
    const { data, error } = await supabase
      .from('janazah_announcements')
      .update({ ...input, family_consent: true, photo_path, photo_consent: !!photo_path })
      .eq('id', current.id)
      .select('*')
      .single()
    if (error) {
      if(photo.file&&photo_path&&photo_path!==current.photo_path)await queueAbandonedUpload('janazah-photos',photo_path)
      throw friendlyError(error)
    }
    // Earlier photos can be referenced in revisions. Do not remove historical bytes here.
    if (contact.contact_name || contact.contact_phone) {
      const { error: cErr } = await supabase.from('janazah_contacts').upsert({ announcement_id: current.id, ...contact })
      if (cErr) throw friendlyError(cErr)
    } else {
      await supabase.from('janazah_contacts').delete().eq('announcement_id', current.id)
    }
    return data as Janazah
  },

  /** Corrections to published notices; returns 'applied' (moderators) or 'requested'. */
  async requestCorrection(userId: string, id: string, changes: Record<string, unknown>, reason: string, photo: File | null) {
    const payload = { ...changes }
    const uploaded=photo?await uploadPhoto(userId,photo):null
    if(uploaded)payload.photo_path=uploaded
    const { data, error } = await supabase.rpc('request_janazah_correction', { _id: id, _changes: payload, _reason: reason })
    if (error) {
      if(uploaded)await queueAbandonedUpload('janazah-photos',uploaded)
      throw friendlyError(error)
    }
    return data as 'applied' | 'requested'
  },

  async cancel(id: string, reason: string) {
    const { data, error } = await supabase.rpc('cancel_janazah', { _id: id, _reason: reason })
    if (error) throw friendlyError(error)
    return data as 'cancelled' | 'requested'
  },

  async review(id: string, decision: 'approve' | 'reject' | 'request_changes', note: string, approvePhoto: boolean) {
    const { error } = await supabase.rpc('review_janazah', { _id: id, _decision: decision, _note: note || null, _approve_photo: approvePhoto })
    if (error) throw friendlyError(error)
  },

  async reviewCorrection(id: string, approve: boolean, note: string) {
    const { error } = await supabase.rpc('review_janazah_correction', { _correction: id, _approve: approve, _note: note || null })
    if (error) throw friendlyError(error)
  },

  async queue() {
    const { data, error } = await supabase.from('janazah_announcements').select('*').eq('status', 'pending').order('created_at', { ascending: true })
    if (error) throw friendlyError(error)
    return (data ?? []) as Janazah[]
  },

  async pendingCorrections() {
    const { data, error } = await supabase
      .from('janazah_corrections')
      .select('*, announcement:janazah_announcements(*)')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
    if (error) throw friendlyError(error)
    return (data ?? []) as Correction[]
  },

  async myCorrections(userId: string) {
    const { data, error } = await supabase.from('janazah_corrections').select('*').eq('requested_by', userId).order('created_at', { ascending: false })
    if (error) throw friendlyError(error)
    return (data ?? []) as Correction[]
  },

  async revisions(id: string) {
    const { data, error } = await supabase.from('janazah_revisions').select('id, action, note, created_at, actor_id').eq('announcement_id', id).order('created_at')
    if (error) return []
    return (data ?? []) as Revision[]
  },

  async condolences(id: string) {
    const { data, error } = await supabase.from('janazah_condolences').select('*').eq('announcement_id', id).order('created_at', { ascending: false }).limit(200)
    if (error) throw friendlyError(error)
    return (data ?? []) as Condolence[]
  },

  async addCondolence(id: string, kind: 'condolence' | 'dua', message: string | null) {
    const { data, error } = await supabase.from('janazah_condolences').insert({ announcement_id: id, kind, message }).select('*').single()
    if (error) {
      if (error.code === '23505') throw new Error('You have already made dua for this person. May Allah accept it.')
      throw friendlyError(error)
    }
    return data as Condolence
  },

  async deleteCondolence(id: string) {
    const { error } = await supabase.from('janazah_condolences').delete().eq('id', id)
    if (error) throw friendlyError(error)
  },

  async hideCondolence(id: string) {
    const { error } = await supabase.from('janazah_condolences').update({ hidden: true }).eq('id', id)
    if (error) throw friendlyError(error)
  },

  async alerts(userId: string) {
    const { data, error } = await supabase.from('janazah_alerts').select('district').eq('user_id', userId)
    if (error) throw friendlyError(error)
    return (data ?? []).map((r) => r.district as string)
  },

  async setAlert(userId: string, district: string, on: boolean) {
    const { error } = on
      ? await supabase.from('janazah_alerts').insert({ user_id: userId, district })
      : await supabase.from('janazah_alerts').delete().eq('user_id', userId).eq('district', district)
    if (error && error.code !== '23505') throw friendlyError(error)
  },
}
