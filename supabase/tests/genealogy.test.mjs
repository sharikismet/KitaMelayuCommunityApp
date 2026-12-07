// Phase 5 suite — Kita Roots. Controlled fictional families across nine independently owned trees.
// Covers tree permissions, relationship integrity, privacy, account linking, cross-tree linking, the
// connected community genealogy network (scenarios A, B and C), member comparisons, the Kita
// Matrimony shared-ancestor check, GEDCOM import/export and the account lifecycle.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr } = await setup('genealogy')

const U = (n) => `00000000-0000-0000-0000-0000000008${String(n).padStart(2, '0')}`
const [A, B, P, Q, C, R, S, D, F, E, V, O, MOD, ADMIN, OFF, X, G, MOD2] = Array.from({ length: 18 }, (_, i) => U(i + 1))
const names = { [A]: 'Amira', [B]: 'Bilal', [P]: 'Nadia', [Q]: 'Omar', [C]: 'Cassim', [R]: 'Rashid', [S]: 'Sameer', [D]: 'Dilshan', [F]: 'Farah',
  [E]: 'Edward', [V]: 'Vani', [O]: 'Outsider', [MOD]: 'Moderator', [ADMIN]: 'Admin', [OFF]: 'Officer', [X]: 'Xavier', [G]: 'Ghazali', [MOD2]: 'Mod Two' }
const email = (u) => `${names[u].toLowerCase().replace(' ', '')}@example.com`
await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ${Object.entries(names)
  .map(([id, n]) => `('${id}','${n.toLowerCase().replace(' ', '')}@example.com', now(), '{"full_name":"${n} Test"}')`).join(',')};
  insert into user_roles (user_id, role) values ('${ADMIN}','admin'),('${MOD}','moderator'),('${MOD2}','moderator');`)

const j = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`
const one = async (sql) => (await db.query(sql)).rows[0]
const v = async (u, sql) => { const r = await as(u, `select ${sql} as v`); return isErr(r) ? r : r[0].v }
const list = async (u, fn) => { const r = await as(u, `select coalesce(jsonb_agg(x), '[]'::jsonb) v from ${fn} x`); return isErr(r) ? r : r[0].v }
const tree = (u, name, self = { given_name: names[u], surname: 'Test' }) => v(u, `genealogy_create_tree(${j({ name, self })})`)
const person = async (u, t, d) => { const r = await v(u, `genealogy_save_person('${t}', null, ${j(d)}, null)`); return isErr(r) ? r : r.id }
const add = (u, anchor, relation, existing, subtype = null, status = 'family_confirmed', o = {}) =>
  v(u, `genealogy_add_relative('${anchor}', '${relation}', ${o.person ? j(o.person) : 'null'}, ${existing ? `'${existing}'` : 'null'}, ${subtype ? `'${subtype}'` : 'null'}, '${status}', ${o.co ? `'${o.co}'` : 'null'}, ${o.shared ? `array[${o.shared.map((s) => `'${s}'`).join(',')}]::uuid[]` : 'null'}, '{}'::jsonb)`)
const parent = (u, child, par, subtype = 'biological', status = 'family_confirmed') => add(u, child, 'parent', par, subtype, status)
const me = async (u, t) => (await one(`select id from persons where tree_id='${t}' and linked_user_id='${u}'`))?.id
const calc = (u, a, b) => v(u, `genealogy_calculate('${a}', '${b}')`)
const dead = (given_name, surname, extra = {}) => ({ given_name, surname, living_status: 'deceased', ...extra })
const living = (given_name, surname, extra = {}) => ({ given_name, surname, living_status: 'living', ...extra })
const discoverable = async (u, id) => v(u, `genealogy_save_person('${(await one(`select tree_id from persons where id='${id}'`)).tree_id}', '${id}', '{"discoverable": true}'::jsonb, null)`)
const link = async (from, fromId, to, toId, allow = true) => {
  const req = await v(from, `genealogy_link_request('${fromId}', '${toId}', 'We believe these records describe the same ancestor.', ${allow})`)
  if (isErr(req) || from === to) return req
  const r2 = await v(to, `genealogy_link_respond('${req}', 'approve', null, ${allow})`)
  return isErr(r2) ? r2 : req
}
const linkId = async (a, b) => (await one(`select id from genealogy_person_links where person_a = least('${a}'::uuid,'${b}'::uuid) and person_b = greatest('${a}'::uuid,'${b}'::uuid) and status <> 'revoked'`))?.id
const compare = async (a, b, shareA = false, shareB = false) => {
  await as(a, `select genealogy_compare_request('${email(b)}', ${shareA})`)
  const row = await one(`select id from genealogy_comparisons where requester_id='${a}' and recipient_id='${b}' and status='pending'`)
  if (!row) return null
  await as(b, `select genealogy_compare_respond('${row.id}', true, ${shareB})`)
  return row.id
}
const result = (u, id) => v(u, `genealogy_compare_result('${id}')`)
let r

// =========================================================== tree permissions
const TA = await tree(A, 'Kassim family', { given_name: 'Amira', surname: 'Kassim', gender: 'female' })
check('member creates a private family tree starting with themselves', typeof TA === 'string', TA)
const Aself = await me(A, TA)
r = await one(`select status from genealogy_claims where person_id='${Aself}'`)
check('starting with yourself creates a confirmed account link (own consent, own tree)', r?.status === 'confirmed', r)
r = await one(`select is_private, owner_id from family_trees where id='${TA}'`)
check('trees are private by default with one authoritative owner', r.is_private === true && r.owner_id === A, r)
r = await as(null, `select * from family_trees`); check('guests cannot read family trees', isErr(r), r)
r = await as(null, `select genealogy_trees()`); check('guests cannot call genealogy functions', isErr(r), r)
r = await as(O, `select * from persons`); check('members cannot read the persons table directly', isErr(r), r)
r = await as(A, `insert into persons (tree_id, given_name) values ('${TA}', 'Direct')`); check('direct table writes are refused (functions only)', isErr(r), r)
r = await v(O, `genealogy_tree('${TA}')`); check('unrelated members cannot open a private tree', isErr(r) && /not found/i.test(r), r)
r = await v(ADMIN, `genealogy_tree('${TA}')`); check('platform administrators receive no automatic tree access', isErr(r), r)
r = await v(MOD, `genealogy_tree('${TA}')`); check('moderators receive no tree access', isErr(r), r)
// Organisation roles grant nothing.
await db.exec(`insert into associations (id, owner_id, name, verified) values ('00000000-0000-0000-0000-00000000a801', '${OFF}', 'Kita Sports Club', true)`).catch(() => {})
r = await v(OFF, `genealogy_tree('${TA}')`); check('organisation owners/officers get no genealogy access', isErr(r), r)

// Invitations
r = await v(A, `genealogy_invite('${TA}', '${email(E)}', 'editor', false, 'Please help')`); check('owner invites an editor by email', !isErr(r), r)
await v(A, `genealogy_invite('${TA}', '${email(V)}', 'viewer', false, null)`)
r = await v(A, `genealogy_invite('${TA}', 'nobody@example.com', 'viewer', false, null)`)
check('inviting an unknown address gives the same response (no member enumeration)', !isErr(r), r)
r = await one(`select body from notifications where user_id='${E}' and kind='genealogy_invitation'`)
check('invitation notification carries no tree names or genealogy details', r && !/Kassim/.test(r.body), r)
r = await v(E, `genealogy_tree('${TA}')`); check('pending invitees have no access before accepting', isErr(r), r)
r = await v(E, `genealogy_inbox()`); const invE = r.invitations?.[0]
check('invitee sees the invitation in their inbox', invE?.role === 'editor' && invE.tree_name === 'Kassim family', r)
r = await v(O, `genealogy_respond_invitation('${invE.id}', true)`); check('another member cannot accept someone else’s invitation', isErr(r), r)
await v(E, `genealogy_respond_invitation('${invE.id}', true)`)
const invV = (await v(V, `genealogy_inbox()`)).invitations[0]
await v(V, `genealogy_respond_invitation('${invV.id}', true)`)
r = await v(E, `genealogy_tree('${TA}')`); check('accepted editor can open the tree', r?.tree?.role === 'editor', r?.tree)
r = await one(`select count(*)::int n from notifications where user_id='${A}' and title='Invitation accepted'`); check('owner notified when an invitation is accepted', r.n === 2, r)
r = await v(E, `genealogy_invite('${TA}', '${email(O)}', 'viewer', false, null)`); check('editors cannot invite collaborators', isErr(r), r)
r = await v(V, `genealogy_set_collaborator('${TA}', '${V}', 'editor', true)`); check('viewers cannot grant themselves more access', isErr(r) && /owner/i.test(r), r)
r = await v(E, `genealogy_set_collaborator('${TA}', '${E}', 'editor', true)`); check('editors cannot grant themselves export permission', isErr(r), r)

