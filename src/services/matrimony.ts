import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { friendlyError, supabase } from '@/lib/supabase'
import type { Answers, CompatibilityResult } from '@/lib/compatibility'

/**
 * Kita Matrimony data access. Every call goes through a server-side function in
 * 0006_matrimony.sql that checks consent, eligibility, blocking and suspension. Other members'
 * private answers, dates of birth and contact details never reach the browser.
 */

export type MatrimonyStatus = 'draft' | 'active' | 'paused'
export type IdentityStatus = 'unverified' | 'pending' | 'verified' | 'rejected'
export type ReviewStatus = 'draft' | 'pending' | 'changes_requested' | 'rejected' | 'approved'

/** The member's own private row (readable only by them). */
export type MyMatrimonyProfile = {
  user_id: string
  public_id: string
  status: MatrimonyStatus
  consent_at: string | null
  first_name: string
  date_of_birth: string
  gender: 'female' | 'male' | null
  country: string | null
  district: string | null
  height_cm: number | null
  marital_status: string | null
  education: string | null
  occupation: string | null
  languages: string[]
  about: string | null
  intentions: string | null
  shared_sections: string[]
  answers: Answers
  preferences: Preferences
  is_visible: boolean
  allow_ancestor_check: boolean
  identity_status: IdentityStatus
  identity_method: 'document' | 'in_person' | null
  adult_verified_at: string | null
  review_status: ReviewStatus
  review_note: string | null
  submitted_at: string | null
  reviewed_at: string | null
  approved_at: string | null
  suspended_at: string | null
  suspension_reason: string | null
  activated_at: string | null
}

export type EssentialKey = 'age' | 'location' | 'marital' | 'education' | 'timeline' | 'smoking' | 'children' | 'relocation' | 'family_involvement' | 'work_life' | 'verified_only'
export type Preferences = {
  gender?: 'female' | 'male'
  age_min?: number
  age_max?: number
  countries?: string[]
  districts?: string[]
  marital?: string[]
  education_min?: string
  timeline?: string[]
  smoking?: string[]
  children?: string[]
  relocation?: string[]
  family_involvement?: string[]
  work_life?: string[]
  verified_only?: boolean
  essential?: EssentialKey[]
}

/** What other eligible members may see. */
export type ProfileSummary = {
  public_id: string
  first_name: string
  age: number
  age_basis: 'verified' | 'self_declared'
  gender: string | null
  country: string | null
  district: string | null
  height_cm: number | null
  marital_status: string | null
  education: string | null
  occupation: string | null
  languages: string[]
  about: string | null
  intentions: string | null
  identity_verified: boolean
  age_verified: boolean
  email_confirmed: boolean
  family_involved: boolean
  photo_count: number
  status: MatrimonyStatus
}
export type Relationship = {
  saved: boolean
  dismissed: boolean
  interest: { id: string; direction: 'sent' | 'received'; status: InterestStatus; updated_at: string } | null
  introduction_id: string | null
  can_send: boolean
  photos_shared_with_me: boolean
  i_share_photos: boolean
}
export type MatchCard = ProfileSummary & {
  compatibility: CompatibilityResult & { explanations_limited?: boolean }
  preference_fit: { met: number; total: number }
  relationship: Relationship
  answers?: Answers
  shared_sections?: string[]
  saved_at?: string
}
export type Preview = ProfileSummary & { answers: Answers; shared_sections: string[] }

