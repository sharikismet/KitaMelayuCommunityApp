import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { friendlyError, supabase } from '@/lib/supabase'

/**
 * Kita Roots data access. Every call goes through a SECURITY DEFINER function in
 * 0008_genealogy.sql that checks the caller's role in each tree and returns only permitted fields.
 * The genealogy tables themselves are not readable from the browser. Files live in the private
 * `genealogy-archive` bucket and are shown only through 60-second signed URLs.
 */

export type LivingStatus = 'living' | 'deceased' | 'unknown'
export type DateQual = 'exact' | 'about' | 'before' | 'after' | 'between'
export type TreeRole = 'owner' | 'editor' | 'viewer'
export type RelKind = 'parent_of' | 'spouse_of' | 'sibling_of' | 'other'
export type RelStatus = 'unconfirmed' | 'family_confirmed' | 'document_supported' | 'disputed'
export type LivingConsent = 'basic_only' | 'self' | 'consented' | 'guardian'

export type Person = {
  id: string
  tree_id: string
  given_name: string
  surname: string | null
  gender: 'female' | 'male' | 'other' | null
  living_status: LivingStatus
  protected: boolean
  minor: boolean
  restricted: boolean
  claimed: boolean
  is_me: boolean
  discoverable: boolean
  full: boolean
  version: number
  middle_names?: string | null
  birth_surname?: string | null
  alt_names?: string[]
  birth_year?: number | null
  birth_month?: number | null
  birth_day?: number | null
  birth_qual?: DateQual | null
  birth_year_to?: number | null
  death_year?: number | null
  death_month?: number | null
  death_day?: number | null
  death_qual?: DateQual | null
  death_year_to?: number | null
  birth_place?: string | null
  death_place?: string | null
  burial_place?: string | null
  residence_country?: string | null
  ancestral_country?: string | null
  ancestral_district?: string | null
  ancestral_village?: string | null
  ancestral_place?: string | null
  occupation?: string | null
  education?: string | null
  languages?: string[]
  biography?: string | null
  notes?: string | null
  photo_item?: string | null
  living_consent?: LivingConsent
  is_minor?: boolean
  restricted_by?: 'subject' | 'owner' | 'moderator' | null
  created_at?: string
  updated_at?: string
  tree_name?: string
}

/** Historical record shared with other families (deceased, discoverable). */
export type PublicRecord = {
  id: string
  given_name: string
  middle_names?: string | null
  surname: string | null
  birth_surname?: string | null
  alt_names?: string[]
  gender?: 'female' | 'male' | 'other' | null
  birth_year?: number | null
  birth_qual?: DateQual | null
  death_year?: number | null
  death_qual?: DateQual | null
  birth_place?: string | null
  death_place?: string | null
  burial_place?: string | null
  ancestral_country?: string | null
  ancestral_district?: string | null
  ancestral_village?: string | null
  occupation?: string | null
  parents?: string[]
  spouses?: string[]
  sources?: { kind: string; title: string }[]
  family?: string
  owner_name?: string
  requested_by?: string
  shared_tree?: boolean
  reasons?: string[]
  strength?: 'possible' | 'strong'
}

export type SharedBranchPerson = PublicRecord & { living_status?: LivingStatus }
export type DirectoryRecord = SharedBranchPerson & { directory_tree_id:string; family:string }
export type AccountBranch = { person_id:string;tree_id:string;tree_name:string;other_person_id:string;can_open_full:boolean }
export type DirectoryBranch = {id:string;name:string;contact_member_id:string|null;has_historical_records:boolean;has_shared_people?:boolean;matched_surname?:string}
export type HistoricalTree = { id:string; name:string; contact_member_id?:string|null; persons:SharedBranchPerson[]; relationships:{a:string;b:string;kind:RelKind;subtype:string;status:RelStatus}[] }
export type MemberNameCandidate = { id:string; name:string }

export type Relationship = {
  id: string
  tree_id: string
  a: string
  b: string
  kind: RelKind
  subtype: string
  label: string | null
  status: RelStatus
  start_year: number | null
  end_year: number | null
  notes: string | null
  dispute_note: string | null
  version: number
  created_at: string
  confirmed_at: string | null
  sources: number
  other?: Person
}