// =========================================================== building a tree (scenario A, member A)
const FA = await person(E, TA, living('Rauf', 'Kassim', { gender: 'male', birth_year: 1965 }))
check('editor adds a family member', typeof FA === 'string', FA)
r = await person(V, TA, living('Nope', 'Viewer')); check('viewer cannot add family members', isErr(r) && /view-only/.test(r), r)
await parent(A, Aself, FA)
const MoA = (await add(A, Aself, 'parent', null, 'biological', 'family_confirmed', { person: living('Sabrina', 'Kassim', { gender: 'female' }) })).person_id
await add(A, FA, 'spouse', MoA, 'spouse')
const GFA = (await add(A, FA, 'parent', null, 'biological', 'family_confirmed', { person: dead('Yusuf', 'Kassim', { gender: 'male', birth_year: 1920, death_year: 1990, ancestral_village: 'Slave Island', ancestral_district: 'Colombo' }) })).person_id
const GMA = (await add(A, FA, 'parent', null, 'biological', 'family_confirmed', { person: dead('Fatima', 'Kassim', { gender: 'female', birth_year: 1925, death_year: 1995, ancestral_village: 'Slave Island' }) })).person_id
await add(A, GFA, 'spouse', GMA, 'spouse')
const GGFA = (await add(A, GFA, 'parent', null, 'biological', 'family_confirmed', { person: dead('Abu', 'Kassim', { gender: 'male', birth_year: 1890 }) })).person_id
// Uncle (full brother of FA) and his child; a half-uncle through a second wife; siblings and half-siblings.
const UA = (await add(A, GFA, 'child', null, 'biological', 'family_confirmed', { co: GMA, person: living('Imran', 'Kassim', { gender: 'male' }) })).person_id
const KA = (await add(A, UA, 'child', null, 'biological', 'family_confirmed', { person: living('Leila', 'Kassim', { gender: 'female' }) })).person_id
const K2 = (await add(A, KA, 'child', null, 'biological', 'family_confirmed', { person: living('Zain', 'Kassim', { gender: 'male', birth_year: 2015 }) })).person_id
const GM2 = (await add(A, GFA, 'spouse', null, 'former_spouse', 'family_confirmed', { person: dead('Mariam', 'Hamid', { gender: 'female' }) })).person_id
const HU = (await add(A, GFA, 'child', null, 'biological', 'family_confirmed', { co: GM2, person: living('Hakim', 'Kassim', { gender: 'male' }) })).person_id
const HC = (await add(A, HU, 'child', null, 'biological', 'family_confirmed', { person: living('Huda', 'Kassim', { gender: 'female' }) })).person_id
const SIS = (await add(A, Aself, 'sibling', null, null, 'family_confirmed', { shared: [FA, MoA], person: living('Sara', 'Kassim', { gender: 'female' }) })).person_id
const M2 = (await add(A, FA, 'spouse', null, 'former_spouse', 'family_confirmed', { person: living('Rina', 'Perera', { gender: 'female' }) })).person_id
const HS = (await add(A, FA, 'child', null, 'biological', 'family_confirmed', { co: M2, person: living('Tariq', 'Kassim', { gender: 'male' }) })).person_id
const before = await one(`select count(*)::int n from persons where tree_id='${TA}'`)
const SIB2 = (await add(A, Aself, 'sibling', null, 'unspecified', 'family_confirmed', { person: living('Nasir', 'Kassim', { gender: 'male' }) })).person_id
r = await one(`select count(*)::int n from persons where tree_id='${TA}'`)
check('adding a sibling with unknown parents never invents an unrecorded parent', r.n === before.n + 1, { before, r })
r = await one(`select kind, subtype from relationships where '${SIB2}' in (person_a, person_b)`)
check('…an explicit sibling relationship is recorded instead', r.kind === 'sibling_of' && r.subtype === 'unspecified', r)
r = await one(`select count(*)::int n from relationships where kind='parent_of' and person_b='${SIS}'`)
check('adding a sibling with chosen shared parents records those parents explicitly', r.n === 2, r)
const AC = (await add(A, Aself, 'child', null, 'adoptive', 'family_confirmed', { person: living('Adam', 'Kassim', { gender: 'male', birth_year: 2012 }) })).person_id
const STEPM = M2

// =========================================================== relationship integrity
r = await v(A, `genealogy_add_relative('${FA}', 'parent', null, '${FA}', 'biological', 'unconfirmed', null, null, '{}'::jsonb)`); check('self-relationships rejected', isErr(r) && /themselves/.test(r), r)
r = await parent(A, Aself, FA); check('duplicate relationships rejected', isErr(r) && /already recorded/.test(r), r)
r = await add(A, MoA, 'spouse', FA, 'spouse'); check('reversed duplicate spouse relationships rejected', isErr(r) && /already recorded/.test(r), r)
r = await parent(A, Aself, GM2); check('a third biological parent is rejected', isErr(r) && /two biological parents/i.test(r), r)
r = await parent(A, FA, Aself); check('direct ancestry cycle rejected (child as parent of its parent)', isErr(r) && /own ancestor/.test(r), r)
r = await parent(A, GGFA, K2); check('indirect cycle rejected (descendant as ancestor of their ancestor)', isErr(r) && /own ancestor/.test(r), r)
const TB = await tree(B, 'Yusuf family')
const Bself = await me(B, TB)
r = await parent(A, Aself, Bself); check('cross-tree relationships without a connection are rejected', isErr(r) && /not in this family tree/.test(r), r)
r = await v(B, `genealogy_add_relative('${Bself}', 'parent', null, '${FA}', 'biological', 'unconfirmed', null, null, '{}'::jsonb)`)
check('a member cannot attach records from someone else’s tree', isErr(r), r)
// Optimistic concurrency
const pv = (await v(A, `genealogy_person('${FA}')`)).person.version
await v(A, `genealogy_save_person('${TA}', '${FA}', '{"occupation":"Teacher"}'::jsonb, ${pv})`)
r = await v(E, `genealogy_save_person('${TA}', '${FA}', '{"occupation":"Clerk"}'::jsonb, ${pv})`)
check('concurrent edits: a stale version is rejected instead of silently overwriting', isErr(r) && /changed this record/.test(r), r)
const relFA = (await one(`select id, version from relationships where kind='parent_of' and person_a='${FA}' and person_b='${Aself}'`))
r = await v(E, `genealogy_update_relationship('${relFA.id}', '{"subtype":"adoptive"}'::jsonb, ${relFA.version})`)
check('editors cannot change a confirmed relationship', isErr(r) && /owner/.test(r), r)
r = await v(E, `genealogy_update_relationship('${relFA.id}', '{"status":"document_supported"}'::jsonb, null)`)
check('editors cannot upgrade a confirmed relationship either', isErr(r), r)
r = await v(A, `genealogy_update_relationship('${relFA.id}', '{"status":"document_supported"}'::jsonb, null)`)
check('document-supported status requires an attached source', isErr(r) && /source/.test(r), r)
const SRC = await v(A, `genealogy_save_source('${TA}', null, ${j({ kind: 'birth_record', title: 'Birth register, Colombo 1998', citation: 'Entry 431' })})`)
await v(A, `genealogy_cite('${SRC}', 'relationship', '${relFA.id}', 'Father named')`)
r = await v(A, `genealogy_update_relationship('${relFA.id}', '{"status":"document_supported"}'::jsonb, null)`)
check('owner marks a relationship document-supported once a source is attached', r?.status === 'document_supported' && r.sources === 1, r)
r = await v(A, `genealogy_save_source('${TA}', null, ${j({ kind: 'dna_test', title: 'x' })})`); check('unknown source kinds rejected', isErr(r), r)