export type InterestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'ended'
export type InterestRow = { id: string; status: InterestStatus; created_at: string; responded_at: string | null; available: boolean; introduction_id: string | null; profile: MatchCard | null }
export type Introduction = {
  id: string
  status: 'active' | 'ended'
  created_at: string
  ended_at: string | null
  ended_by_me: boolean
  conversation_id: string | null
  unread: number
  last_message_at: string | null
  i_share_photos: boolean
  they_share_photos: boolean
  profile: ProfileSummary
}
export type ConversationRow = { id: string; introduction_id: string; status: 'active' | 'ended'; closed: boolean; first_name: string; public_id: string; identity_verified: boolean; last_message: string | null; last_mine: boolean | null; last_at: string; unread: number }
export type ConversationInfo = { id: string; introduction_id: string; status: 'active' | 'ended'; started_at: string; closed: boolean; can_send: boolean; blocked_reason: 'ended' | 'you_not_eligible' | 'other_unavailable' | null; profile: ProfileSummary; i_share_photos: boolean; they_share_photos: boolean; their_last_read_at: string | null }
export type ChatMessage = { id: string; mine: boolean; body: string; created_at: string; removed?: 'unsent' | 'hidden' | null }
export type Filters = { q?: string; country?: string; district?: string; marital?: string; age_min?: number; age_max?: number; verified_only?: boolean }
export type FamilyRep = { id: string; email: string; status: 'pending' | 'accepted' | 'declined'; share_profile: boolean; share_introductions: boolean; share_interests: boolean; created_at: string; responded_at: string | null; name: string | null }
export type RepInvitation = { id: string; status: 'pending' | 'accepted'; share_profile: boolean; share_introductions: boolean; share_interests: boolean; created_at: string; member_first_name: string }
export type FamilyView = { id: string; member_first_name: string; share_profile: boolean; share_introductions: boolean; share_interests: boolean; profile: ProfileSummary | null; introductions: { first_name: string; since: string }[] | null; interests: { received_pending: number; sent_pending: number } | null }
export type Verification = { id: string; status: 'pending' | 'approved' | 'rejected'; method: 'document' | 'in_person'; document_type: string | null; note: string | null; submitted_at: string; reviewed_at: string | null; has_document: boolean; identity_confirmed: boolean | null; adult_confirmed: boolean | null }
export type ReportKind = 'profile' | 'message' | 'impersonation' | 'safety' | 'other'
export type ModReport = { id: string; kind: ReportKind; reason: string; message_excerpt: string | null; status: string; created_at: string; reviewed_at: string | null; resolution_note: string | null; reported: { public_id: string; first_name: string; age: number; country: string | null; district: string | null; status: string; suspended: boolean; identity_status: IdentityStatus; open_reports: number } | null }
export type ModVerification = { id: string; method: 'document' | 'in_person'; document_type: string | null; document_path: string | null; public_id: string; review_status: ReviewStatus; submitted_at: string; first_name: string; date_of_birth: string; age: number; account_name: string | null; gender: string | null; country: string | null }
export type ModProfile = {
  public_id: string
  first_name: string
  age: number
  gender: string | null
  country: string | null
  district: string | null
  marital_status: string | null
  education: string | null
  occupation: string | null
  height_cm: number | null
  languages: string[]
  about: string | null
  intentions: string | null
  review_status: ReviewStatus
  review_note: string | null
  submitted_at: string | null
  reviewed_at: string | null
  approved_at: string | null
  identity_status: IdentityStatus
  identity_method: 'document' | 'in_person' | null
  age_verified: boolean
  email_confirmed: boolean
  account_name: string | null
  status: MatrimonyStatus
  suspended: boolean
  photo_count: number
  questionnaire_answered: number
  open_reports: number
  pending_verification: boolean
}
export type ModRestriction = { user_id: string; account_name: string | null; created_at: string; reason: string | null; lifted_at: string | null; lift_note: string | null }
export type ModAudit = { action: string; created_at: string; meta: Record<string, unknown> | null; actor: string | null; member: string | null }
export type ModCounts = { pending: number; verifications: number; reports: number; cleanup: number; restrictions: number; documents_enabled: boolean }
export type ModSuspended = { public_id: string; first_name: string; age: number; country: string | null; suspended_at: string; reason: string | null }

const PHOTOS = 'matrimony-photos'
const DOCS = 'matrimony-verification'
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
/** Signed URLs for matrimonial images expire quickly and are never cached between views. */
export const SIGNED_URL_SECONDS = 60

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendlyError(error)
  return data as T
}
const ext = (f: File) => f.type.split('/')[1].replace('jpeg', 'jpg')

