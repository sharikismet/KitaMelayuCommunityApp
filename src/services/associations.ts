/** Organisations & associations. Authorisation is enforced by RLS + functions (0004, 0005 governance). */
import { friendlyError, supabase } from '@/lib/supabase'

export type AssocRole = 'owner' | 'president' | 'secretary' | 'treasurer' | 'committee' | 'organizer' | 'member'
export type Association = {
  id: string
  name: string
  description: string | null
  history: string | null
  district: string | null
  logo_path: string | null
  cover_path: string | null
  contact_email: string | null
  contact_phone: string | null
  website: string | null
  founded_year: number | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  verified: boolean
  owner_id: string | null
  founder_id: string | null
  review_note: string | null
  member_count: number
  follower_count: number
  created_at: string
}
export type AssociationInput = Pick<Association, 'name' | 'description' | 'history' | 'district' | 'contact_email' | 'contact_phone' | 'website' | 'founded_year'>
export type Membership = { association_id: string; role: AssocRole; status: 'pending' | 'active'; show_on_profile: boolean; public_title: string | null }
export type MemberRow = { user_id: string; full_name: string | null; role: AssocRole; status: 'pending' | 'active'; show_on_profile: boolean; public_title: string | null; requested_at: string; joined_at: string | null }
export type CommitteeRow = { full_name: string; role: AssocRole; is_founder: boolean }
export type OwnershipTransfer = { association_id: string; from_user: string; to_user: string; created_at: string; expires_at: string }
export type Announcement = { id: string; association_id: string; title: string; body: string; members_only: boolean; created_at: string }
export type GalleryItem = { id: string; path: string; caption: string | null; created_at: string }

export const ROLE_LABEL: Record<AssocRole, string> = {
  owner: 'Owner',
  president: 'President',
  secretary: 'Secretary',
  treasurer: 'Treasurer',
  committee: 'Committee member',
  organizer: 'Event organiser',
  member: 'Member',
}

/** What each organisation role may do (mirrors the database permission checks). */
export const ROLE_PERMISSIONS: Record<AssocRole, string> = {
  owner: 'Full authority: membership requests, roles and committee positions, organisation profile, announcements, events, check-in and galleries.',
  president: 'Manages events: drafts, publishing, registrations, ticket check-in and the event and organisation galleries.',
  organizer: 'Manages events: drafts, publishing, registrations, ticket check-in and the event and organisation galleries.',
  secretary: 'An official position. It does not include publishing events or administering membership.',
  treasurer: 'An official position. It does not include publishing events or administering membership.',
  committee: 'An official committee position. It does not include publishing events or administering membership.',
  member: 'Takes part in the organisation’s activities and registers for its events.',
}

/** Owner-only governance (membership, roles, profile, announcements). */
export const canManage = (r?: AssocRole | null) => r === 'owner'
/** Event management: owner, president, event organiser. */
export const canOrganize = (r?: AssocRole | null) => r === 'owner' || r === 'president' || r === 'organizer'
/** Roles the owner may assign through the normal role workflow (ownership is transferred separately). */
export const ASSIGNABLE_ROLES: AssocRole[] = ['president', 'secretary', 'treasurer', 'committee', 'organizer', 'member']

const clean = (q: string) => q.replace(/[%_,()*\\]/g, ' ').replace(/\s+/g, ' ').trim()
const ok = <T,>(r: { data: T | null; error: unknown }) => {
  if (r.error) throw friendlyError(r.error as never)
  return r.data as T
}