// =========================================================== calculator within one tree
const label = async (a, b) => { const x = await calc(A, a, b); return isErr(x) ? x : x }
r = await label(Aself, FA); check('parent: recorded as father', r.term === 'father' && r.status === 'related', r)
r = await label(Aself, GFA); check('grandparent', r.term === 'grandfather', r)
r = await label(Aself, GGFA); check('great-grandparent', r.term === 'great-grandfather', r)
r = await label(GGFA, Aself); check('great-grandchild (reverse direction)', r.term === 'great-granddaughter' || r.term === 'great-grandchild', r)
r = await label(Aself, SIS); check('full siblings (both parents recorded and shared)', r.term === 'sister' && r.half === 'full', r)
r = await label(Aself, HS); check('half-siblings (one shared parent, other parents recorded and different)', r.term === 'half-brother' && r.half === 'half', r)
r = await label(Aself, SIB2); check('sibling recorded without parents: full or half is not asserted', r.code === 'sibling' && r.half === 'unknown', r)
r = await label(Aself, UA); check('uncle', r.term === 'uncle' && r.code === 'aunt_uncle', r)
r = await label(UA, Aself); check('niece', r.term === 'niece', r)
r = await label(Aself, KA); check('first cousins (shared grandparents)', r.pair === 'first cousins' && r.degree === 1 && r.removed === 0, r)
r = await label(Aself, K2); check('first cousins once removed', r.pair === 'first cousins once removed' && r.removed === 1, r)
r = await label(Aself, HC); check('half-first cousins', r.pair === 'half-first cousins', r)
r = await label(Aself, MoA); check('mother', r.term === 'mother', r)
r = await label(FA, MoA); check('relationship through marriage: spouse', r.via === 'direct' && r.term === 'wife', r)
r = await label(Aself, STEPM); check('step-parent (parent’s spouse who is not a parent)', r.via === 'marriage' && r.term === 'stepmother', r)
r = await label(Aself, AC); check('adoptive relationship recorded explicitly', r.via === 'direct' && /adoptive|son|child/.test(r.term) && r.term.startsWith('adoptive'), r)
r = await label(FA, AC); check('relationship through adoption is labelled as such, never as biological', r.via === 'adoption' && /adoption/.test(r.explanation), r)
const NEW = await person(A, TA, living('Loose', 'Record'))
r = await label(Aself, NEW); check('no recorded connection + little data → insufficient information, never "unrelated"', r.status === 'insufficient' && !/unrelated\./.test(r.explanation), r)
r = await label(GFA, GGFA); check('direct ancestor-descendant handled separately', r.code === 'ancestor', r)
// Multiple biological paths / repeated ancestors: double first cousins (brothers married sisters).
const MGF = (await add(A, MoA, 'parent', null, 'biological', 'family_confirmed', { person: dead('Haji', 'Salleh', { gender: 'male' }) })).person_id
const MGM = (await add(A, MoA, 'parent', null, 'biological', 'family_confirmed', { person: dead('Zubaida', 'Salleh', { gender: 'female' }) })).person_id
const WU = (await add(A, UA, 'spouse', null, 'spouse', 'family_confirmed', { person: living('Wardah', 'Salleh', { gender: 'female' }) })).person_id
await parent(A, WU, MGF); await parent(A, WU, MGM); await parent(A, KA, WU)
r = await label(Aself, KA)
check('multiple biological paths: double first cousins count four distinct shared grandparents once each', r.pair === 'first cousins' && r.shared_ancestors === 4, r)
r = await label(Aself, WU); check('aunt recorded through both blood and marriage resolves to the blood relationship', r.code === 'aunt_uncle', r)
// Disputed edges are excluded
const relUA = await one(`select id from relationships where kind='parent_of' and person_a='${GFA}' and person_b='${UA}'`)
r = await v(E, `genealogy_update_relationship('${relUA.id}', '{"status":"disputed","dispute_note":"Family elders say Imran was adopted"}'::jsonb, null)`)
check('editor disputes a confirmed relationship with an explanation', r?.status === 'disputed', r)
r = await one(`select count(*)::int n from notifications where user_id='${A}' and kind='genealogy_dispute'`); check('owner notified of the dispute', r.n === 1, r)
r = await label(Aself, KA); check('disputed relationships are excluded from calculations (and flagged as conflicting)', r.shared_ancestors === 3 && r.conflicting === true, r)
r = await v(A, `genealogy_history('${relUA.id}')`)
r = await list(A, `genealogy_history('${relUA.id}')`)
check('revision history keeps the original and the dispute (nothing overwritten silently)', r.length >= 2 && r[0].after.status === 'disputed' && r[0].before.status === 'family_confirmed', r.length)
r = await list(V, `genealogy_history('${relUA.id}')`); check('viewers cannot read revision history', isErr(r), r)
await v(A, `genealogy_update_relationship('${relUA.id}', '{"status":"family_confirmed"}'::jsonb, null)`)
// Unconfirmed relationships produce "potential", not "related".
const COUS = (await add(A, UA, 'child', null, 'biological', 'unconfirmed', { person: living('Maybe', 'Kassim') })).person_id
r = await label(Aself, COUS); check('unconfirmed relationships give a potential connection, not a confirmed one', r.status === 'potential' && r.confirmed === false, r)

// Traversal limit: 12 generations
const TL = await tree(X, 'Long line', null)
const chain = []
for (let i = 0; i < 12; i++) chain.push(await person(X, TL, dead(`Gen${i}`, 'Line')))
for (let i = 0; i < 11; i++) await parent(X, chain[i], chain[i + 1])
r = await calc(X, chain[0], chain[9]); check('deep lines resolve (9 generations: 7th great-grandparent)', r.term === '7th great-grandparent', r)
r = await calc(X, chain[0], chain[11]); check('traversal limit reached → insufficient (incomplete), never "no relationship"', r.status === 'insufficient' && r.truncated === true, r)

// =========================================================== privacy & living-person protection
await v(A, `genealogy_save_person('${TA}', '${KA}', '{"birth_year":1992,"birth_month":4,"birth_day":2,"biography":"Private notes"}'::jsonb, null)`)
r = await one(`select biography, birth_month from persons where id='${KA}'`)
check('living person with basic consent: exact birth date and biography are not stored', r.biography === null && r.birth_month === null, r)
r = await v(A, `genealogy_save_person('${TA}', '${KA}', '{"living_consent":"self"}'::jsonb, null)`)
check('owner cannot record "self" consent on behalf of another living person', isErr(r) && /themself/.test(r), r)
await v(A, `genealogy_save_person('${TA}', '${KA}', '{"living_consent":"consented","birth_month":4,"biography":"Architect in Kandy"}'::jsonb, null)`)
r = await v(A, `genealogy_save_person('${TA}', '${K2}', '{"living_consent":"consented","biography":"Child"}'::jsonb, null)`)
check('minors need guardian authorisation, not ordinary consent', isErr(r) && /guardian/.test(r), r)
r = await v(A, `genealogy_save_person('${TA}', '${KA}', '{"discoverable":true}'::jsonb, null)`); check('living people can never be made discoverable', isErr(r), r)
r = await v(E, `genealogy_save_person('${TA}', '${GFA}', '{"discoverable":true}'::jsonb, null)`); check('only the owner can make a record discoverable', isErr(r), r)
const vt = await v(V, `genealogy_tree('${TA}')`)
const vk = vt.persons.find((p) => p.id === KA)
check('viewer sees a consenting living relative without exact dates', vk && vk.birth_year === 1992 && vk.birth_month === undefined && vk.biography === 'Architect in Kandy', vk)
const vf = vt.persons.find((p) => p.id === FA)
check('viewer sees only names and birth year of a living relative without consent', vf && vf.occupation === undefined && vf.protected === true, vf)
check('minors are hidden from viewers (no guardian authorisation)', !vt.persons.some((p) => p.id === K2), vt.persons.length)
check('relationship edges to hidden minors are not exposed', !vt.relationships.some((x) => x.a === K2 || x.b === K2), null)
r = await list(V, `genealogy_trees()`); const vtc = r.find((t) => t.id === TA)
const at = (await list(A, `genealogy_trees()`)).find((t) => t.id === TA)
check('counts exclude hidden records (no inference through counts)', vtc.people === at.people - 2 && at.people > 0, { viewer: vtc.people, owner: at.people })
r = await v(V, `genealogy_person('${K2}')`); check('viewers cannot open a hidden minor directly', isErr(r), r)
const UNK = await person(A, TA, { given_name: 'Unknown status', surname: 'Kassim' })
r = (await v(V, `genealogy_tree('${TA}')`)).persons.find((p) => p.id === UNK)
check('unknown living status is treated as living', r.living_status === 'unknown' && r.protected === true, r)
await v(A, `genealogy_save_person('${TA}', '${K2}', '{"living_consent":"guardian"}'::jsonb, null)`)
r = (await v(V, `genealogy_tree('${TA}')`)).persons.find((p) => p.id === K2)
check('with guardian authorisation the minor appears to viewers with name only', r && r.minor === true && r.birth_year === undefined, r)

// Remove viewer, restore later
await v(A, `genealogy_remove_collaborator('${TA}', '${V}')`)
r = await v(V, `genealogy_tree('${TA}')`); check('revoked collaborators immediately lose access', isErr(r), r)
r = await one(`select count(*)::int n from notifications where user_id='${V}' and kind='genealogy_permissions'`); check('removed collaborator notified', r.n === 1, r)