export type TreeInfo = {
  id: string
  name: string
  description: string | null
  cover_path: string | null
  branch: 'maternal' | 'paternal' | 'combined' | 'other'
  status: 'active' | 'archived'
  network_participation: boolean
  reference_person: string | null
  created_at: string
  updated_at: string
  role: TreeRole
  owner_name: string
  can_export: boolean
  people?: number
  collaborators?: number
  connections?: number
}

export type LayoutPrefs = { orientation?: 'vertical' | 'horizontal'; mode?: ViewMode; focus?: string | null; view?: 'tree' | 'list'; collapsed?: string[] }
export type ViewMode = 'all' | 'ancestors' | 'descendants' | 'paternal' | 'maternal'

export type TreeData = {
  tree: TreeInfo
  persons: Person[]
  relationships: Relationship[]
  layout: LayoutPrefs
  connections: { person_id: string; status: 'confirmed' | 'disputed' }[]
}

export type PersonDetailData = {
  person: Person
  role: TreeRole
  relationships: Relationship[]
  sources: { id: string; citation_id: string; kind: string; title: string; citation: string | null; note: string | null }[]
  archive: { id: string; kind: string; title: string; file_path: string | null; mime: string | null; year: number | null }[]
  events: { id: string; kind: string; title: string; year: number | null; qual: DateQual | null; place: string | null }[]
  connections: { id: string; status: string; allow_comparison: boolean; other_tree: string; other: PublicRecord }[]
  claim: { id: string; status: string; initiated_by: string; mine: boolean; member_name: string | null } | null
  requests: { id: string; kind: string; details: string | null; status: string; response: string | null; created_at: string }[] | null
  revisions: number
}

export type Revision = { id: number; action: string; entity: string; actor: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; note: string | null; created_at: string; name?: string; kind?: string; status?: string; entity_id?: string }

export type Dashboard = {
  stats: { members: number; generations: number; confirmed_relationships: number; connected_trees: number; historical_records: number; collaborators: number }
  trees: TreeInfo[]
  recent: Person[]
  pending: { invitations: number; connection_requests: number; suggestions: number; comparisons: number }
  confirmed_connections: number
  linked_records: number
  discovery_on: boolean
}

export type Inbox = {
  invitations: { id: string; role: TreeRole; can_export: boolean; message: string | null; created_at: string; tree_name: string; from: string }[]
  transfers: { id: string; tree_id: string; tree_name: string; note: string | null; from: string; created_at: string }[]
  claims_to_confirm: { id: string; created_at: string; tree_name: string; from: string; person: { given_name: string; surname: string | null; birth_year: number | null } }[]
  claims_to_approve: { id: string; created_at: string; tree_id: string; tree_name: string; note: string | null; member: string; person: { id: string; given_name: string; surname: string | null; birth_year: number | null } }[]
  subject_requests: { id: string; kind: string; status: string; details: string | null; created_at: string; tree_id: string; person_id: string; person_name: string; requester: string }[]
  link_requests: number
  comparisons: number
}

export type Collaborators = {
  owner: { user_id: string; name: string }
  collaborators: { user_id: string; name: string; role: TreeRole; can_export: boolean; since: string }[]
  invitations: { id: string; email: string; role: TreeRole; can_export: boolean; created_at: string }[]
  transfer: { id: string; to_user: string; to_name: string; created_at: string } | null
}

export type Suggestion = { id: string; status: string; strength: 'possible' | 'strong'; reasons: string[]; created_at: string; mine: Person; candidate: PublicRecord; family_key: string; request_status: string | null }

export type LinkRequest = {
  id: string
  status: 'pending' | 'info_requested' | 'declined'
  thread: { side: 'source' | 'target'; body: string; at: string }[]
  created_at: string
  updated_at: string
  direction: 'incoming' | 'outgoing'
  needs_my_decision: boolean
  mine: Person
  theirs: PublicRecord
}

export type Connection = {
  id: string
  status: 'confirmed' | 'disputed'
  allow_comparison: boolean
  confirmed_at: string
  dispute_note: string | null
  disputed_by: 'owner' | 'moderator' | null
  my_side_allows: boolean
  can_manage: boolean
  mine: Person
  theirs: PublicRecord
}

export type Network = {
  trees: { id: string; name: string; role: TreeRole; mine: true; people: number; network_participation: boolean }[]
  linked: { id: string; name: string; owner_name: string; mine: false; network_participation: boolean }[]
  edges: { a: string; b: string; confirmed: number; disputed: number }[]
}