export const associationService = {
  async directory(opts: { q?: string; district?: string } = {}) {
    let query = supabase.from('associations').select('*').eq('status', 'approved')
    const q = clean(opts.q ?? '')
    if (q) query = query.ilike('name', `%${q}%`)
    if (opts.district) query = query.eq('district', opts.district)
    return ok(await query.order('name').limit(100)) as Association[]
  },
  async featured(limit = 6) {
    return ok(await supabase.from('associations').select('*').eq('status', 'approved').order('follower_count', { ascending: false }).limit(limit)) as Association[]
  },
  async get(id: string) {
    return ok(await supabase.from('associations').select('*').eq('id', id).maybeSingle()) as Association | null
  },
  async mine(userId: string) {
    const rows = ok(await supabase.from('association_members').select('association_id, role, status, show_on_profile, public_title').eq('user_id', userId)) as Membership[]
    if (!rows.length) return []
    const assocs = ok(await supabase.from('associations').select('*').in('id', rows.map((r) => r.association_id))) as Association[]
    return rows.map((m) => ({ membership: m, association: assocs.find((a) => a.id === m.association_id)! })).filter((x) => x.association)
  },
  async membership(id: string, userId: string) {
    return ok(await supabase.from('association_members').select('association_id, role, status, show_on_profile, public_title').eq('association_id', id).eq('user_id', userId).maybeSingle()) as Membership | null
  },
  async isFollowing(id: string, userId: string) {
    const r = ok(await supabase.from('association_followers').select('association_id').eq('association_id', id).eq('user_id', userId).maybeSingle())
    return !!r
  },
  async follow(id: string, userId: string, on: boolean) {
    const r = on
      ? await supabase.from('association_followers').insert({ association_id: id, user_id: userId })
      : await supabase.from('association_followers').delete().eq('association_id', id).eq('user_id', userId)
    if (r.error && r.error.code !== '23505') throw friendlyError(r.error)
  },
  async register(input: AssociationInput, userId: string) {
    return ok(await supabase.from('associations').insert({ ...input, owner_id: userId }).select('*').single()) as Association
  },
  async update(id: string, patch: Partial<AssociationInput & { logo_path: string | null; cover_path: string | null }>) {
    return ok(await supabase.from('associations').update(patch).eq('id', id).select('*').single()) as Association
  },
  async committee(id: string) {
    return ok(await supabase.rpc('association_committee', { _aid: id })) as CommitteeRow[]
  },
  async members(id: string) {
    return ok(await supabase.rpc('association_member_list', { _aid: id })) as MemberRow[]
  },
  async requestJoin(id: string) {
    return ok(await supabase.rpc('request_join_association', { _aid: id })) as 'pending' | 'active'
  },
  async reviewMember(id: string, user: string, approve: boolean) {
    ok(await supabase.rpc('review_association_member', { _aid: id, _user: user, _approve: approve }))
  },
  async setRole(id: string, user: string, role: AssocRole) {
    ok(await supabase.rpc('set_association_member_role', { _aid: id, _user: user, _role: role }))
  },
  async removeMember(id: string, user: string) {
    ok(await supabase.rpc('remove_association_member', { _aid: id, _user: user }))
  },
  /** Consent only — the displayed role is always the officially assigned one. */
  async setCommitteeListing(id: string, visible: boolean) {
    ok(await supabase.rpc('set_committee_listing', { _aid: id, _visible: visible }))
  },
  async transfer(id: string) {
    return ok(await supabase.from('association_ownership_transfers').select('*').eq('association_id', id).maybeSingle()) as OwnershipTransfer | null
  },
  async offerTransfer(id: string, to: string) {
    ok(await supabase.rpc('offer_ownership_transfer', { _aid: id, _to: to }))
  },
  async cancelTransfer(id: string) {
    ok(await supabase.rpc('cancel_ownership_transfer', { _aid: id }))
  },
  async acceptTransfer(id: string) {
    ok(await supabase.rpc('accept_ownership_transfer', { _aid: id }))
  },
  async byStatus(status: Association['status']) {
    return ok(await supabase.from('associations').select('*').eq('status', status).order('name').limit(200)) as Association[]
  },
  async announcements(id: string) {
    return ok(await supabase.from('association_announcements').select('*').eq('association_id', id).order('created_at', { ascending: false }).limit(50)) as Announcement[]
  },
  async postAnnouncement(id: string, userId: string, a: { title: string; body: string; members_only: boolean }) {
    return ok(await supabase.from('association_announcements').insert({ ...a, association_id: id, author_id: userId }).select('*').single()) as Announcement
  },
  async deleteAnnouncement(annId: string) {
    ok(await supabase.from('association_announcements').delete().eq('id', annId))
  },
  async gallery(id: string) {
    return ok(await supabase.from('association_gallery').select('id, path, caption, created_at').eq('association_id', id).order('created_at', { ascending: false }).limit(60)) as GalleryItem[]
  },
  async addGallery(id: string, userId: string, path: string, caption: string | null) {
    ok(await supabase.from('association_gallery').insert({ association_id: id, uploaded_by: userId, path, caption }))
  },
  async deleteGallery(itemId: string) {
    ok(await supabase.from('association_gallery').delete().eq('id', itemId))
  },
  async pendingVerification() {
    return ok(await supabase.from('associations').select('*').eq('status', 'pending').order('created_at')) as Association[]
  },
  async verify(id: string, decision: 'approve' | 'reject' | 'suspend' | 'reinstate' | 'revoke', note: string) {
    ok(await supabase.rpc('verify_association', { _id: id, _decision: decision, _note: note || null }))
  },
}