// =========================================================== ownership transfer
r = await v(A, `genealogy_transfer_request('${TA}', '${O}', null)`); check('ownership can only go to an existing collaborator', isErr(r), r)
const XF = await v(A, `genealogy_transfer_request('${TA}', '${E}', 'You keep the records')`)
r = await one(`select owner_id from family_trees where id='${TA}'`); check('ownership does not move until the recipient accepts', r.owner_id === A, r)
r = await v(O, `genealogy_transfer_respond('${XF}', true)`); check('only the recipient can accept a transfer', isErr(r), r)
await v(E, `genealogy_transfer_respond('${XF}', true)`)
r = await one(`select owner_id, (select role from tree_collaborators where tree_id='${TA}' and user_id='${A}') role from family_trees where id='${TA}'`)
check('accepted transfer: one owner, previous owner kept as editor', r.owner_id === E && r.role === 'editor', r)
r = await one(`select count(*)::int n from audit_logs where action='genealogy.ownership_transferred'`); check('ownership transfer audited', r.n === 1, r)
const XB = await v(E, `genealogy_transfer_request('${TA}', '${A}', null)`)
await v(A, `genealogy_transfer_respond('${XB}', true)`)
r = await one(`select owner_id from family_trees where id='${TA}'`); check('ownership returned through the same safeguarded flow', r.owner_id === A, r)

// =========================================================== account-to-person linking
const BREC = await person(A, TA, living('Bilal', 'Yusuf', { gender: 'male' }))
await v(A, `genealogy_invite_claim('${BREC}', '${email(B)}')`)
r = await one(`select status, user_id from genealogy_claims where person_id='${BREC}'`)
check('owner invitation creates a request that waits for the account holder', r.status === 'pending_member' && r.user_id === B, r)
r = await one(`select linked_user_id from persons where id='${BREC}'`); check('no account is linked before the account holder consents', r.linked_user_id === null, r)
await v(A, `genealogy_invite_claim('${UNK}', 'nobody@example.com')`)
check('claim invitations to unknown addresses are silent (no enumeration)', !(await one(`select 1 x from genealogy_claims where person_id='${UNK}'`)), null)
const BC = (await v(B, `genealogy_inbox()`)).claims_to_confirm[0]
check('account holder sees “Is this you?” with only basic details', BC && BC.person.given_name === 'Bilal', BC)
await v(B, `genealogy_claim_respond('${BC.id}', true)`)
r = await one(`select linked_user_id from persons where id='${BREC}'`); check('account linked only after the account holder accepts', r.linked_user_id === B, r)
r = await v(O, `genealogy_claim('${GFA}', null)`); check('members cannot claim records they cannot see', isErr(r), r)
r = await v(E, `genealogy_claim('${BREC}', null)`); check('a record already linked cannot be claimed by someone else', isErr(r) && /already/.test(r), r)
r = await v(E, `genealogy_claim('${GFA}', null)`); check('deceased records cannot be linked to an account', isErr(r), r)
const EREC = await person(A, TA, living('Edward', 'Test'))
const EC = await v(E, `genealogy_claim('${EREC}', 'This is me')`)
check('member claim waits for the tree owner', EC.status === 'pending_owner', EC)
r = await v(E, `genealogy_claim_respond('${EC.id}', true)`); check('claimant cannot approve their own claim', isErr(r), r)
await v(A, `genealogy_claim_respond('${EC.id}', true)`)
r = await one(`select linked_user_id from persons where id='${EREC}'`); check('owner approval completes the claim', r.linked_user_id === E, r)
const EREC2 = await person(A, TA, living('Edward', 'Again'))
r = await v(E, `genealogy_claim('${EREC2}', null)`); check('one account cannot be two people in the same tree', isErr(r), r)
await v(A, `genealogy_delete_person('${EREC2}', null)`)
// The same consenting person in two trees (B's own tree and A's tree) is supported.
r = await one(`select count(*)::int n from persons where linked_user_id='${B}'`); check('same consenting person appears in multiple authorised trees', r.n === 2, r)
// Conflicting identity claims are rejected: one account cannot become its own ancestor across trees.
const TX = await tree(X, 'Xavier family', null), TZ = await tree(G, 'Ghazali family', null)
const Y0 = await person(X, TX, living('Bilal', 'Elder')), Y1 = await person(X, TX, dead('Yahya', 'Elder', { birth_year: 1930 }))
await parent(X, Y1, Y0)
const Z0 = await person(G, TZ, dead('Yahya', 'Elder', { birth_year: 1930 })), Z1 = await person(G, TZ, living('Zaki', 'Elder'))
await parent(G, Z1, Z0)
await v(G, `genealogy_set_discovery(true)`); await discoverable(G, Z0)
r = await link(X, Y1, G, Z0); check('fixture: deceased records linked across two trees', !isErr(r), r)
await v(X, `genealogy_invite_claim('${Y0}', '${email(B)}')`)
await v(B, `genealogy_claim_respond('${(await v(B, `genealogy_inbox()`)).claims_to_confirm[0].id}', true)`)
await v(G, `genealogy_invite_claim('${Z1}', '${email(B)}')`)
r = await v(B, `genealogy_claim_respond('${(await v(B, `genealogy_inbox()`)).claims_to_confirm[0].id}', true)`)
check('a claim that would make an account its own ancestor across trees is rejected', isErr(r) && /ancestor/.test(r), r)
r = await one(`select linked_user_id from persons where id='${Z1}'`); check('…and nothing is linked', r.linked_user_id === null, r)
const YC = await one(`select id from genealogy_claims where person_id='${Y0}' and status='confirmed'`)
await v(B, `genealogy_claim_revoke('${YC.id}')`)
r = await one(`select linked_user_id from persons where id='${Y0}'`); check('the account holder can revoke their own link', r.linked_user_id === null, r)