export const matrimonyService = {
  async mine(userId: string) {
    const { data, error } = await supabase.from('matrimony_profiles').select('*').eq('user_id', userId).maybeSingle()
    if (error) throw friendlyError(error)
    return data as MyMatrimonyProfile | null
  },
  start: (firstName: string, dob: string, consent: boolean) => call<string>('matrimony_start', { _first_name: firstName, _dob: dob, _consent: consent }),
  saveProfile: (p: Partial<MyMatrimonyProfile>) => call<void>('matrimony_save_profile', { _p: p }),
  saveAnswers: (a: Record<string, unknown>) => call<Answers>('matrimony_save_answers', { _answers: a }),
  savePreferences: (p: Preferences) => call<Preferences>('matrimony_save_preferences', { _prefs: p }),
  submitForReview: () => call<void>('matrimony_submit_for_review'),
  activate: () => call<void>('matrimony_activate'),
  setVisibility: (v: boolean) => call<void>('matrimony_set_visibility', { _visible: v }),
  pause: () => call<void>('matrimony_pause'),
  resume: () => call<void>('matrimony_resume'),
  setAncestorCheck: (on: boolean) => call<void>('matrimony_set_ancestor_check', { _on: on }),
  preview: () => call<Preview>('matrimony_preview'),

  discover: (filters: Filters = {}, limit = 12, offset = 0) => call<MatchCard[]>('matrimony_discover', { _filters: filters, _limit: limit, _offset: offset }),
  view: (pid: string) => call<MatchCard | Preview>('matrimony_view', { _pid: pid }),
  setSaved: (pid: string, saved: boolean) => call<void>('matrimony_set_saved', { _pid: pid, _saved: saved }),
  setDismissed: (pid: string, dismissed: boolean) => call<void>('matrimony_set_dismissed', { _pid: pid, _dismissed: dismissed }),
  saved: () => call<MatchCard[]>('matrimony_saved_list'),
  dismissed: () => call<{ public_id: string; first_name: string; age: number; dismissed_at: string }[]>('matrimony_dismissed_list'),

  sendInterest: (pid: string) => call<string>('matrimony_send_interest', { _pid: pid }),
  withdrawInterest: (id: string) => call<void>('matrimony_withdraw_interest', { _id: id }),
  respond: (id: string, accept: boolean) => call<string | null>('matrimony_respond_interest', { _id: id, _accept: accept }),
  endIntroduction: (id: string) => call<void>('matrimony_end_introduction', { _id: id }),
  interests: (box: 'received' | 'sent') => call<InterestRow[]>('matrimony_interests', { _box: box }),
  introductions: () => call<Introduction[]>('matrimony_introductions_list'),

  conversations: () => call<ConversationRow[]>('matrimony_conversations'),
  conversation: (id: string) => call<ConversationInfo>('matrimony_conversation', { _cid: id }),
  messages: (id: string, before?: string) => call<ChatMessage[]>('matrimony_messages_v2', { _cid: id, _before: before ?? null, _limit: 50 }),
  removeMessage: (id: string, messageId: string, everyone: boolean) => call<void>('matrimony_remove_message', { _cid:id, _mid:messageId, _everyone:everyone }),
  send: (id: string, body: string) => call<string>('matrimony_send_message', { _cid: id, _body: body }),
  markRead: (id: string) => call<void>('matrimony_mark_read', { _cid: id }),
  unreadTotal: () => call<number>('matrimony_unread_total'),

  block: (pid: string) => call<void>('matrimony_block', { _pid: pid }),
  unblock: (pid: string) => call<void>('matrimony_unblock', { _pid: pid }),
  blocked: () => call<{ public_id: string; first_name: string; blocked_at: string }[]>('matrimony_blocked_list'),
  report: (pid: string, kind: ReportKind, reason: string, messageId?: string, block = false) =>
    call<string>('matrimony_report', { _pid: pid, _kind: kind, _reason: reason, _message_id: messageId ?? null, _block: block }),

  // photographs ----------------------------------------------------------------
  myPhotos: () => call<{ id: string; path: string; position: number }[]>('matrimony_my_photos'),
  photosOf: (pid: string) => call<string[]>('matrimony_photos_of', { _pid: pid }),
  async addPhoto(publicId: string, file: File) {
    if (!IMAGE_TYPES.includes(file.type)) throw new Error('Please choose a JPEG, PNG or WebP image.')
    if (file.size > 5 * 1024 * 1024) throw new Error('Photographs must be smaller than 5 MB.')
    file = await optimizeDisplayImage(file, 1600, 0.85)
    const path = `${publicId}/${crypto.randomUUID()}.${ext(file)}`
    const up = await supabase.storage.from(PHOTOS).upload(path, file, { contentType: file.type, cacheControl: '0' })
    if (up.error) throw friendlyError(up.error)
    try {
      return await call<string>('matrimony_add_photo', { _path: path })
    } catch (e) {
      await call<boolean>('matrimony_queue_owned_detached',{_bucket:PHOTOS,_path:path}).catch(()=>false)
      throw e
    }
  },
  async removePhoto(id: string) {
    const path = await call<string>('matrimony_remove_photo', { _id: id })
    await supabase.storage.from(PHOTOS).remove([path])
  },
  /** Short-lived signed URLs; access is re-checked by storage policies on every request. */
  async photoUrls(paths: string[]) {
    if (!paths.length) return {} as Record<string, string>
    const { data } = await supabase.storage.from(PHOTOS).createSignedUrls(paths, SIGNED_URL_SECONDS)
    return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl])) as Record<string, string>
  },
  sharePhotos: (introId: string, share: boolean) => call<void>('matrimony_share_photos', { _intro: introId, _share: share }),

  // identity verification --------------------------------------------------------
  myVerification: () => call<Verification | null>('matrimony_my_verification'),
  documentsEnabled: () => call<boolean>('matrimony_documents_enabled'),
  requestInPerson: () => call<string>('matrimony_request_in_person_verification'),
  async requestVerification(publicId: string, type: string, file: File) {
    if (![...IMAGE_TYPES, 'application/pdf'].includes(file.type)) throw new Error('Please choose a JPEG, PNG, WebP or PDF file.')
    if (file.size > 8 * 1024 * 1024) throw new Error('Documents must be smaller than 8 MB.')
    const path = `${publicId}/${crypto.randomUUID()}.${file.type === 'application/pdf' ? 'pdf' : ext(file)}`
    const up = await supabase.storage.from(DOCS).upload(path, file, { contentType: file.type, cacheControl: '0' })
    if (up.error) throw friendlyError(up.error)
    try {
      return await call<string>('matrimony_request_verification', { _type: type, _path: path })
    } catch (e) {
      await call<boolean>('matrimony_queue_owned_detached',{_bucket:DOCS,_path:path}).catch(()=>false)
      throw e
    }
  },
  /** Withdraws a pending request. A document, if any, is deleted and the deletion confirmed by the server. */
  async cancelVerification() {
    const path = await call<string | null>('matrimony_cancel_verification')
    if (path) await deleteDocument(path)
  },

  // family representatives ---------------------------------------------------------
  inviteRep: (email: string, p: { profile: boolean; introductions: boolean; interests: boolean }) =>
    call<string>('matrimony_invite_rep', { _email: email, _share_profile: p.profile, _share_introductions: p.introductions, _share_interests: p.interests }),
  myReps: () => call<FamilyRep[]>('matrimony_my_reps'),
  repInvitations: () => call<RepInvitation[]>('matrimony_rep_invitations'),
  respondRep: (id: string, accept: boolean) => call<void>('matrimony_respond_rep', { _id: id, _accept: accept }),
  updateRep: (id: string, p: { profile: boolean; introductions: boolean; interests: boolean }) =>
    call<void>('matrimony_update_rep', { _id: id, _share_profile: p.profile, _share_introductions: p.introductions, _share_interests: p.interests }),
  revokeRep: (id: string) => call<void>('matrimony_revoke_rep', { _id: id }),
  familyView: (id: string) => call<FamilyView>('matrimony_family_view', { _id: id }),

  /** Kita Roots shared-ancestor check (see rootsService.ancestorCheck / ancestorConsent). */
  ancestorCheck: (introId: string) => call<import('./roots').AncestorCheck>('matrimony_ancestor_check', { _intro: introId }),

  /** Delete profile transactionally; the server queues media for verified removal. */
  async deleteProfile(publicId: string) {
    await call<void>('matrimony_delete_profile_confirmed',{_expected_public_id:publicId})
  },

  // moderation (platform moderators/admins only; enforced server-side) ---------------
  canModerate: () => call<boolean>('can_moderate_matrimony'),
  modReports: (status: 'pending' | 'actioned' | 'dismissed' = 'pending') => call<ModReport[]>('matrimony_mod_reports', { _status: status }),
  resolveReport: (id: string, decision: 'actioned' | 'dismissed', note: string, suspend: boolean) =>
    call<void>('matrimony_mod_resolve_report', { _id: id, _decision: decision, _note: note, _suspend: suspend }),
  suspend: (pid: string, reason: string) => call<void>('matrimony_mod_suspend', { _pid: pid, _reason: reason }),
  reinstate: (pid: string, note: string) => call<void>('matrimony_mod_reinstate', { _pid: pid, _note: note }),
  modSuspended: () => call<ModSuspended[]>('matrimony_mod_suspended'),
  modVerifications: () => call<ModVerification[]>('matrimony_mod_verifications'),
  modProfiles: (status: ReviewStatus) => call<ModProfile[]>('matrimony_mod_profiles', { _review_status: status }),
  reviewProfile: (pid: string, decision: 'approve' | 'request_changes' | 'reject', note: string) =>
    call<void>('matrimony_mod_review_profile', { _pid: pid, _decision: decision, _note: note }),
  recordInPerson: (pid: string, identity: boolean, adult: boolean, note: string) =>
    call<void>('matrimony_mod_record_in_person', { _pid: pid, _identity: identity, _adult: adult, _note: note }),
  modRestrictions: () => call<ModRestriction[]>('matrimony_mod_restrictions'),
  liftRestriction: (uid: string, note: string) => call<void>('matrimony_mod_lift_restriction', { _uid: uid, _note: note }),
  modAudit: (limit = 100) => call<ModAudit[]>('matrimony_mod_audit', { _limit: limit }),
  modCounts: () => call<ModCounts>('matrimony_mod_counts'),
  modCleanup: () => call<{ path: string; queued_at: string; attempts: number; last_attempt_at: string | null }[]>('matrimony_mod_cleanup_list'),
  setDocumentUploads: (enabled: boolean) => call<void>('matrimony_set_document_uploads', { _enabled: enabled }),
  /** Retries deletion of a queued document; resolves true only when the server confirms it is gone. */
  retryDocumentDeletion: (path: string) => deleteDocument(path),
  async documentUrl(path: string) {
    const { data, error } = await supabase.storage.from(DOCS).createSignedUrl(path, SIGNED_URL_SECONDS)
    if (error) throw friendlyError(error)
    return data.signedUrl
  },
  /**
   * Records the decision first (identity and adult age separately). Any document is then deleted
   * and the deletion confirmed by the server. Returns false if the file could not yet be removed —
   * it stays in the cleanup queue for retry and is never reported as deleted.
   */
  async decideVerification(v: ModVerification, identity: boolean, adult: boolean, note: string) {
    await call<void>('matrimony_mod_decide_verification', { _id: v.id, _identity: identity, _adult: adult, _note: note })
    return v.document_path ? deleteDocument(v.document_path) : true
  },
}

/** Deletes a queued identity document via the Storage API, then asks the server to confirm it is gone. */
async function deleteDocument(path: string): Promise<boolean> {
  await supabase.storage.from(DOCS).remove([path])
  const { data, error } = await supabase.rpc('matrimony_document_cleanup_confirm', { _path: path })
  if (error) return false
  return data === true
}

/** Removes every file in one of the member's private matrimonial folders. */
export async function removeFolder(bucket: string, folder: string) {
  const { data } = await supabase.storage.from(bucket).list(folder, { limit: 100 })
  if (data?.length) await supabase.storage.from(bucket).remove(data.map((f) => `${folder}/${f.name}`))
}
export const MATRIMONY_BUCKETS = { PHOTOS, DOCS }