export type PathNode = {
  node: { id?: string; name?: string; gender?: string | null; living?: boolean; tree_id?: string; birth_year?: number | null; death_year?: number | null; masked?: boolean; virtual?: boolean; subtype?: string }
  cross_tree: boolean
  edge: string | null
  dir: 'up' | 'down'
}

/** A presented relationship result (calculator, member comparison). */
export type RelationResult = {
  status: 'related' | 'potential' | 'not_found' | 'insufficient' | 'consent_required' | 'unavailable' | 'link_required'
  via?: 'blood' | 'adoption' | 'direct' | 'marriage' | 'none'
  code?: string
  term?: string
  pair?: string
  degree?: number | null
  removed?: number | null
  half?: 'full' | 'half' | 'unknown' | null
  generation_difference?: number
  ga?: number
  gb?: number
  confirmed?: boolean
  shared_ancestors?: number
  explanation?: string
  path?: PathNode[] | null
  other_relationships?: { term: string; pair: string; confirmed: boolean; ga: number; gb: number }[]
  conflicting?: boolean
  truncated?: boolean
  path_shared?: boolean
  you_linked?: boolean
  they_linked?: boolean
  a?: Person
  b?: Person
  same_tree?: boolean
}

export type Comparison = { id: string; status: 'pending' | 'accepted' | 'declined'; direction: 'incoming' | 'outgoing'; other_name: string; i_share_path: boolean; they_share_path: boolean; created_at: string; responded_at: string | null; computed_at: string | null }

export type AncestorCheck = {
  available: boolean
  outcome: 'shared_ancestor' | 'potential' | 'none_found' | 'insufficient' | 'consent_required' | 'unavailable'
  i_allow: boolean
  i_consented: boolean
  they_consented: boolean
  category?: string
  generations?: { you: number; them: number }
  explanation?: string
  disclaimer: string
  reason?: string
  conflicting?: boolean
}

export type SourceRow = { id: string; kind: string; title: string; citation: string | null; notes: string | null; shareable: boolean; archive_item: string | null; created_at: string; citations: { id: string; target_type: string; target_id: string; note: string | null }[] }
export type EventRow = { id: string; kind: string; title: string; description: string | null; year: number | null; month: number | null; day: number | null; qual: DateQual | null; year_to: number | null; place: string | null; place_from: string | null; place_to: string | null; place_id: string | null; people: string[] }
export type PlaceRow = { id: string; kind: string; name: string; historical_name: string | null; country: string | null; province: string | null; district: string | null; town: string | null; year: number | null; year_to: number | null; qual: DateQual | null; notes: string | null; source: string | null; lat: number | null; lng: number | null; person_id: string | null }
export type ArchiveItem = { id: string; tree_id: string; kind: string; album: string | null; title: string; description: string | null; body: string | null; file_path: string | null; mime: string | null; size_bytes: number | null; year: number | null; year_to: number | null; qual: DateQual | null; place: string | null; visibility: 'collaborators' | 'editors'; depicts_living: boolean; consent_basis: string | null; created_at: string; contributor: string; mine: boolean; links: { type: string; id: string }[] }
export type ModReport = { id: string; kind: string; target_type: string; target_id: string; details: string | null; snapshot: Record<string, unknown> | null; status: string; action: string | null; resolution: string | null; created_at: string; resolved_at: string | null; own_report: boolean; state: Record<string, unknown> | null }
export type ExportData = {
  tree: { name: string; description: string | null }
  exported_at: string
  deceased_only: boolean
  persons: (Partial<Person> & { id: string; given_name: string; private?: boolean })[]
  relationships: { a: string; b: string; kind: 'parent_of' | 'spouse_of'; subtype: string; status: RelStatus; start_year: number | null; end_year: number | null }[]
  unsupported: { sibling_or_other: number }
  sources: { id: string; title: string; citation: string | null; kind: string }[]
  citations: { source: string; person: string; note: string | null }[]
}
export type ImportPayload = {
  persons: (Record<string, unknown> & { ref: string; existing?: string })[]
  relationships: { a: string; b: string; kind: 'parent_of' | 'spouse_of'; subtype?: string }[]
  sources: { ref: string; title: string; citation?: string | null; kind?: string }[]
  citations: { source: string; person: string; note?: string | null }[]
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendlyError(error)
  return data as T
}

export const ARCHIVE_BUCKET = 'genealogy-archive'
export const ARCHIVE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
}
export const ARCHIVE_MAX_BYTES = 15 * 1024 * 1024