// =========================================================== Scenario A — shared grandparents
const MB = (await add(B, Bself, 'parent', null, 'biological', 'family_confirmed', { person: living('Zarina', 'Yusuf', { gender: 'female' }) })).person_id
const GFB = (await add(B, MB, 'parent', null, 'biological', 'family_confirmed', { person: dead('Yoosuf', 'Kasim', { gender: 'male', birth_year: 1921, death_year: 1990, ancestral_village: 'Slave Island', ancestral_district: 'Colombo' }) })).person_id
const GMB = (await add(B, MB, 'parent', null, 'biological', 'family_confirmed', { person: dead('Fathima', 'Kasim', { gender: 'female', birth_year: 1925, death_year: 1996, ancestral_village: 'Slave Island' }) })).person_id
await v(B, `genealogy_set_discovery(true)`)
await discoverable(B, GFB); await discoverable(B, GMB)
r = await list(A, `genealogy_suggestions_list()`)
const sugGF = r.find((s) => s.candidate.id === GFB)
check('persistent suggestion generated when matching discoverable records appear', !!sugGF, r.map((s) => s.candidate.given_name))
check('suggestion explains why (historical spellings, years, village) without a percentage', sugGF && sugGF.reasons.includes('Matching full name') && sugGF.reasons.includes('Matching ancestral village or town') && !JSON.stringify(sugGF).includes('%') && sugGF.strength === 'strong', sugGF)
check('discoverable record shows no exact dates or private fields', sugGF && sugGF.candidate.birth_month === undefined && sugGF.candidate.notes === undefined, sugGF?.candidate)
const notesBefore = await one(`select count(*)::int n from notifications where user_id='${A}' and kind='genealogy_suggestion'`)
await v(B, `genealogy_save_person('${TB}', '${GFB}', '{"occupation":"Tailor"}'::jsonb, null)`)
r = await one(`select count(*)::int n from notifications where user_id='${A}' and kind='genealogy_suggestion'`)
check('no duplicate notifications when a suggested record is updated', r.n === notesBefore.n && notesBefore.n === 1, { before: notesBefore, r })
r = await list(B, `genealogy_suggestions_list()`); check('the other family sees nothing about A’s private records', !r.some((s) => s.candidate.id === GFA), r.length)
// Surname alone is weak evidence.
r = await list(A, `genealogy_discover(${j({ surname: 'Kasim' })})`); check('surname-only searches are refused', isErr(r) && /surname alone/.test(r), r)
r = await list(A, `genealogy_discover(${j({ given_name: 'Yusuf', surname: 'Kassim', birth_year: 1920 })})`)
check('discovery finds authorised deceased ancestors across spellings', Array.isArray(r) && r.some((x) => x.id === GFB) && !r.some((x) => x.id === MB), r)
r = await list(A, `genealogy_discover(${j({ given_name: 'Zarina', surname: 'Yusuf' })})`); check('living people never appear in discovery', Array.isArray(r) && r.length === 0, r)
r = await list(O, `genealogy_discover(${j({ given_name: 'Fathima', village: 'Slave Island' })})`)
check('discovery results reveal no tree, owner or living relatives', Array.isArray(r) && r.length >= 1 && !JSON.stringify(r).includes('Zarina') && !JSON.stringify(r).includes('Yusuf family'), r)
// Unconfirmed match → no relationship yet
const CAB = await compare(A, B, true, true)
r = await result(A, CAB); check('before ancestor identities are confirmed, the comparison finds no confirmed relationship', r.status !== 'related', r)
r = await v(A, `genealogy_link_request('${GFA}', '${GFB}', 'Same Yusuf?', true)`)
const LR1 = r
r = await v(A, `genealogy_link_respond('${LR1}', 'approve', null, true)`); check('requester cannot approve the other family’s side', isErr(r), r)
r = await v(O, `genealogy_link_respond('${LR1}', 'approve', null, true)`); check('unauthorised members cannot approve link requests', isErr(r), r)
await v(B, `genealogy_invite('${TB}', '${email(E)}', 'editor', false, null)`)
const invTB = (await v(E, `genealogy_inbox()`)).invitations[0]; await v(E, `genealogy_respond_invitation('${invTB.id}', true)`)
r = await v(E, `genealogy_link_respond('${LR1}', 'approve', null, true)`); check('editors cannot approve tree connections (owner only)', isErr(r), r)
r = await list(B, `genealogy_link_requests()`); const inc = r.find((x) => x.id === LR1)
check('target owner reviews both records side by side', inc?.direction === 'incoming' && inc.theirs.given_name === 'Yusuf' && inc.mine.given_name === 'Yoosuf', inc)
await v(B, `genealogy_link_respond('${LR1}', 'request_info', 'Do you have his burial record?', true)`)
r = await v(A, `genealogy_link_reply('${LR1}', 'Kuppiyawatte cemetery, 1990')`); check('requester answers a request for more information', !isErr(r), r)
r = await v(B, `genealogy_link_respond('${LR1}', 'approve', null, true)`); check('second owner approves → connection confirmed', r === 'approved', r)
r = await v(A, `genealogy_tree('${TB}')`); check('a confirmed connection grants no access to the other tree', isErr(r), r)
r = await one(`select owner_id from family_trees where id='${TB}'`); check('no ownership change on either tree', r.owner_id === B, r)
r = await result(A, CAB)
check('Scenario A (one grandparent linked; other records may be duplicates): first cousins, full/half unknown', r.status === 'related' && r.pair === 'first cousins' && r.half === 'unknown', r)
await link(A, GMA, B, GMB)
r = await result(A, CAB)
check('Scenario A (both grandparents linked): first cousins', r.status === 'related' && r.pair === 'first cousins' && r.half === 'full', r)
check('duplicate ancestor records do not inflate the result (2 shared grandparents, not 4)', r.shared_ancestors === 2, r.shared_ancestors)
check('explanation in plain language', /first cousins because you share recorded grandparents|first cousins because your/.test(r.explanation), r.explanation)
check('path shared by both members is disclosed with linked duplicates merged', Array.isArray(r.path) && r.path.length === 5 && r.path.some((n) => n.cross_tree), r.path)
r = await result(B, CAB); check('the other member sees the same relationship from their side', r.pair === 'first cousins', r)
 // Internal engine regression checks: a restricted record cannot be a seed or an identity bridge.
 await db.exec(`update persons set restricted=true, restricted_by='owner' where id='${GFB}'`)
 r = await one(`select count(*)::int n from genealogy_walk(array['${GFB}'::uuid],array['${TB}'::uuid],false,10)`)
 check('restricted record cannot seed relationship traversal', r.n===0, r)
 r = await one(`select coalesce(cardinality(genealogy_cluster_members('${GFA}',array['${TA}'::uuid,'${TB}'::uuid])),0) n`)
 check('restricted duplicate is excluded from identity cluster', r.n===1, r)
 await db.exec(`update persons set restricted=false, restricted_by=null, discoverable=true where id='${GFB}'`)
 r = await result(A,CAB)
 check('restored record is included after graph cache invalidation', r.status==='related' && r.half==='full', r)


// =========================================================== Scenario B — missing generation from a third tree
const TP = await tree(P, 'Bongso (paternal)', { given_name: 'Nadia', surname: 'Bongso', gender: 'female' })
const TQ = await tree(Q, 'Bongso (maternal)', { given_name: 'Omar', surname: 'Latiff', gender: 'male' })
const TC = await tree(C, 'Bongso archive', null)
const Pself = await me(P, TP), Qself = await me(Q, TQ)
const FP = (await add(P, Pself, 'parent', null, 'biological', 'family_confirmed', { person: living('Rizwan', 'Bongso', { gender: 'male' }) })).person_id
const ISM_P = (await add(P, FP, 'parent', null, 'biological', 'family_confirmed', { person: dead('Ismail', 'Bongso', { gender: 'male', birth_year: 1900, ancestral_village: 'Hambantota' }) })).person_id
const MQ = (await add(Q, Qself, 'parent', null, 'biological', 'family_confirmed', { person: living('Salma', 'Bongso', { gender: 'female' }) })).person_id
const IBR_Q = (await add(Q, MQ, 'parent', null, 'biological', 'family_confirmed', { person: dead('Ibrahim', 'Bongso', { gender: 'male', birth_year: 1903, ancestral_village: 'Hambantota' }) })).person_id
const ISM_C = await person(C, TC, dead('Ismail', 'Bongso', { gender: 'male', birth_year: 1900, ancestral_village: 'Hambantota' }))
const IBR_C = await person(C, TC, dead('Ibrahim', 'Bongso', { gender: 'male', birth_year: 1903, ancestral_village: 'Hambantota' }))
const HAS_C = await person(C, TC, dead('Hassan', 'Bongso', { gender: 'male', birth_year: 1870 }))
const KHA_C = await person(C, TC, dead('Khadija', 'Bongso', { gender: 'female', birth_year: 1875 }))
for (const k of [ISM_C, IBR_C]) { await parent(C, k, HAS_C); await parent(C, k, KHA_C) }
await v(C, `genealogy_set_discovery(true)`)
await discoverable(C, ISM_C); await discoverable(C, IBR_C)
r = await link(P, ISM_P, C, ISM_C); check('P links their grandfather to the third tree (both owners approve)', !isErr(r), r)
r = await link(Q, IBR_Q, C, IBR_C); check('Q links their grandfather to the third tree (both owners approve)', !isErr(r), r)
const CPQ = await compare(P, Q, true, true)
r = await result(P, CPQ)
check('missing intermediate permission (third tree not participating) → insufficient, not "none"', r.status === 'insufficient', r)
await v(C, `genealogy_update_tree('${TC}', '{"network_participation": true}'::jsonb)`)
r = await result(P, CPQ)
check('Scenario B: second cousins through the third tree’s confirmed records', r.status === 'related' && r.pair === 'second cousins' && r.half === 'full', r)
check('Scenario B explanation: “your grandfathers were brothers”', r.explanation === 'You are recorded as second cousins because your grandfathers were brothers.', r.explanation)
check('intermediate tree records stay masked (no names from the third tree)', !JSON.stringify(r).includes('Hassan') && !JSON.stringify(r).includes('Khadija') && r.path.some((n) => n.node.masked), r.path)
check('neither member had to recreate the third tree', (await one(`select count(*)::int n from persons where tree_id in ('${TP}','${TQ}')`)).n === 6, null)
r = await v(P, `genealogy_tree('${TC}')`); check('no transitive access to the intermediate tree', isErr(r), r)
r = await v(Q, `genealogy_network()`)
check('network view shows only own trees and directly connected trees', r.trees.length === 1 && r.linked.length === 1 && !JSON.stringify(r).includes(TP), r)
// Unconfirmed edge in the intermediate tree → potential
const relIbr = await one(`select id from relationships where person_a='${HAS_C}' and person_b='${IBR_C}'`)
const relIbr2 = await one(`select id from relationships where person_a='${KHA_C}' and person_b='${IBR_C}'`)
await v(C, `genealogy_update_relationship('${relIbr.id}', '{"status":"unconfirmed"}'::jsonb, null)`)
await v(C, `genealogy_update_relationship('${relIbr2.id}', '{"status":"unconfirmed"}'::jsonb, null)`)
r = await result(P, CPQ); check('relationship results recalculated after corrections (now potential)', r.status === 'potential', r)
await v(C, `genealogy_update_relationship('${relIbr.id}', '{"status":"family_confirmed"}'::jsonb, null)`)
await v(C, `genealogy_update_relationship('${relIbr2.id}', '{"status":"family_confirmed"}'::jsonb, null)`)
// Comparison-authorisation on a link
const LQ = await linkId(IBR_Q, IBR_C)
await v(C, `genealogy_link_set_comparison('${LQ}', false)`)
r = await result(P, CPQ); check('withdrawing comparison permission on a connection excludes it (insufficient)', r.status === 'insufficient', r)
await v(C, `genealogy_link_set_comparison('${LQ}', true)`)
r = await v(P, `genealogy_link_set_comparison('${LQ}', false)`); check('only owners on either side of a connection can change its permissions', isErr(r), r)
// Disputed identity
await v(C, `genealogy_link_dispute('${LQ}', 'Different Ibrahim — dates do not match the register')`)
r = await result(P, CPQ); check('disputed ancestor identities are excluded (insufficient / conflicting)', r.status === 'insufficient', r)
r = await v(Q, `genealogy_link_restore('${LQ}')`); check('only the owner who disputed can restore', isErr(r), r)
await v(C, `genealogy_link_restore('${LQ}')`)
r = await result(P, CPQ); check('restored connection counts again', r.pair === 'second cousins', r)

