// Phase 4.1 suite: seeds matrimonial data under 0006 (self-activation era), applies 0007, then proves
// preservation of existing data, mandatory moderator approval, reviewer-confirmed identity and age,
// messaging eligibility, re-review on material changes, restriction management, audit history,
// unread counts and that organisation roles grant nothing.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr, applyRest } = await setup('matrimony-approval', { until: '0006' })

const U = (n) => `00000000-0000-0000-0000-0000000007${String(n).padStart(2, '0')}`
const A = U(1), B = U(2), C = U(3), D = U(4), G = U(5), H = U(6), MOD = U(7), MOD2 = U(8), ADMIN = U(9), OFF = U(10), OUT = U(11)
const names = { [A]: 'Amira', [B]: 'Bilal', [C]: 'Cassim', [D]: 'Dilshan', [G]: 'Ghazala', [H]: 'Haris', [MOD]: 'Moderator', [MOD2]: 'Second Mod', [ADMIN]: 'Admin', [OFF]: 'Officer', [OUT]: 'Outsider' }
await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ${Object.entries(names)
  .map(([id, n]) => `('${id}','${n.toLowerCase().replace(' ', '')}@example.com', now(), '{"full_name":"${n} Test"}')`).join(',')};
  insert into user_roles (user_id, role) values ('${ADMIN}','admin'),('${MOD}','moderator'),('${MOD2}','moderator');`)
const one = async (sql) => (await db.query(sql)).rows[0]
const j = (o) => `'${JSON.stringify(o)}'::jsonb`
const rpc1 = async (u, sql) => { const r = await as(u, `select ${sql} as v`); return isErr(r) ? r : r[0].v }
const pid = async (u) => (await one(`select public_id from matrimony_profiles where user_id='${u}'`))?.public_id
let r
const answers = { timeline: '1_2y', reasons: ['family', 'companionship'], v_trust: 5, v_respect: 5, children: 'want', family_involvement: 'moderate', smoking: 'non_smoker', hobbies: ['reading', 'cooking'], social: 'balanced', travel: 'occasional', living: 'near_family', conflict: 'talk_soon' }
const base = async (u, years, gender, seek) => {
  await as(u, `select matrimony_start('${names[u]}', (current_date - interval '${years} years')::date, true)`)
  await as(u, `select matrimony_save_profile(${j({ gender, country: 'Sri Lanka', district: 'Colombo', marital_status: 'never_married', education: 'bachelors', about: 'Kind and family minded.' })})`)
  await as(u, `select matrimony_save_preferences(${j({ gender: seek, age_min: 20, age_max: 45 })})`)
  await as(u, `select matrimony_save_answers(${j(answers)})`)
}

// ===================================================== seed under 0006
await base(A, 27, 'female', 'male'); await base(B, 30, 'male', 'female'); await base(C, 31, 'male', 'female')
for (const u of [A, B, C]) { await as(u, `select matrimony_activate()`); await as(u, `select matrimony_set_visibility(true)`) }
const PA = await pid(A), PB = await pid(B), PC = await pid(C)
const I1 = await rpc1(B, `matrimony_send_interest('${PA}')`)
const INTRO = await rpc1(A, `matrimony_respond_interest('${I1}', true)`)
const CID = (await one(`select id from conversations where introduction_id='${INTRO}'`)).id
await as(A, `select matrimony_send_message('${CID}', 'Assalamu alaikum')`)
await as(B, `select matrimony_send_message('${CID}', 'Wa alaikum assalam')`)
await as(A, `select matrimony_set_saved('${PC}', true)`)
const photo = `${PA}/11111111-1111-1111-1111-111111111111.jpg`
await as(A, `insert into storage.objects (bucket_id, name) values ('matrimony-photos','${photo}')`)
await as(A, `select matrimony_add_photo('${photo}')`)
await as(A, `select matrimony_share_photos('${INTRO}', true)`)
const I2 = await rpc1(C, `matrimony_send_interest('${PA}')`) // pending under 0006
// C received a genuine Phase 4 document verification.
const cdoc = `${PC}/22222222-2222-2222-2222-222222222222.jpg`
await as(C, `insert into storage.objects (bucket_id, name) values ('matrimony-verification','${cdoc}')`)
const CVR = await rpc1(C, `matrimony_request_verification('nic', '${cdoc}')`)
await as(MOD, `delete from storage.objects where name='${cdoc}'`)
await as(MOD, `select matrimony_mod_review_verification('${CVR}', true, '')`)
const before = {
  profiles: (await db.query(`select user_id, answers, preferences, first_name from matrimony_profiles order by user_id`)).rows,
  counts: await one(`select (select count(*)::int from match_interests) i, (select count(*)::int from matrimony_introductions) x, (select count(*)::int from messages) m,
    (select count(*)::int from matrimony_saved) s, (select count(*)::int from matrimony_photos) ph, (select count(*)::int from matrimony_photo_grants) g`),
}

// ===================================================== apply 0007
await applyRest()

r = (await db.query(`select user_id, answers, preferences, first_name from matrimony_profiles order by user_id`)).rows
check('existing profiles, answers and preferences preserved', JSON.stringify(r) === JSON.stringify(before.profiles), r.length)
r = await one(`select (select count(*)::int from match_interests) i, (select count(*)::int from matrimony_introductions) x, (select count(*)::int from messages) m,
  (select count(*)::int from matrimony_saved) s, (select count(*)::int from matrimony_photos) ph, (select count(*)::int from matrimony_photo_grants) g`)
check('interests, introductions, messages, saved profiles and photos preserved', JSON.stringify(r) === JSON.stringify(before.counts), { r, before: before.counts })
r = (await db.query(`select review_status, status, is_visible from matrimony_profiles order by user_id`)).rows
check('existing profiles become pending review, deactivated and non-discoverable', r.every((x) => x.review_status === 'pending' && x.status === 'draft' && x.is_visible === false), r)
r = await one(`select identity_status, adult_verified_at is not null a, identity_method, review_status from matrimony_profiles where user_id='${C}'`)
check('genuine Phase 4 verification preserved (identity and age), but not approval', r.identity_status === 'verified' && r.a && r.identity_method === 'document' && r.review_status === 'pending', r)
r = await one(`select identity_status from matrimony_profiles where user_id='${A}'`); check('unverified members are not marked verified by the migration', r.identity_status === 'unverified', r)
r = await one(`select count(*)::int n from notifications where kind='matrimony_review'`); check('every affected member notified of the new review requirement', r.n === 3, r)
r = await one(`select count(*)::int n from user_settings where matrimony_visible`); check('no one remains marked visible', r.n === 0, r)
r = await one(`select status from matrimony_introductions where id='${INTRO}'`); check('existing introduction kept', r.status === 'active', r)

// ===================================================== pending members are locked out
r = await as(A, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('pending profiles cannot access matchmaking', isErr(r) && /approved/.test(r), r)
r = await as(A, `select matrimony_view('${PC}')`); check('pending profiles cannot view suggestions', isErr(r), r)
r = await as(A, `select matrimony_send_interest('${PC}')`); check('unapproved profiles cannot send interests', isErr(r), r)
r = await as(A, `select matrimony_respond_interest('${I2}', true)`); check('unapproved profiles cannot accept interests', isErr(r) && /approved/.test(r), r)
r = await as(A, `select matrimony_activate()`); check('unapproved profiles cannot activate', isErr(r) && /approved/.test(r), r)
r = await as(A, `select matrimony_set_visibility(true)`); check('unapproved profiles cannot enable discovery', isErr(r), r)
r = await as(A, `select matrimony_send_message('${CID}', 'Hello again')`); check('existing unapproved conversations cannot send new messages', isErr(r) && /approved/.test(r), r)
r = await as(A, `select * from matrimony_messages('${CID}', null, 50)`); check('message history remains readable to its participants', Array.isArray(r) && r.length === 2, r)
r = await rpc1(A, `matrimony_conversation('${CID}')`); check('conversation explains why sending is unavailable', r.can_send === false && r.blocked_reason === 'you_not_eligible', r)
r = await as(B, `select name from storage.objects where name='${photo}'`); check('shared photographs hidden while participants are unapproved', r.length === 0, r)
r = await as(A, `select matrimony_respond_interest('${I2}', false)`); check('members can always decline (withdraw consent) without approval', !isErr(r), r)

// ===================================================== who may review
r = await as(null, `select matrimony_mod_profiles('pending')`); check('guests cannot see applications', isErr(r), r)
r = await as(null, `select * from matrimony_profiles`); check('guests cannot read matrimonial data', isErr(r), r)
r = await as(A, `select matrimony_mod_review_profile('${PA}', 'approve', '')`); check('members cannot approve their own profiles', isErr(r), r)
r = await as(B, `select matrimony_mod_review_profile('${PA}', 'approve', '')`); check('ordinary members cannot approve profiles', isErr(r), r)
r = await as(A, `update matrimony_profiles set review_status='approved', approved_at=now() where user_id='${A}'`); check('review status cannot be written directly', isErr(r), r)
const ORG = (await as(OFF, `insert into associations (name, district) values ('Malay Union','Kandy') returning id`))[0].id
await as(ADMIN, `select verify_association('${ORG}','approve')`)
r = await one(`select role from association_members where association_id='${ORG}' and user_id='${OFF}'`); check('organisation owner set up', r.role === 'owner', r)
r = await as(OFF, `select matrimony_mod_review_profile('${PA}', 'approve', '')`); check('organisation officers cannot approve profiles', isErr(r), r)
r = await as(OFF, `select matrimony_mod_record_in_person('${PA}', true, true, 'Checked at the association office')`); check('organisation officers cannot verify identities', isErr(r), r)
r = await as(OFF, `select matrimony_mod_profiles('pending')`); check('organisation officers cannot list applications', isErr(r), r)
await base(MOD, 35, 'male', 'female'); await as(MOD, `select matrimony_submit_for_review()`)
const PMOD = await pid(MOD)
r = await as(MOD, `select matrimony_mod_review_profile('${PMOD}', 'approve', '')`); check('moderators cannot approve themselves', isErr(r), r)
r = await as(MOD, `select matrimony_mod_record_in_person('${PMOD}', true, true, 'Self verification attempt')`); check('moderators cannot verify themselves', isErr(r), r)
r = await as(MOD, `select matrimony_mod_profiles('pending') as c`); check('moderator queue excludes their own application', r.length === 3 && r.every((x) => x.c.public_id !== PMOD), r.length)
const app = r.find((x) => x.c.public_id === PA).c
check('application view excludes answers, photos and private fields', !('answers' in app) && !('date_of_birth' in app) && app.questionnaire_answered > 0 && app.photo_count === 1, Object.keys(app))

// ===================================================== review lifecycle
r = await as(MOD, `select matrimony_mod_review_profile('${PA}', 'request_changes', '')`); check('a reason is required to request changes', isErr(r), r)
await as(MOD, `select matrimony_mod_review_profile('${PA}', 'request_changes', 'Please describe your marriage intentions')`)
r = await one(`select review_status, review_note from matrimony_profiles where user_id='${A}'`); check('changes requested with moderator feedback', r.review_status === 'changes_requested' && /intentions/.test(r.review_note), r)
r = await one(`select count(*)::int n from notifications where user_id='${A}' and kind='matrimony_review' and title like 'Changes%'`); check('member notified of requested changes', r.n === 1, r)
await as(A, `select matrimony_save_profile('{"intentions":"A faithful, kind partnership with family involved."}'::jsonb)`)
r = await as(A, `select matrimony_submit_for_review()`); check('member resubmits after corrections', !isErr(r), r)
r = await as(A, `select matrimony_submit_for_review()`); check('cannot submit twice while pending', isErr(r), r)
await as(MOD, `select matrimony_mod_review_profile('${PA}', 'approve', '')`)
r = await one(`select review_status, status, is_visible, identity_status from matrimony_profiles where user_id='${A}'`)
check('approval neither activates, nor makes visible, nor verifies identity', r.review_status === 'approved' && r.status === 'draft' && !r.is_visible && r.identity_status === 'unverified', r)
r = await rpc1(A, `matrimony_preview()`); check('no verified badge after approval alone', r.identity_verified === false && r.age_verified === false, r)
r = await as(A, `select matrimony_activate()`); check('approved but unverified profiles cannot activate', isErr(r) && /verification/.test(r), r)
r = await as(A, `select matrimony_request_verification('nic', '${PA}/33333333-3333-3333-3333-333333333333.jpg')`); check('document collection is off by default', isErr(r), r)
const REQ = await rpc1(A, `matrimony_request_in_person_verification()`)
check('member requests in-person verification without uploading anything', typeof REQ === 'string', REQ)
r = await as(MOD, `select matrimony_mod_verifications() as c`); check('in-person request in the verification queue', r.some((x) => x.c.id === REQ && x.c.method === 'in_person' && !x.c.document_path), r)
r = await as(MOD, `select matrimony_mod_decide_verification('${REQ}', true, true, 'ok')`); check('in-person approval requires a description of the check', isErr(r), r)
await as(MOD, `select matrimony_mod_decide_verification('${REQ}', true, true, 'Original NIC checked in person at Kita office')`)
r = await one(`select identity_status, identity_method, adult_verified_at is not null a, identity_verified_by from matrimony_profiles where user_id='${A}'`)
check('identity and adult age recorded separately with reviewer', r.identity_status === 'verified' && r.identity_method === 'in_person' && r.a && r.identity_verified_by === MOD, r)
r = await one(`select count(*)::int n from matrimony_verification_requests where user_id='${A}' and document_path is not null`); check('no document stored for in-person checks', r.n === 0, r)
await as(A, `select matrimony_activate()`)
r = await one(`select matrimony_visible from user_settings where user_id='${A}'`); check('activated but still hidden until the member consents to discovery', r.matrimony_visible === false, r)
r = await as(A, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('discovery requires explicit visibility', isErr(r) && /Appear in introductions/.test(r), r)
await as(A, `select matrimony_set_visibility(true)`)

// B: approved via the moderator, verified in person, activated.
await as(B, `select matrimony_submit_for_review()`)
r = await as(B, `select matrimony_submit_for_review()`); check('already pending (migrated) cannot resubmit', isErr(r), r)
await as(MOD2, `select matrimony_mod_review_profile('${PB}', 'approve', '')`)
await as(MOD2, `select matrimony_mod_record_in_person('${PB}', true, true, 'Passport checked at community event')`)
await as(B, `select matrimony_activate()`); await as(B, `select matrimony_set_visibility(true)`)

// ===================================================== messaging resumes
r = await rpc1(A, `matrimony_conversation('${CID}')`); check('existing conversation resumes once both are eligible', r.can_send === true && r.blocked_reason === null, r)
r=await as(A,`select set_conversation_typing('${CID}','${A}',true)`);check('verified introduction can signal typing',!isErr(r),r)
r=await as(B,`select get_conversation_typing('${CID}','${B}') typing`);check('introduction partner sees typing',r[0]?.typing===true,r)
r=await as(OUT,`select get_conversation_typing('${CID}','${OUT}')`);check('outsider cannot read Matrimony typing',isErr(r),r)
await as(A,`select set_conversation_typing('${CID}','${A}',false)`)
r=await as(B,`select get_conversation_typing('${CID}','${B}') typing`);check('typing stops on clear',r[0]?.typing===false,r)
for (const t of ['One', 'Two', 'Three']) await as(A, `select matrimony_send_message('${CID}', '${t}')`)
r = await rpc1(B, `matrimony_unread_total()`); check('unread count accurate', r === 3, r)
r = await as(B, `select * from matrimony_messages('${CID}', null, 50)`); check('approved eligible participants exchange messages; history persists', r.length === 5 && r[4].body === 'Three', r.length)
r = await as(B, `select * from message_events order by id`); check('realtime events delivered to the recipient only', r.length >= 3 && r.every((e) => e.user_id === B), r.length)
r = await as(OUT, `select * from message_events`); check('unrelated members receive no realtime events', r.length === 0, r)
await as(B, `select matrimony_mark_read('${CID}')`)
r = await rpc1(B, `matrimony_unread_total()`); check('unread count cleared after reading', r === 0, r)
r = await as(B, `select name from storage.objects where name='${photo}'`); check('previously shared photographs visible again to an eligible participant', r.length === 1, r)
r = await as(OUT, `select * from matrimony_messages('${CID}', null, 50)`); check('unrelated members cannot open the conversation by id', isErr(r), r)

// ===================================================== material changes trigger review
await as(A, `select matrimony_save_answers('{"v_trust": 4}'::jsonb)`)
await as(A, `select matrimony_save_preferences(${j({ gender: 'male', age_min: 22, age_max: 40 })})`)
r = await one(`select review_status from matrimony_profiles where user_id='${A}'`); check('questionnaire and preference updates do not require re-approval', r.review_status === 'approved', r)
await as(A, `select matrimony_save_profile('{"about":"Updated description of myself."}'::jsonb)`)
r = await one(`select review_status, approved_at is not null a from matrimony_profiles where user_id='${A}'`); check('significant public changes send an approved profile back for review', r.review_status === 'pending' && r.a, r)
r = await as(A, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('discovery pauses during re-review', isErr(r), r)
r = await as(A, `select matrimony_send_message('${CID}', 'Still here')`); check('existing introductions continue during re-review', !isErr(r), r)
r = await one(`select count(*)::int n from audit_logs where action='matrimony.profile_resubmitted_after_change' and target='${A}'`); check('automatic resubmission audited', r.n === 1, r)
await as(MOD, `select matrimony_mod_review_profile('${PA}', 'approve', '')`)
await as(B, `select matrimony_save_profile(${j({ date_of_birth: '1992-03-03' })})`)
r = await one(`select identity_status, adult_verified_at, review_status from matrimony_profiles where user_id='${B}'`)
check('changing date of birth invalidates identity and age verification and triggers review', r.identity_status === 'unverified' && r.adult_verified_at === null && r.review_status === 'pending', r)
r = await as(B, `select matrimony_send_message('${CID}', 'Hello')`); check('messaging stops when verification is invalidated', isErr(r), r)
r = await as(A, `select matrimony_send_message('${CID}', 'Hello?')`); check('the other participant cannot message an ineligible member', isErr(r) && /unavailable/.test(r), r)

// ===================================================== revoked approval and suspension
await base(G, 26, 'female', 'male'); await base(H, 29, 'male', 'female')
for (const [u, m] of [[G, MOD], [H, MOD2]]) {
  await as(u, `select matrimony_submit_for_review()`)
  await as(m, `select matrimony_mod_record_in_person('${await pid(u)}', true, true, 'Driving licence checked in person')`)
  await as(m, `select matrimony_mod_review_profile('${await pid(u)}', 'approve', '')`)
  await as(u, `select matrimony_activate()`); await as(u, `select matrimony_set_visibility(true)`)
}
const PG = await pid(G), PH = await pid(H)
r = await as(H, `select matrimony_discover('{}'::jsonb, 24, 0) as c`); check('approved, verified, active members are discoverable', Array.isArray(r) && r.some((x) => x.c.public_id === PG), r)
const I3 = await rpc1(H, `matrimony_send_interest('${PG}')`)
await as(MOD, `select matrimony_mod_review_profile('${PG}', 'reject', 'Profile does not meet community guidelines')`)
r = await one(`select review_status, status, is_visible from matrimony_profiles where user_id='${G}'`); check('rejection revokes approval, deactivates and hides', r.review_status === 'rejected' && r.status === 'draft' && !r.is_visible, r)
r = await as(G, `select matrimony_respond_interest('${I3}', true)`); check('revoked approval prevents accepting interests', isErr(r), r)
r = await as(H, `select matrimony_discover('{}'::jsonb, 24, 0) as c`); check('rejected profile disappears from discovery', r.every((x) => x.c.public_id !== PG), r)
r = await as(G, `select matrimony_submit_for_review()`); check('rejected members may correct and resubmit', !isErr(r), r)
await as(MOD, `select matrimony_mod_suspend('${PH}', 'Repeated inappropriate messages')`)
r = await as(H, `select matrimony_send_interest('${PB}')`); check('suspension restricts matrimonial access', isErr(r) && /suspended/.test(r), r)

// ===================================================== restrictions
await as(H, `select matrimony_delete_profile()`)
r = await as(H, `select matrimony_start('Haris', '1995-01-01', true)`); check('deleting while suspended leaves a restriction', isErr(r) && /restricted/.test(r), r)
r = await as(H, `select matrimony_mod_lift_restriction('${H}', 'please lift')`); check('members cannot lift their own restriction', isErr(r), r)
r = await as(H, `delete from matrimony_restrictions where user_id='${H}'`); check('restrictions cannot be removed directly', isErr(r), r)
r = await as(MOD, `select matrimony_mod_restrictions() as c`); check('moderators review restrictions with their reason', r.some((x) => x.c.user_id === H && /Deleted while suspended/.test(x.c.reason)), r)
r = await as(MOD, `select matrimony_mod_lift_restriction('${H}', 'x')`); check('lifting a restriction requires a note', isErr(r), r)
await as(MOD, `select matrimony_mod_lift_restriction('${H}', 'Appeal reviewed and accepted')`)
r = await as(H, `select matrimony_start('Haris', (current_date - interval '29 years')::date, true)`); check('lifted restriction allows a fresh, unapproved draft', !isErr(r), r)
r = await one(`select review_status, identity_status from matrimony_profiles where user_id='${H}'`); check('new profile after restriction starts as an unverified draft', r.review_status === 'draft' && r.identity_status === 'unverified', r)

// ===================================================== audit & dashboard
r = await as(MOD, `select matrimony_mod_audit(200) as c`)
const actions = r.map((x) => x.c.action)
check('audit history records reviewer decisions', ['matrimony.profile_approved', 'matrimony.profile_changes_requested', 'matrimony.profile_rejected', 'matrimony.verification_approved', 'matrimony.restriction_lifted', 'matrimony.profile_suspended'].every((a) => actions.includes(a)), actions)
check('audit entries name the reviewer', r.find((x) => x.c.action === 'matrimony.profile_rejected')?.c.actor === 'Moderator Test', r[0])
r = await rpc1(MOD, `matrimony_mod_counts()`); check('dashboard counts available to moderators', typeof r.pending === 'number' && r.documents_enabled === false, r)
r = await as(OFF, `select matrimony_mod_audit(10)`); check('audit history hidden from organisation officers', isErr(r), r)
r = await as(B, `select matrimony_mod_counts()`); check('dashboard counts hidden from members', isErr(r), r)

// ===================================================== organisation functions unaffected
r = await as(OUT, `select request_join_association('${ORG}')`)
r = await as(OFF, `select review_association_member('${ORG}','${OUT}',true)`); check('organisation owner still manages membership', !isErr(r), r)
const EV = (await as(OFF, `insert into events (association_id, title, category, starts_at, venue) values ('${ORG}','Heritage Night','cultural', now() + interval '6 days', 'Kandy') returning id`))[0].id
r = await as(OFF, `select publish_event('${EV}')`); check('events still published independently by the organisation', !isErr(r), r)

// ===================================================== account deletion
r = await rpc1(G, `account_deletion_check()`); check('deletion pre-check unaffected for members without obligations', r === null, r)
r = await as(G, `select delete_my_account()`); check('account deletion still works', !isErr(r), r)
r = await rpc1(OFF, `account_deletion_check()`); check('organisation ownership safeguard still applies', typeof r === 'string', r)

finish()