/** Deletes a queued file through the Storage API, then asks the server to confirm it is really gone. */
async function deleteAndConfirm(path: string | null | undefined): Promise<boolean> {
  if (!path) return true
  await supabase.storage.from(ARCHIVE_BUCKET).remove([path])
  const { data, error } = await supabase.rpc('genealogy_file_cleanup_confirm', { _path: path })
  return !error && data === true
}

export const rootsService = {
  dashboard: () => call<Dashboard>('genealogy_dashboard'),
  treeCount: () => call<number>('genealogy_tree_count'),
  trees: () => call<TreeInfo[]>('genealogy_trees'),
  tree: (id: string) => call<TreeData>('genealogy_tree', { _tree: id }),
  createTree: (d: { name: string; description?: string; branch?: string; self?: { given_name: string; surname?: string; gender?: string; birth_year?: number | null } | null }) =>
    call<string>('genealogy_create_tree', { _d: d }),
  updateTree: (id: string, d: Partial<Pick<TreeInfo, 'name' | 'description' | 'branch' | 'network_participation' | 'reference_person' | 'cover_path'>>) =>
    call<{ stale_cover: string | null }>('genealogy_update_tree', { _tree: id, _d: d }),
  setArchived: (id: string, archived: boolean) => call<void>('genealogy_set_archived', { _tree: id, _archived: archived }),
  async deleteTree(id: string, confirm: string) {
    const paths = await call<string[]>('genealogy_delete_tree', { _tree: id, _confirm: confirm })
    const left: string[] = []
    for (const p of paths ?? []) if (!(await deleteAndConfirm(p))) left.push(p)
    return { remaining: left }
  },
  saveLayout: (id: string, prefs: LayoutPrefs) => call<void>('genealogy_save_layout', { _tree: id, _prefs: prefs }),

  savePerson: (tree: string, id: string | null, d: Record<string, unknown>, version?: number | null) =>
    call<Person>('genealogy_save_person', { _tree: tree, _id: id, _d: d, _version: version ?? null }),
  addMemberRecord:(tree:string,member:string,person:Record<string,unknown>)=>call<Person>('genealogy_add_member_record',{_tree:tree,_member:member,_person:person}),
  deletePerson: (id: string, version?: number | null) => call<void>('genealogy_delete_person', { _id: id, _version: version ?? null }),
  person: (id: string) => call<PersonDetailData>('genealogy_person', { _id: id }),
  addRelative: (o: { anchor: string; relation: 'parent' | 'child' | 'spouse' | 'sibling' | 'other'; person?: Record<string, unknown> | null; existing?: string | null; member?:string|null; subtype?: string | null; status?: RelStatus; coParent?: string | null; sharedParents?: string[] | null; extra?: Record<string, unknown> }) =>
    call<{ person_id: string; relationship_ids: string[] }>(o.member?'genealogy_add_member_relative':'genealogy_add_relative', {
      _anchor: o.anchor,
      _relation: o.relation,
      _person: o.person ?? null,
      ...(o.member?{_member:o.member}:{_existing:o.existing ?? null}),
      _subtype: o.subtype ?? null,
      _status: o.status ?? 'unconfirmed',
      _co_parent: o.coParent ?? null,
      _shared_parents: o.sharedParents?.length ? o.sharedParents : null,
      _d: o.extra ?? {},
    }),
  updateRelationship: (id: string, d: Record<string, unknown>, version?: number | null) => call<Relationship>('genealogy_update_relationship', { _id: id, _d: d, _version: version ?? null }),
  deleteRelationship: (id: string, note?: string) => call<void>('genealogy_delete_relationship', { _id: id, _note: note ?? null }),
  history: (entity: string) => call<Revision[]>('genealogy_history', { _entity: entity }),
  treeHistory: (tree: string) => call<Revision[]>('genealogy_tree_history', { _tree: tree }),

  sources: (tree: string) => call<SourceRow[]>('genealogy_sources', { _tree: tree }),
  saveSource: (tree: string, id: string | null, d: Record<string, unknown>) => call<string>('genealogy_save_source', { _tree: tree, _id: id, _d: d }),
  cite: (source: string, type: 'person' | 'relationship' | 'event', target: string, note?: string) => call<string>('genealogy_cite', { _source: source, _type: type, _target: target, _note: note ?? null }),
  uncite: (citation: string) => call<void>('genealogy_uncite', { _citation: citation }),
  deleteSource: (id: string) => call<void>('genealogy_delete_source', { _id: id }),

  events: (tree: string) => call<EventRow[]>('genealogy_events', { _tree: tree }),
  saveEvent: (tree: string, id: string | null, d: Record<string, unknown>, people: string[]) => call<string>('genealogy_save_event', { _tree: tree, _id: id, _d: d, _people: people }),
  deleteEvent: (id: string) => call<void>('genealogy_delete_event', { _id: id }),
  places: (tree: string) => call<PlaceRow[]>('genealogy_places', { _tree: tree }),
  savePlace: (tree: string, id: string | null, d: Record<string, unknown>) => call<string>('genealogy_save_place', { _tree: tree, _id: id, _d: d }),
  deletePlace: (id: string) => call<void>('genealogy_delete_place', { _id: id }),

  collaborators: (tree: string) => call<Collaborators>('genealogy_collaborators', { _tree: tree }),
  invite: (tree: string, email: string, role: 'editor' | 'viewer', canExport = false, message?: string) =>
    call<void>('genealogy_invite', { _tree: tree, _email: email, _role: role, _can_export: canExport, _message: message ?? null }),
  cancelInvitation: (id: string) => call<void>('genealogy_cancel_invitation', { _id: id }),
  respondInvitation: (id: string, accept: boolean) => call<string>('genealogy_respond_invitation', { _id: id, _accept: accept }),
  setCollaborator: (tree: string, user: string, role: 'editor' | 'viewer', canExport: boolean) =>
    call<void>('genealogy_set_collaborator', { _tree: tree, _user: user, _role: role, _can_export: canExport }),
  removeCollaborator: (tree: string, user: string) => call<void>('genealogy_remove_collaborator', { _tree: tree, _user: user }),
  requestTransfer: (tree: string, to: string, note?: string) => call<string>('genealogy_transfer_request', { _tree: tree, _to: to, _note: note ?? null }),
  cancelTransfer: (id: string) => call<void>('genealogy_transfer_cancel', { _id: id }),
  respondTransfer: (id: string, accept: boolean) => call<void>('genealogy_transfer_respond', { _id: id, _accept: accept }),

  claim: (person: string, note?: string) => call<{ id: string; status: string }>('genealogy_claim', { _person: person, _note: note ?? null }),
  inviteClaim: (person: string, email: string) => call<void>('genealogy_invite_claim', { _person: person, _email: email }),
  respondClaim: (id: string, accept: boolean) => call<void>('genealogy_claim_respond', { _id: id, _accept: accept }),
  revokeClaim: (id: string) => call<void>('genealogy_claim_revoke', { _id: id }),
  myClaims: () => call<{ id: string; status: string; initiated_by: string; created_at: string; person: { id: string; given_name: string; surname: string | null; birth_year: number | null }; tree: { id: string; name: string; role: TreeRole | null; owner_name: string } }[]>('genealogy_my_claims'),
  subjectRequest: (person: string, kind: 'correction' | 'removal' | 'restriction', details: string) => call<string>('genealogy_subject_request', { _person: person, _kind: kind, _details: details }),
  subjectUnrestrict: (person: string) => call<void>('genealogy_subject_unrestrict', { _person: person }),
  resolveSubjectRequest: (id: string, accept: boolean, response: string) => call<void>('genealogy_resolve_subject_request', { _id: id, _accept: accept, _response: response }),
  mySubjectRequests: () => call<{ id: string; kind: string; status: string; details: string | null; response: string | null; created_at: string; person_id: string; person_name: string }[]>('genealogy_my_subject_requests'),
  inbox: () => call<Inbox>('genealogy_inbox'),

  setDiscovery: (on: boolean) => call<void>('genealogy_set_discovery', { _on: on }),
  refreshSuggestions: (tree: string) => call<number>('genealogy_refresh_suggestions', { _tree: tree }),
  suggestions: () => call<Suggestion[]>('genealogy_suggestions_list'),
  dismissSuggestion: (id: string) => call<void>('genealogy_dismiss_suggestion', { _id: id }),
  discover: (q: Record<string, unknown>) => call<PublicRecord[]>('genealogy_discover', { _q: q }),
  directoryBranches: (surname:string)=>call<DirectoryBranch[]>('genealogy_directory_branches',{_surname:surname}),
  branchMatches: (tree:string,person?:string)=>call<DirectoryBranch[]>('genealogy_branch_matches',{_tree:tree,_person:person??null}),
  directorySearch: (surname:string)=>call<DirectoryRecord[]>('genealogy_directory_search',{_surname:surname}),
  directoryPreview: (tree:string)=>call<HistoricalTree>('genealogy_directory_preview',{_tree:tree}),
  directoryState: (tree:string)=>call<boolean>('genealogy_directory_state',{_tree:tree}),
  setDirectory: (tree:string,visible:boolean)=>call<void>('genealogy_set_directory',{_tree:tree,_visible:visible}),
  memberCandidates: (person:string)=>call<MemberNameCandidate[]>('genealogy_member_candidates',{_person:person}),
  accountBranches:(tree:string)=>call<AccountBranch[]>('genealogy_account_branches',{_tree:tree}),
  branchConsent:()=>call<boolean>('genealogy_branch_consent'),
  setBranchConsent:(on:boolean)=>call<void>('genealogy_set_branch_consent',{_on:on}),
  inviteSelectedMember:(person:string,member:string)=>call<void>('genealogy_invite_selected_member',{_person:person,_member:member}),
  inviteClaimMember: (person:string,member:string)=>call<void>('genealogy_invite_claim_member',{_person:person,_member:member}),

  requestLink: (from: string, to: string, message: string, allowComparison: boolean) =>
    call<string>('genealogy_link_request', { _from: from, _to: to, _message: message || null, _allow_comparison: allowComparison }),
  respondLink: (id: string, action: 'approve' | 'decline' | 'request_info', note?: string, allowComparison = true) =>
    call<string>('genealogy_link_respond', { _id: id, _action: action, _note: note ?? null, _allow_comparison: allowComparison }),
  replyLink: (id: string, message: string) => call<void>('genealogy_link_reply', { _id: id, _message: message }),
  cancelLink: (id: string) => call<void>('genealogy_link_cancel', { _id: id }),
  linkRequests: () => call<LinkRequest[]>('genealogy_link_requests'),
  connections: () => call<Connection[]>('genealogy_connections'),
  setLinkComparison: (id: string, allow: boolean) => call<void>('genealogy_link_set_comparison', { _link: id, _allow: allow }),
  revokeLink: (id: string, note?: string) => call<void>('genealogy_link_revoke', { _link: id, _note: note ?? null }),
  disputeLink: (id: string, note: string) => call<void>('genealogy_link_dispute', { _link: id, _note: note }),
  restoreLink: (id: string) => call<void>('genealogy_link_restore', { _link: id }),
  network: () => call<Network>('genealogy_network'),

  calculate: (a: string, b: string) => call<RelationResult>('genealogy_calculate', { _a: a, _b: b }),
  requestComparison: (email: string, sharePath: boolean) => call<void>('genealogy_compare_request', { _email: email, _share_path: sharePath }),
  respondComparison: (id: string, accept: boolean, sharePath: boolean) => call<void>('genealogy_compare_respond', { _id: id, _accept: accept, _share_path: sharePath }),
  setComparisonShare: (id: string, share: boolean) => call<void>('genealogy_compare_set_share', { _id: id, _share: share }),
  revokeComparison: (id: string) => call<void>('genealogy_compare_revoke', { _id: id }),
  comparisonResult: (id: string) => call<RelationResult>('genealogy_compare_result', { _id: id }),
  comparisons: () => call<Comparison[]>('genealogy_comparisons_list'),

  ancestorCheck: (intro: string) => call<AncestorCheck>('matrimony_ancestor_check', { _intro: intro }),
  ancestorConsent: (intro: string, on: boolean) => call<void>('matrimony_ancestor_consent', { _intro: intro, _on: on }),

  archive: (tree: string) => call<ArchiveItem[]>('genealogy_archive', { _tree: tree }),
  /** Uploads to <tree>/<uuid>.<ext> in the private bucket, then registers the item (the server re-validates). */
  async addArchiveItem(tree: string, d: Record<string, unknown>, links: { type: string; id: string }[], file?: File | null) {
    let path: string | null = null
    if (file) {
      const ext = ARCHIVE_TYPES[file.type]
      if (!ext) throw new Error('Unsupported file. Upload a JPEG, PNG, WebP, PDF or an audio recording (MP3, M4A, WebM, Ogg).')
      if (file.size > ARCHIVE_MAX_BYTES) throw new Error('Files must be 15 MB or smaller.')
      path = `${tree}/${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage.from(ARCHIVE_BUCKET).upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw friendlyError(error)
    }
    try {
      return await call<ArchiveItem>('genealogy_add_archive_item', { _tree: tree, _d: { ...d, file_path: path, size_bytes: file?.size ?? null }, _links: links })
    } catch (e) {
      // Registration failed: remove the orphaned upload (allowed for the tree's owner/editors).
      if (path) await supabase.storage.from(ARCHIVE_BUCKET).remove([path])
      throw e
    }
  },
  updateArchiveItem: (id: string, d: Record<string, unknown>, links?: { type: string; id: string }[]) =>
    call<ArchiveItem>('genealogy_update_archive_item', { _id: id, _d: d, _links: links ?? null }),
  /** Returns false if the file could not yet be deleted (it stays queued for retry). */
  async removeArchiveItem(id: string) {
    const path = await call<string | null>('genealogy_remove_archive_item', { _id: id })
    return deleteAndConfirm(path)
  },
  cleanupPending: () => call<{ path: string; queued_at: string; attempts: number }[]>('genealogy_cleanup_pending'),
  retryCleanup: (path: string) => deleteAndConfirm(path),
  async uploadCover(tree: string, file: File) {
    let ext = ARCHIVE_TYPES[file.type]
    if (!ext || !file.type.startsWith('image/')) throw new Error('Please choose a JPEG, PNG or WebP image.')
    if (file.size > 8 * 1024 * 1024) throw new Error('Cover images must be 8 MB or smaller.')
    file = await optimizeDisplayImage(file, 1600)
    ext = ARCHIVE_TYPES[file.type]
    const path = `${tree}/${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from(ARCHIVE_BUCKET).upload(path, file, { contentType: file.type })
    if (error) throw friendlyError(error)
    const res = await call<{ stale_cover: string | null }>('genealogy_update_tree', { _tree: tree, _d: { cover_path: path } })
    if (res?.stale_cover) await deleteAndConfirm(res.stale_cover)
    return path
  },
  /** Short-lived (60 s) signed URLs; unreadable paths resolve to nothing. */
  async signedUrls(paths: (string | null | undefined)[]) {
    const list = [...new Set(paths.filter(Boolean) as string[])]
    const out: Record<string, string> = {}
    if (!list.length) return out
    const { data } = await supabase.storage.from(ARCHIVE_BUCKET).createSignedUrls(list, 60)
    for (const d of data ?? []) if (d.signedUrl && d.path) out[d.path] = d.signedUrl
    return out
  },

  import: (tree: string | null, name: string | null, payload: ImportPayload) =>
    call<{ tree_id: string; persons: number; reused: number; relationships: number; skipped: number; sources: number; citations: number }>('genealogy_import', { _tree: tree, _name: name, _payload: payload }),
  export: (tree: string, deceasedOnly: boolean) => call<ExportData>('genealogy_export', { _tree: tree, _deceased_only: deceasedOnly }),

  report: (type: 'person' | 'relationship' | 'link' | 'claim' | 'archive' | 'tree', target: string, kind: string, details: string) =>
    call<string>('genealogy_report', { _type: type, _target: target, _kind: kind, _details: details }),
  modReports: (status: 'open' | 'closed' | 'all') => call<ModReport[]>('genealogy_mod_reports', { _status: status }),
  modResolve: async (id: string, action: string, note: string) => {
    const path = await call<string | null>('genealogy_mod_resolve', { _id: id, _action: action, _note: note })
    if (path) await deleteAndConfirm(path)
  },
  modAudit: (limit = 100) => call<{ id: number; action: string; target: string | null; meta: Record<string, unknown> | null; created_at: string; actor: string }[]>('genealogy_mod_audit', { _limit: limit }),
  modCleanup: () => call<{ path: string; queued_at: string; attempts: number; last_attempt_at: string | null }[]>('genealogy_mod_cleanup'),
  modCounts: () => call<{ open: number; closed: number; cleanup: number }>('genealogy_mod_counts'),

  /** Before account deletion: delete the member's own tree files (queued server-side) and confirm each. */
  async prepareAccountDeletion() {
    const paths = await call<string[]>('genealogy_prepare_account_deletion')
    for (const p of paths ?? []) await deleteAndConfirm(p)
  },
}