// =========================================================== Scenario C — multiple intermediate trees
const TR = await tree(R, 'Jumat (R)', { given_name: 'Rashid', surname: 'Jumat', gender: 'male' })
const TS = await tree(S, 'Jumat (S)', { given_name: 'Sameer', surname: 'Jumat', gender: 'male' })
const TD = await tree(D, 'Jumat elders', null)
const TE = await tree(F, 'Abdullah line', null)
const Rself = await me(R, TR), Sself = await me(S, TS)
const FR = (await add(R, Rself, 'parent', null, 'biological', 'family_confirmed', { person: living('Faiz', 'Jumat', { gender: 'male' }) })).person_id
const MUSA_R = (await add(R, FR, 'parent', null, 'biological', 'family_confirmed', { person: dead('Musa', 'Jumat', { gender: 'male', birth_year: 1890 }) })).person_id
const FS = (await add(S, Sself, 'parent', null, 'biological', 'family_confirmed', { person: living('Fahim', 'Jumat', { gender: 'male' }) })).person_id
const HAR_S = (await add(S, FS, 'parent', null, 'biological', 'family_confirmed', { person: dead('Harun', 'Jumat', { gender: 'male', birth_year: 1893 }) })).person_id
const MUSA_D = await person(D, TD, dead('Musa', 'Jumat', { gender: 'male', birth_year: 1890 }))
const ABD_D = await person(D, TD, dead('Abdullah', 'Jumat', { gender: 'male', birth_year: 1860 }))
await parent(D, MUSA_D, ABD_D)
const ABD_E = await person(F, TE, dead('Abdullah', 'Jumat', { gender: 'male', birth_year: 1860 }))
const HAR_E = await person(F, TE, dead('Harun', 'Jumat', { gender: 'male', birth_year: 1893 }))
await parent(F, HAR_E, ABD_E)
for (const [u, t, ids] of [[D, TD, [MUSA_D, ABD_D]], [F, TE, [ABD_E, HAR_E]]]) {
  await v(u, `genealogy_set_discovery(true)`)
  await v(u, `genealogy_update_tree('${t}', '{"network_participation": true}'::jsonb)`)
  for (const id of ids) await discoverable(u, id)
}
await link(R, MUSA_R, D, MUSA_D)
await link(D, ABD_D, F, ABD_E)
await link(S, HAR_S, F, HAR_E)
const CRS = await compare(R, S)
r = await result(R, CRS)
check('Scenario C: relationship found across two intermediate trees (second cousins)', r.status === 'related' && r.code === 'cousin' && r.degree === 2, r)
check('Scenario C: full/half not asserted when only one shared ancestor is recorded', r.half === 'unknown' && r.pair === 'second cousins', r.half)
check('Scenario C: without both members sharing, no path and no names are returned', r.path == null && !JSON.stringify(r).includes('Abdullah') && !JSON.stringify(r).includes('Musa'), r)
check('Scenario C: generic explanation without identities', /share recorded great-grandparents/.test(r.explanation), r.explanation)
r = await v(R, `genealogy_tree('${TE}')`); check('Scenario C: no access to either intermediate tree', isErr(r) && isErr(await v(S, `genealogy_tree('${TD}')`)), r)
// Cross-tree cycle: Harun (TE) as the same person as Abdullah (TD) would make him his own father.
r = await link(F, HAR_E, D, ABD_D)
check('cross-tree ancestry cycles are rejected when linking', isErr(r) && /cycle/.test(r), r)
// Revocation invalidates
await v(F, `genealogy_link_revoke('${await linkId(ABD_D, ABD_E)}', 'Not the same person after all')`)
r = await result(R, CRS); check('revoked connections stop counting (result recalculated)', r.status !== 'related', r)
r = await one(`select count(*)::int n from notifications where user_id='${D}' and title='Family connection revoked'`); check('other owner notified of the revocation', r.n === 1, r)
r = await one(`select count(*)::int n from audit_logs where action in ('genealogy.link_confirmed','genealogy.link_revoked','genealogy.link_disputed')`)
check('significant linking decisions are audited', r.n >= 7, r)
await link(D, ABD_D, F, ABD_E)
r = await result(R, CRS); check('a fresh confirmed connection restores the result', r.status === 'related', r)

// =========================================================== member comparisons
r = await v(O, `genealogy_compare_result('${CAB}')`); check('outsiders cannot read a comparison', isErr(r), r)
await as(A, `select genealogy_compare_request('${email(V)}', false)`)
const CAV = (await one(`select id from genealogy_comparisons where requester_id='${A}' and recipient_id='${V}'`)).id
r = await result(A, CAV); check('comparison waits for both members’ consent', r.status === 'consent_required', r)
r = await v(A, `genealogy_compare_respond('${CAV}', true, false)`); check('requester cannot accept on the other member’s behalf', isErr(r), r)
await v(V, `genealogy_compare_respond('${CAV}', true, false)`)
r = await result(A, CAV); check('confirmed account links are required on both sides', r.status === 'link_required' && r.they_linked === false, r)
await v(A, `genealogy_compare_revoke('${CAV}')`)
r = await result(V, CAV); check('withdrawn consent prevents further comparisons', r.status === 'unavailable', r)
r = await as(O, `select genealogy_compare_request('unknown@example.com', false)`); check('requests to unknown addresses look identical (no enumeration)', !isErr(r), r)
let thr = null
for (let i = 0; i < 11; i++) { const x = await as(O, `select genealogy_compare_request('nobody${i}@example.com', false)`); if (isErr(x)) thr = x }
check('comparison requests are rate limited', thr && /Too many/.test(thr), thr)
await v(A, `genealogy_compare_set_share('${CAB}', false)`)
r = await result(B, CAB); check('either member can withdraw path sharing; result falls back to the category only', r.pair === 'first cousins' && r.path == null, r)

// =========================================================== Kita Matrimony shared-ancestor check
const ans = { timeline: '1_2y', reasons: ['family'], v_trust: 5, children: 'want', smoking: 'non_smoker', hobbies: ['reading'], social: 'balanced' }
const mpid = async (u) => (await one(`select public_id from matrimony_profiles where user_id='${u}'`)).public_id
for (const [u, g, seek] of [[P, 'female', 'male'], [Q, 'male', 'female']]) {
  await as(u, `select matrimony_start('${names[u]}', (current_date - interval '28 years')::date, true)`)
  await as(u, `select matrimony_save_profile(${j({ gender: g, country: 'Sri Lanka', district: 'Colombo', marital_status: 'never_married', education: 'bachelors', about: 'Kind and family minded.' })})`)
  await as(u, `select matrimony_save_preferences(${j({ gender: seek, age_min: 20, age_max: 45 })})`)
  await as(u, `select matrimony_save_answers(${j(ans)})`)
  await as(u, `select matrimony_submit_for_review()`)
  await as(MOD, `select matrimony_mod_record_in_person('${await mpid(u)}', true, true, 'Checked NIC in person at the Kita office')`)
  await as(MOD, `select matrimony_mod_review_profile('${await mpid(u)}', 'approve', '')`)
  await as(u, `select matrimony_activate()`); await as(u, `select matrimony_set_visibility(true)`)
}
const INT = await v(Q, `matrimony_send_interest('${await mpid(P)}')`)
const INTRO = await v(P, `matrimony_respond_interest('${INT}', true)`)
check('matrimonial introduction established for the check', typeof INTRO === 'string', INTRO)
const compatBefore = (await v(P, `matrimony_view('${await mpid(Q)}')`))
r = await v(P, `matrimony_ancestor_check('${INTRO}')`); check('consent required before any shared-ancestor check', r.outcome === 'consent_required', r)
r = await v(P, `matrimony_ancestor_consent('${INTRO}', true)`); check('the general preference must be on before consenting to a specific check', isErr(r) && /settings/.test(r), r)
await v(P, `matrimony_set_ancestor_check(true)`); await v(P, `matrimony_ancestor_consent('${INTRO}', true)`)
r = await one(`select count(*)::int n from notifications where user_id='${Q}' and kind='matrimony_ancestor'`); check('the other member receives a consent request notification', r.n === 1, r)
r = await v(P, `matrimony_ancestor_check('${INTRO}')`); check('one-sided consent is not enough', r.outcome === 'consent_required' && r.i_consented && !r.they_consented, r)
await v(Q, `matrimony_set_ancestor_check(true)`); await v(Q, `matrimony_ancestor_consent('${INTRO}', true)`)
r = await v(P, `matrimony_ancestor_check('${INTRO}')`)
check('matrimony: confirmed shared ancestor found through the multi-tree network', r.outcome === 'shared_ancestor' && r.category === 'second cousins', r)
check('matrimony: generation distance only', r.generations.you === 3 && r.generations.them === 3, r.generations)
check('matrimony: no names, records, trees or paths are disclosed', !/Ismail|Ibrahim|Hassan|Bongso|Rizwan|Salma/.test(JSON.stringify(r)) && r.path === undefined, r)
check('matrimony: clear disclaimer (not genetic or medical advice, not a guarantee)', /not genetic testing/.test(r.disclaimer) && /never guarantees/.test(r.disclaimer), r.disclaimer)
r = await one(`select status from matrimony_introductions where id='${INTRO}'`); check('a recorded family connection never ends or rejects the introduction', r.status === 'active', r)
const compatAfter = await v(P, `matrimony_view('${await mpid(Q)}')`)
check('compatibility percentage is unchanged by the genealogy check', JSON.stringify(compatBefore.compatibility) === JSON.stringify(compatAfter.compatibility), { b: compatBefore.compatibility, a: compatAfter.compatibility })
r = await v(O, `matrimony_ancestor_check('${INTRO}')`); check('non-participants cannot run the check', isErr(r), r)
// Adoptive relationships are not biological ancestry
const relMQ = await one(`select id from relationships where person_a='${IBR_Q}' and person_b='${MQ}'`)
await v(Q, `genealogy_update_relationship('${relMQ.id}', '{"subtype":"adoptive"}'::jsonb, null)`)
r = await v(P, `matrimony_ancestor_check('${INTRO}')`); check('adoptive relationships are excluded from the biological comparison', r.outcome !== 'shared_ancestor', r)
await v(Q, `genealogy_update_relationship('${relMQ.id}', '{"subtype":"biological"}'::jsonb, null)`)
await v(C, `genealogy_link_dispute('${LQ}', 'Checking the register again')`)
r = await v(P, `matrimony_ancestor_check('${INTRO}')`); check('disputed records → insufficient or conflicting information', r.outcome === 'insufficient', r)
await v(C, `genealogy_link_restore('${LQ}')`)
await v(Q, `matrimony_set_ancestor_check(false)`)
r = await v(P, `matrimony_ancestor_check('${INTRO}')`); check('withdrawn consent prevents further checks', r.outcome === 'consent_required', r)
await v(Q, `matrimony_set_ancestor_check(true)`); await v(Q, `matrimony_ancestor_consent('${INTRO}', true)`)
await as(P, `select matrimony_block('${await mpid(Q)}')`)
r = await v(Q, `matrimony_ancestor_check('${INTRO}')`); check('blocking makes the check unavailable', r.outcome === 'unavailable' || isErr(r), r)

// =========================================================== archive & storage
const photo = `${TA}/11111111-1111-1111-1111-111111111111.jpg`
r = await as(V, `insert into storage.objects (bucket_id, name) values ('genealogy-archive','${photo}')`); check('non-collaborators cannot upload to a tree folder', isErr(r), r)
r = await as(E, `insert into storage.objects (bucket_id, name) values ('genealogy-archive','${TA}/x.exe')`); check('executable or unknown file types are refused', isErr(r), r)
r = await as(E, `insert into storage.objects (bucket_id, name) values ('genealogy-archive','${photo}')`); check('editors upload to the private archive', !isErr(r), r)
const ITEM = await v(E, `genealogy_add_archive_item('${TA}', ${j({ kind: 'photo', title: 'Wedding, 1950', file_path: photo, size_bytes: 120000, year: 1950, qual: 'about', visibility: 'editors' })}, ${j([{ type: 'person', id: GFA }])})`)
check('archive item registered with links to family members', ITEM?.id && ITEM.links.length === 1, ITEM)
r = await v(E, `genealogy_add_archive_item('${TA}', ${j({ kind: 'photo', title: 'Missing', file_path: `${TA}/22222222-2222-2222-2222-222222222222.jpg` })}, '[]'::jsonb)`)
check('items can only reference files that were actually uploaded', isErr(r), r)
r = await v(E, `genealogy_add_archive_item('${TA}', ${j({ kind: 'memory', title: 'Grandmother’s kitchen', body: 'She made watalappan every Eid.', depicts_living: true })}, '[]'::jsonb)`)
check('items depicting living people need a recorded consent basis', isErr(r) && /agreed/.test(r), r)
await v(A, `genealogy_invite('${TA}', '${email(V)}', 'viewer', false, null)`)
await v(V, `genealogy_respond_invitation('${(await v(V, `genealogy_inbox()`)).invitations[0].id}', true)`)
r = await as(V, `select name from storage.objects where name='${photo}'`); check('viewers cannot read editors-only files', Array.isArray(r) && r.length === 0, r)
r = await as(E, `select name from storage.objects where name='${photo}'`); check('editors can read (signed URLs are created from this policy)', Array.isArray(r) && r.length === 1, r)
r = await as(O, `select name from storage.objects where name='${photo}'`); check('outsiders cannot read archive files', Array.isArray(r) && r.length === 0, r)
r = await as(MOD, `select name from storage.objects where name='${photo}'`); check('moderators cannot read archive files without a report', Array.isArray(r) && r.length === 0, r)
const gone = await v(E, `genealogy_remove_archive_item('${ITEM.id}')`)
r = await v(E, `genealogy_file_cleanup_confirm('${gone}')`); check('cleanup is not confirmed while the file still exists', r === false, r)
r = await one(`select attempts from genealogy_file_cleanup where path='${photo}'`); check('failed cleanup attempts are counted for retry', r.attempts === 1, r)
r = await as(E, `delete from storage.objects where name='${photo}'`); check('queued files can be deleted by the tree’s editors', !isErr(r), r)
r = await v(E, `genealogy_file_cleanup_confirm('${gone}')`); check('cleanup confirmed only after the file is gone', r === true, r)

// =========================================================== export
r = await v(V, `genealogy_export('${TA}', false)`); check('export requires owner authorisation', isErr(r) && /permission/.test(r), r)
const ex = await v(A, `genealogy_export('${TA}', false)`)
const exK = ex.persons.find((p) => p.id === KA), exK2 = ex.persons.find((p) => p.id === K2), exG = ex.persons.find((p) => p.id === GFA)
check('exports keep living people to names only', exK && exK.private === true && exK.birth_year === undefined && exK.biography === undefined, exK)
check('exports show minors as “Private”', exK2 && exK2.given_name === 'Private', exK2)
check('deceased ancestors exported with their historical details', exG && exG.birth_year === 1920 && exG.ancestral_village === 'Slave Island', exG)
check('connected trees are never included in an export', !ex.persons.some((p) => p.id === GFB), null)
const exd = await v(A, `genealogy_export('${TA}', true)`)
check('deceased-only export omits living people and their relationships', exd.persons.every((p) => p.living_status === 'deceased') && exd.relationships.every((x) => exd.persons.some((p) => p.id === x.a) && exd.persons.some((p) => p.id === x.b)), exd.persons.length)
await v(A, `genealogy_set_collaborator('${TA}', '${E}', 'editor', true)`)
r = await v(E, `genealogy_export('${TA}', true)`); check('owner-authorised editors can export', !isErr(r), r)

// =========================================================== GEDCOM import
const treesBefore = (await one(`select count(*)::int n from family_trees`)).n
r = await v(X, `genealogy_import(null, 'Bad file', ${j({ persons: [{ ref: 'I1', given_name: 'One' }], relationships: [{ a: 'I1', b: 'I9', kind: 'parent_of' }] })})`)
check('malformed references abort the import', isErr(r) && /Import stopped/.test(r), r)
r = await v(X, `genealogy_import(null, 'Cyclic', ${j({ persons: [{ ref: 'I1', given_name: 'A' }, { ref: 'I2', given_name: 'B' }], relationships: [{ a: 'I1', b: 'I2', kind: 'parent_of' }, { a: 'I2', b: 'I1', kind: 'parent_of' }] })})`)
check('ancestry cycles abort the import', isErr(r) && /own ancestor/.test(r), r)
r = await one(`select count(*)::int n from family_trees`); check('failed imports roll back completely (no partial tree)', r.n === treesBefore, r)
const imp = await v(X, `genealogy_import(null, 'Imported', ${j({
  persons: [{ ref: 'I1', given_name: 'Kamal', surname: 'Jaya', birth_year: 1901, deceased: true, discoverable: true, living_consent: 'self' }, { ref: 'I2', given_name: 'Sitti', surname: 'Jaya' }, { ref: 'I3', given_name: 'Nur', surname: 'Jaya', birth_year: 1950 }],
  relationships: [{ a: 'I1', b: 'I2', kind: 'spouse_of' }, { a: 'I1', b: 'I3', kind: 'parent_of' }, { a: 'I2', b: 'I3', kind: 'parent_of' }, { a: 'I1', b: 'I3', kind: 'parent_of' }],
  sources: [{ ref: 'S1', title: 'Family Bible', kind: 'family_record' }], citations: [{ source: 'S1', person: 'I1' }] })})`)
check('valid import summary', imp.persons === 3 && imp.relationships === 3 && imp.skipped === 1 && imp.sources === 1, imp)
r = (await db.query(`select living_status, discoverable, living_consent from persons where tree_id='${imp.tree_id}' order by given_name`)).rows
check('imported records are private, basic-only, never discoverable; unknown status unless a death is recorded', r.every((x) => !x.discoverable && x.living_consent === 'basic_only') && r.filter((x) => x.living_status === 'deceased').length === 1 && r.filter((x) => x.living_status === 'unknown').length === 2, r)
r = await one(`select count(*)::int n from relationships where tree_id='${imp.tree_id}' and status='unconfirmed'`); check('imported relationships are unconfirmed', r.n === 3, r)
const kamal = (await one(`select id from persons where tree_id='${imp.tree_id}' and given_name='Kamal'`)).id
const imp2 = await v(X, `genealogy_import('${imp.tree_id}', null, ${j({ persons: [{ ref: 'I1', existing: kamal }, { ref: 'I5', given_name: 'Rahim', surname: 'Jaya', deceased: true }], relationships: [{ a: 'I1', b: 'I5', kind: 'parent_of' }] })})`)
check('explicit duplicate resolution reuses an existing record instead of duplicating it', imp2.reused === 1 && imp2.persons === 1, imp2)
r = await v(X, `genealogy_import('${imp.tree_id}', null, ${j({ persons: [{ ref: 'I1', existing: GFA }] })})`); check('duplicates cannot be mapped to records in other trees', isErr(r), r)

// =========================================================== moderation
r = await v(O, `genealogy_report('person', '${KA}', 'unauthorised_personal_info', 'This is me')`); check('cannot report records you cannot see', isErr(r), r)
const REP = await v(V, `genealogy_report('person', '${FA}', 'incorrect_record', 'Wrong birth year')`)
check('collaborators report records', typeof REP === 'string', REP)
r = await list(MOD, `genealogy_mod_reports('open')`); const rep = r.find((x) => x.id === REP)
check('moderators see the report snapshot only (no biography/notes, no tree)', rep && rep.snapshot.given_name === 'Rauf' && rep.snapshot.biography === undefined, rep)
r = await list(O, `genealogy_mod_reports('open')`); check('members cannot open the moderation queue', isErr(r), r)
const REP2 = await v(MOD2, `genealogy_report('person', '${GFB}', 'fraudulent_ancestor_claim', 'Copied from another family')`)
r = await v(MOD2, `genealogy_mod_resolve('${REP2}', 'hide_from_discovery', 'Reviewing')`); check('moderators cannot resolve their own reports', isErr(r), r)
r = await v(MOD, `genealogy_mod_resolve('${REP}', 'restrict_record', 'Restricted pending correction')`); check('moderator restricts a reported record', !isErr(r), r)
r = await one(`select restricted, restricted_by from persons where id='${FA}'`); check('restriction applied by moderator', r.restricted && r.restricted_by === 'moderator', r)
r = await v(A, `genealogy_save_person('${TA}', '${FA}', '{"restricted": false}'::jsonb, null)`); check('owners cannot lift a moderator restriction', isErr(r), r)
r = await one(`select count(*)::int n from audit_logs where action='genealogy.mod_restrict_record'`); check('moderation actions audited', r.n === 1, r)

// Subject requests
r = await v(E, `genealogy_subject_request('${EREC}', 'restriction', 'Please hide my details')`); check('linked person restricts their own record immediately', !isErr(r), r)
r = (await v(V, `genealogy_tree('${TA}')`)).persons.find((p) => p.id === EREC)
check('restricted record shows no identity to collaborators', r.given_name === 'Restricted record', r)
r = await v(V, `genealogy_subject_request('${EREC}', 'removal', 'x')`); check('only the person themself can make a subject request', isErr(r), r)

// =========================================================== tree deletion & account lifecycle
r = await v(D, `genealogy_delete_tree('${TD}', 'wrong name')`); check('deleting a tree requires typing its name', isErr(r), r)
const teBefore = (await one(`select count(*)::int n from persons where tree_id='${TE}'`)).n
await v(D, `genealogy_delete_tree('${TD}', 'Jumat elders')`)
r = await one(`select count(*)::int n from persons where tree_id='${TE}'`); check('deleting a tree never deletes linked trees’ records', r.n === teBefore, r)
r = await one(`select count(*)::int n from notifications where user_id='${F}' and title='A family connection was removed'`); check('linked tree owners notified', r.n >= 1, r)
r = await result(R, CRS); check('relationship results invalidated after a connected tree is deleted', r.status !== 'related', r)

r = await v(A, `account_deletion_check()`); check('account deletion blocked while owning a shared tree', /family tree shared/.test(r), r)
const contrib = await one(`select created_by from persons where id='${FA}'`)
check('contributions are attributed while the contributor is a member', contrib.created_by === E, contrib)
// E leaves A's tree and deletes their account; their contribution stays, anonymised.
await v(E, `genealogy_remove_collaborator('${TA}', '${E}')`)
await v(B, `genealogy_remove_collaborator('${TB}', '${E}')`)
r = await v(E, `account_deletion_check()`); check('collaborators (non-owners) can delete their account', r === null, r)
r = await as(E, `select delete_my_account()`); check('a collaborator deletes their account', !isErr(r), r)
r = await one(`select created_by, given_name from persons where id='${FA}'`); check('shared family history survives a contributor’s deletion, anonymised', r.given_name === 'Rauf' && r.created_by === null, r)
r = await one(`select count(*)::int n from persons where linked_user_id='${E}'`); check('account links removed on deletion', r.n === 0, r)
// B deletes their account: own tree removed, A's tree keeps its records, comparisons invalidated.
const aBefore = (await one(`select count(*)::int n from persons where tree_id='${TA}'`)).n
r = await v(B, `genealogy_prepare_account_deletion()`); check('account deletion prepares storage cleanup first', Array.isArray(r), r)
await as(B, `select delete_my_account()`)
r = await one(`select count(*)::int n from family_trees where id='${TB}'`); check('the departing member’s own tree is deleted', r.n === 0, r)
r = await one(`select count(*)::int n from persons where tree_id='${TA}'`); check('other members’ trees keep their records', r.n === aBefore, r)
r = await one(`select count(*)::int n from genealogy_comparisons where id='${CAB}'`); check('comparisons removed after account deletion', r.n === 0, r)
r = await one(`select count(*)::int n from genealogy_person_links l where l.status <> 'revoked' and exists (select 1 from persons p where p.id in (l.person_a, l.person_b) and p.tree_id='${TA}')`)
check('cross-tree links consistent after deletion (none left dangling)', r.n === 0, r)
r = await one(`select linked_user_id from persons where id='${BREC}'`); check('the departing member’s claim on another tree is removed', r.linked_user_id === null, r)

// =========================================================== Phase 1 policies replaced
r = await one(`select count(*)::int n from pg_policies where tablename in ('family_trees','persons','relationships','tree_collaborators','tree_link_requests')`)
check('Phase 1 genealogy policies (public trees) were removed', r.n === 0, r)
r = await as(A, `select genealogy_engine(array['${Aself}']::uuid[], array['${KA}']::uuid[], array['${TA}']::uuid[], false, 10)`)
check('the raw relationship engine is not callable by members', isErr(r), r)
r = await as(A, `select genealogy_walk(array['${Aself}']::uuid[], array['${TA}']::uuid[], false, 5)`)
check('unrestricted graph traversal is not exposed to members', isErr(r), r)
r = await as(A, `select genealogy_is_ancestor('${GFA}', '${Aself}')`); check('integrity helpers are not callable by members', isErr(r), r)

finish()
