// Phase 4 Kita Matrimony suite: eligibility & privacy, two-way matching, compatibility parity with
// src/lib/compatibility.ts, interests, introductions, messaging, photographs, family
// representatives, moderation & governance, rate limits and account lifecycle.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { QUESTIONS, computeCompatibility } = await import(new URL('../../src/lib/compatibility.ts', import.meta.url))
// This Phase 4 regression suite covers the historical opt-in document flow through 0009.
// Phase 7's permanent upload disablement is covered by admin.test.mjs against 0010.
const { db, as, check, finish, isErr } = await setup('matrimony', { until: '0009' })

const U = (n) => `00000000-0000-0000-0000-0000000006${String(n).padStart(2, '0')}`
const F1 = U(1), F2 = U(2), M1 = U(3), M2 = U(4), M3 = U(5), M4 = U(6), M5 = U(7), LOW = U(8), SUS = U(9)
const OUT = U(10), MOD = U(11), ADMIN = U(12), ORGOWN = U(13), PRES = U(14), REP = U(15), UNC = U(16), MINOR = U(17), DEL = U(18), DOCU = U(19)
const names = { [F1]: 'Fathima', [F2]: 'Farah', [M1]: 'Mohamed', [M2]: 'Mahir', [M3]: 'Malik', [M4]: 'Mustafa', [M5]: 'Muneer', [LOW]: 'Lukman', [SUS]: 'Sufyan', [OUT]: 'Outsider', [MOD]: 'Moderator', [ADMIN]: 'Admin', [ORGOWN]: 'Org Owner', [PRES]: 'President', [REP]: 'Rep Parent', [UNC]: 'Unconfirmed', [MINOR]: 'Young', [DEL]: 'Deleting', [DOCU]: 'Dania' }
await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ${Object.entries(names)
  .map(([id, n]) => `('${id}','${n.toLowerCase().replace(' ', '')}@example.com', ${id === UNC ? 'null' : 'now()'}, '{"full_name":"${n} Test"}')`).join(',')};
  insert into user_roles (user_id, role) values ('${ADMIN}','admin'),('${MOD}','moderator');`)
const one = async (sql) => (await db.query(sql)).rows[0]
const j = (o) => `'${JSON.stringify(o)}'::jsonb`
const val = (rows) => (Array.isArray(rows) ? rows.map((x) => Object.values(x)[0]) : rows)
const rpc1 = async (u, sql) => { const r = await as(u, `select ${sql} as v`); return isErr(r) ? r : r[0].v }
let r

// Deterministic answers derived from the shared TypeScript specification.
const seeded = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const answersFor = (seed, share = 1) => {
  const rnd = seeded(seed); const a = {}
  for (const q of QUESTIONS) {
    if (rnd() > share) continue
    if (q.kind === 'scale') a[q.key] = 1 + Math.floor(rnd() * 5)
    else if (q.kind === 'multi') { const pick = q.options.map(([v]) => v).filter(() => rnd() < 0.45); a[q.key] = pick.length ? pick : [q.options[0][0]] }
    else a[q.key] = q.options[Math.floor(rnd() * q.options.length)][0]
  }
  return a
}
const ansF1 = answersFor(11), ansM1 = answersFor(23)
const prefsF = { gender: 'male', age_min: 25, age_max: 40, essential: ['age'] }
const prefsM = { gender: 'female', age_min: 22, age_max: 35 }
const mk = async (u, years, gender, prefs, answers, extra = {}) => {
  const s = await as(u, `select matrimony_start('${names[u]}', (current_date - interval '${years} years' - interval '10 days')::date, true)`)
  if (isErr(s)) return s
  await as(u, `select matrimony_save_profile(${j({ gender, country: 'Sri Lanka', district: 'Colombo', marital_status: 'never_married', education: 'bachelors', occupation: 'Engineer', about: 'Kind and family minded.', ...extra })})`)
  await as(u, `select matrimony_save_preferences(${j(prefs)})`)
  await as(u, `select matrimony_save_answers(${j(answers)})`)
  // Phase 4.1: submit → reviewer-verified identity and age (in person) → moderator approval → member activates.
  await as(u, `select matrimony_submit_for_review()`)
  await as(MOD, `select matrimony_mod_record_in_person('${await pid(u)}', true, true, 'Checked NIC in person at the Kita office')`)
  await as(MOD, `select matrimony_mod_review_profile('${await pid(u)}', 'approve', '')`)
  const a = await as(u, `select matrimony_activate()`)
  if (isErr(a)) return a
  return as(u, `select matrimony_set_visibility(true)`)
}
const pid = async (u) => (await one(`select public_id from matrimony_profiles where user_id='${u}'`))?.public_id
const discoverIds = async (u, f = {}) => { const x = await as(u, `select matrimony_discover(${j(f)}, 24, 0) as c`); return isErr(x) ? x : x.map((c) => c.c.public_id) }

// ================================================= eligibility & consent
r = await as(MINOR, `select matrimony_start('Young', (current_date - interval '17 years')::date, true)`)
check('under-18 date of birth rejected by the backend', isErr(r) && /18/.test(r), r)
r = await one(`select count(*)::int n from matrimony_profiles where user_id='${MINOR}'`); check('no profile stored for a minor', r.n === 0, r)
r = await as(OUT, `select matrimony_start('Outsider', '1990-01-01', false)`); check('participation requires explicit consent', isErr(r) && /consent/i.test(r), r)
r = await as(OUT, `insert into matrimony_profiles (user_id, date_of_birth, first_name, status, consent_at) values ('${OUT}','1990-01-01','X','active', now())`)
check('profiles cannot be inserted directly (bypassing checks)', isErr(r), r)

check('F1 created', !isErr(await mk(F1, 27, 'female', prefsF, ansF1)), null)
check('M1 created', !isErr(await mk(M1, 30, 'male', prefsM, ansM1)), null)
await mk(F2, 26, 'female', prefsF, answersFor(5))
await mk(M2, 45, 'male', { gender: 'female', age_min: 30, age_max: 50 }, answersFor(7)) // too old for F1 (F1's age range)
await mk(M3, 29, 'male', prefsM, answersFor(9))
await mk(M4, 31, 'male', { gender: 'female', age_min: 20, age_max: 24, essential: ['age'] }, answersFor(13)) // F1 (27) fails M4's essential age
await mk(M5, 33, 'male', prefsM, answersFor(17), { marital_status: 'divorced' })
await mk(LOW, 28, 'male', prefsM, { timeline: '1_2y', smoking: 'non_smoker' })
await mk(SUS, 32, 'male', prefsM, answersFor(19))
const P = {}
for (const u of [F1, F2, M1, M2, M3, M4, M5, LOW, SUS]) P[u] = await pid(u)

r = await one(`select status, is_visible, consent_at is not null c from matrimony_profiles where user_id='${F1}'`)
check('activation + explicit visibility opt-in', r.status === 'active' && r.is_visible && r.c, r)
r = await as(F1, `select matrimony_save_profile(${j({ about: 'Call me on 077 123 4567' })})`); check('phone numbers rejected in profile text', isErr(r), r)
r = await as(F1, `select matrimony_save_profile(${j({ about: 'mail me: fathima@example.com' })})`); check('email addresses rejected in profile text', isErr(r), r)
r = await as(F1, `select matrimony_save_profile(${j({ height_cm: 300 })})`); check('invalid height rejected', isErr(r), r)

// ======================================================== privacy
r = await as(null, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('guest cannot discover', isErr(r), r)
r = await as(null, `select * from matrimony_profiles`); check('guest cannot read matrimonial profiles', isErr(r), r)
r = await as(null, `select matrimony_view('${P[F1]}')`); check('guest cannot view a profile', isErr(r), r)
r = await as(null, `select * from match_interests`); check('guest cannot read interests', isErr(r), r)
r = await as(OUT, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('non-participant cannot use discovery', isErr(r) && /Create your matrimonial profile/.test(r), r)
r = await as(OUT, `select matrimony_view('${P[F1]}')`); check('non-participant cannot view profiles', isErr(r), r)
r = await as(OUT, `select * from matrimony_profiles`); check('non-participant sees no matrimonial rows', Array.isArray(r) && r.length === 0, r)
r = await as(F1, `select user_id from matrimony_profiles`); check('participants can read only their own row', Array.isArray(r) && r.length === 1 && r[0].user_id === F1, r)
r = await as(F1, `select answers, date_of_birth from matrimony_profiles where user_id='${M1}'`); check('another member’s answers and date of birth are unreadable', Array.isArray(r) && r.length === 0, r)
r = await as(F1, `update matrimony_profiles set identity_status='verified' where user_id='${F1}'`); check('members cannot self-verify by direct update', isErr(r), r)
r = await as(F1, `select * from matrimony_questions limit 1`); check('questionnaire specification readable by members', Array.isArray(r) && r.length === 1, r)

const disc = await as(F1, `select matrimony_discover('{}'::jsonb, 24, 0) as c`)
const cardM1 = disc.find((x) => x.c.public_id === P[M1])?.c
check('mutually eligible member suggested', !!cardM1, disc)
const forbidden = ['date_of_birth', 'answers', 'preferences', 'user_id', 'email', 'phone', 'document_path', 'suspension_reason']
check('discovery cards expose no private fields', cardM1 && forbidden.every((k) => !(k in cardM1)), cardM1 && Object.keys(cardM1))
check('live profiles carry reviewer-verified identity and age labels', cardM1?.age_basis === 'verified' && cardM1?.age_verified === true && cardM1?.identity_verified === true && cardM1?.email_confirmed === true, cardM1)
const view = await rpc1(F1, `matrimony_view('${P[M1]}')`)
check('profile view shares only sections the owner chose (interests by default)', view && Object.keys(view.answers).every((k) => QUESTIONS.find((q) => q.key === k).section === 'interests'), view?.answers)
check('profile view never includes faith answers unless shared', view && !('faith_importance' in view.answers), view?.answers)
await as(M1, `select matrimony_save_profile(${j({ shared_sections: ['interests', 'lifestyle'] })})`)
r = await rpc1(F1, `matrimony_view('${P[M1]}')`); check('owner can widen what is shared', 'smoking' in r.answers || 'travel' in r.answers, r.answers)
r = await rpc1(F1, `matrimony_preview()`); check('owner preview matches what others see (no DOB/answers beyond shared)', r.public_id === P[F1] && !('date_of_birth' in r), r)

r = await one(`select matrimony_visible, hide_photos from user_settings where user_id='${F1}'`); check('legacy settings mirror the authoritative profile', r.matrimony_visible === true && r.hide_photos === true, r)
await as(F1, `update user_settings set matrimony_visible=false, hide_photos=false where user_id='${F1}'`)
r = await one(`select matrimony_visible, hide_photos from user_settings where user_id='${F1}'`); check('contradictory direct settings writes are overridden', r.matrimony_visible === true && r.hide_photos === true, r)
r = await one(`select matrimony_visible from user_settings where user_id='${OUT}'`); check('non-participants are never marked visible', r.matrimony_visible === false, r)

// ============================================================ matchmaking
let ids = await discoverIds(F1)
check('two-way gender preference: women not suggested to a woman seeking a man', !ids.includes(P[F2]), ids)
check('own profile never suggested', !ids.includes(P[F1]), ids)
check('member outside my age range excluded', !ids.includes(P[M2]), ids)
check('member whose essential age requirement I fail is excluded (two-way)', !ids.includes(P[M4]), ids)
check('flexible preference mismatch still suggested', ids.includes(P[M5]), ids)
await as(F1, `select matrimony_save_preferences(${j({ ...prefsF, marital: ['never_married'], essential: ['marital'] })})`)
ids = await discoverIds(F1)
check('essential marital requirement filters out non-matching member', !ids.includes(P[M5]) && ids.includes(P[M1]), ids)
await as(F1, `select matrimony_save_preferences(${j({ ...prefsF, marital: ['never_married'] })})`)
const m5 = (await as(F1, `select matrimony_discover('{}'::jsonb, 24, 0) as c`)).find((x) => x.c.public_id === P[M5])?.c
check('flexible preferences are counted, not enforced', m5 && m5.preference_fit.total >= 1 && m5.preference_fit.met < m5.preference_fit.total, m5?.preference_fit)
await as(F1, `select matrimony_save_preferences(${j({ ...prefsF, smoking: ['non_smoker'], essential: ['smoking'] })})`)
ids = await discoverIds(F1)
const known = { [P[M1]]: ansM1, [P[M2]]: answersFor(7), [P[M3]]: answersFor(9), [P[M5]]: answersFor(17), [P[LOW]]: { smoking: 'non_smoker' }, [P[SUS]]: answersFor(19) }
const smokers = Object.entries(known).filter(([, a]) => a.smoking !== 'non_smoker').map(([k]) => k)
check('essential lifestyle requirement applied server-side to private answers', ids.length > 0 && ids.every((id) => known[id]?.smoking === 'non_smoker') && smokers.length > 0 && smokers.every((id) => !ids.includes(id)), { ids, smokers })
await as(F1, `select matrimony_save_preferences(${j(prefsF)})`)
r = await rpc1(F1, `matrimony_clean_preferences('{"gender":"male","essential":["education"]}'::jsonb)`)
check('internal helpers are not callable by members', isErr(r), r)

const low = (await as(F1, `select matrimony_discover('{}'::jsonb, 24, 0) as c`)).find((x) => x.c.public_id === P[LOW])?.c
check('insufficient questionnaire coverage gives no percentage', low && low.compatibility.score === null && low.compatibility.status === 'insufficient', low?.compatibility)
check('coverage reported separately', low && low.compatibility.coverage < 30, low?.compatibility)
const all = (await as(F1, `select matrimony_discover('{}'::jsonb, 24, 0) as c`)).map((x) => x.c)
check('scores are whole numbers within 0–100 or null', all.every((c) => c.compatibility.score === null || (Number.isInteger(c.compatibility.score) && c.compatibility.score >= 0 && c.compatibility.score <= 100)), all.map((c) => c.compatibility.score))
const ts = computeCompatibility(ansF1, ansM1)
check('database score equals the TypeScript reference implementation', cardM1.compatibility.score === ts.score && cardM1.compatibility.coverage === ts.coverage, { db: cardM1.compatibility, ts })
const inShared = (keys, sections) => keys.filter((k) => sections.includes(QUESTIONS.find((q) => q.key === k).section))
const m1Sections = ['interests'] // M1 shares only the default section at this point
check('explanations agree with the reference, limited to sections the member shares', JSON.stringify([cardM1.compatibility.shared, cardM1.compatibility.goals, cardM1.compatibility.differences, cardM1.compatibility.interests]) === JSON.stringify([inShared(ts.shared, m1Sections), inShared(ts.goals, m1Sections), inShared(ts.differences, m1Sections), ts.interests]) && cardM1.compatibility.explanations_limited === true, { db: cardM1.compatibility, ts })
check('sorted by compatibility (highest first, insufficient last)', all.map((c) => c.compatibility.score ?? -1).every((s, i, a) => i === 0 || a[i - 1] >= s), all.map((c) => c.compatibility.score))

const spec = (await db.query(`select key, position, section, category, kind, options, sensitive from matrimony_questions order by position`)).rows
check('database questionnaire specification mirrors src/lib/compatibility.ts', JSON.stringify(spec.map((s) => [s.key, s.section, s.category, s.kind, s.options, s.sensitive])) === JSON.stringify(QUESTIONS.map((q) => [q.key, q.section, q.category, q.kind, q.options.map(([v]) => v), !!q.sensitive])), spec.length)
let mismatches = 0
for (let i = 0; i < 40; i++) {
  const a = answersFor(100 + i, 0.3 + (i % 7) / 10), b = answersFor(500 + i, 0.3 + (i % 5) / 8)
  const d = (await db.query(`select matrimony_compat(${j(a)}, ${j(b)}) as v`)).rows[0].v
  const t = computeCompatibility(a, b)
  const norm = (cs) => JSON.stringify(cs.map((c) => [c.key, c.score, c.shared, c.total]))
  if (d.score !== t.score || d.coverage !== t.coverage || norm(d.categories) !== norm(t.categories) || JSON.stringify(d.differences) !== JSON.stringify(t.differences)) mismatches++
}
check('40 random answer pairs: SQL and TypeScript scoring identical', mismatches === 0, mismatches)
r = (await db.query(`select matrimony_compat(${j(ansF1)}, ${j(ansF1)}) as v`)).rows[0].v; check('identical answers score 100%', r.score === 100, r)
r = (await db.query(`select matrimony_compat('{}'::jsonb, ${j(ansF1)}) as v`)).rows[0].v; check('no shared answers: insufficient, never 0% or 100%', r.score === null && r.coverage === 0, r)
r = (await db.query(`select matrimony_clean_answers('{"timeline":"soon","v_trust":9,"hobbies":["reading","hacking"],"unknown":1}'::jsonb) as v`)).rows[0].v
check('invalid answers discarded on save', JSON.stringify(r) === JSON.stringify({ hobbies: ['reading'] }), r)
r = await rpc1(F1, `matrimony_save_answers('{"v_trust": 4}'::jsonb)`); check('answers can be revised after onboarding', r.v_trust === 4, r)
r = await rpc1(F1, `matrimony_save_answers('{"v_trust": null}'::jsonb)`); check('an answer can be withdrawn', !('v_trust' in r), r)

r = await as(F1, `select matrimony_discover('{}'::jsonb, 1, 0)`); check('pagination honours the page size', Array.isArray(r) && r.length === 1, r.length)
r = await as(F1, `select matrimony_discover('{"q":"Engineer","age_max":31}'::jsonb, 24, 0) as c`)
check('search and filters narrow results', Array.isArray(r) && r.every((x) => x.c.age <= 31), r)

// saved & dismissed persist in the database
await as(F1, `select matrimony_set_saved('${P[M1]}', true)`)
r = await as(F1, `select matrimony_saved_list() as c`); check('saved profile persists (fresh query)', r.length === 1 && r[0].c.public_id === P[M1] && r[0].c.relationship.saved, r)
r = await one(`select count(*)::int n from matrimony_saved where user_id='${F1}'`); check('saved profile stored server-side', r.n === 1, r)
await as(F1, `select matrimony_set_dismissed('${P[M3]}', true)`)
ids = await discoverIds(F1); check('dismissed profile no longer suggested', !ids.includes(P[M3]), ids)
r = await as(F1, `select matrimony_dismissed_list() as c`); check('dismissed list persists', r.length === 1 && r[0].c.public_id === P[M3], r)
await as(F1, `select matrimony_set_dismissed('${P[M3]}', false)`)
ids = await discoverIds(F1); check('dismissal can be undone', ids.includes(P[M3]), ids)
r = await as(F1, `insert into matrimony_saved (user_id, target_id) values ('${F1}','${M3}')`); check('saved table not writable directly', isErr(r), r)

// ============================================================ interests
r = await as(F1, `select matrimony_send_interest('${P[F1]}')`); check('self-interest rejected', isErr(r), r)
const I1 = await rpc1(F1, `matrimony_send_interest('${P[M1]}')`)
check('interest sent', typeof I1 === 'string', I1)
r = await as(F1, `select matrimony_send_interest('${P[M1]}')`); check('duplicate interest rejected', isErr(r), r)
r = await as(M1, `select matrimony_send_interest('${P[F1]}')`); check('reverse interest while one is pending is rejected', isErr(r), r)
r = await as(F1, `select matrimony_respond_interest('${I1}', true)`); check('sender cannot accept their own interest', isErr(r), r)
r = await as(F2, `select matrimony_respond_interest('${I1}', true)`); check('unrelated member cannot accept', isErr(r), r)
r = await as(F1, `update match_interests set status='accepted' where id='${I1}'`); check('interest status cannot be changed directly', isErr(r), r)
r = await as(F1, `insert into match_interests (from_user, to_user) values ('${F1}','${M3}')`); check('interests cannot be inserted directly', isErr(r), r)
r = await as(M1, `select matrimony_interests('received') as c`); check('recipient sees the received interest', r.length === 1 && r[0].c.status === 'pending' && r[0].c.profile.public_id === P[F1], r)
r = await as(F1, `select matrimony_interests('sent') as c`); check('sender sees the sent interest', r.length === 1 && r[0].c.status === 'pending', r)
r = await one(`select title, body, link from notifications where user_id='${M1}' and kind='matrimony_interest'`)
check('interest notification created without private details', r && !/Fathima|Mohamed/.test(r.title + r.body) && r.link.startsWith('/matches'), r)
ids = await discoverIds(F1); check('member with a pending interest leaves suggestions', !ids.includes(P[M1]), ids)

await as(F1, `select matrimony_withdraw_interest('${I1}')`)
r = await one(`select status from match_interests where id='${I1}'`); check('sender can withdraw a pending interest', r.status === 'withdrawn', r)
r = await as(M1, `select matrimony_respond_interest('${I1}', true)`); check('withdrawn interest cannot be accepted', isErr(r), r)
r = await as(F1, `select matrimony_send_interest('${P[M1]}')`); check('repeat interest blocked during the 30-day cooling period', isErr(r) && /30 days/.test(r), r)
r = await as(M1, `select matrimony_interests('received') as c`); check('withdrawn interest hidden from the recipient', r.length === 0, r)

const I2 = await rpc1(F2, `matrimony_send_interest('${P[M1]}')`)
await as(M1, `select matrimony_respond_interest('${I2}', false)`)
r = await one(`select status from match_interests where id='${I2}'`); check('recipient can decline', r.status === 'declined', r)
r = await as(F2, `select matrimony_send_interest('${P[M1]}')`); check('declined sender cannot send again', isErr(r) && /declined/.test(r), r)
r = await one(`select count(*)::int n from notifications where user_id='${F2}' and kind='matrimony_declined'`); check('decline notification sent', r.n === 1, r)
r = await as(F2, `select matrimony_interests('sent') as c`); check('sent list shows declined status', r[0]?.c.status === 'declined', r)

const I3 = await rpc1(M1, `matrimony_send_interest('${P[F1]}')`)
const INTRO = await rpc1(F1, `matrimony_respond_interest('${I3}', true)`)
check('mutual acceptance creates an introduction', typeof INTRO === 'string', INTRO)
r = await one(`select x.status, c.id cid, (select count(*)::int from conversation_members m where m.conversation_id = c.id) members
  from matrimony_introductions x join conversations c on c.introduction_id = x.id where x.id='${INTRO}'`)
check('introduction has exactly one private two-person conversation', r.status === 'active' && r.members === 2, r)
const CID = r.cid
r = await as(F1, `select matrimony_respond_interest('${I3}', true)`); check('an interest cannot be accepted twice', isErr(r), r)
r = await one(`select count(*)::int n from notifications where user_id='${M1}' and kind='matrimony_accepted'`); check('acceptance notification sent', r.n === 1, r)
r = await as(F1, `select matrimony_introductions_list() as c`); check('introduction listed for both participants', r.length === 1 && r[0].c.conversation_id === CID, r)

// ============================================================ messaging
r = await as(F1, `insert into conversations (kind) values ('matrimony')`); check('conversations cannot be created directly', isErr(r), r)
r = await as(F1, `insert into conversation_members (conversation_id, user_id) values ('${CID}','${F2}')`); check('members cannot be added to a conversation', isErr(r), r)
r = await as(F1, `insert into messages (conversation_id, sender_id, body) values ('${CID}','${F1}','hi')`); check('messages cannot be inserted directly', isErr(r), r)
r = await as(F1, `select * from messages`); check('messages table not directly readable', isErr(r), r)
await as(F1, `select matrimony_send_message('${CID}', 'Assalamu alaikum, thank you for accepting.')`)
await as(M1, `select matrimony_send_message('${CID}', 'Wa alaikum assalam.')`)
r = await as(M1, `select * from matrimony_messages('${CID}', null, 50)`); check('participants read the conversation history', r.length === 2 && r[0].mine === false && r[1].mine === true, r)
r = await as(F2, `select * from matrimony_messages('${CID}', null, 50)`); check('unrelated member cannot read the conversation', isErr(r), r)
r = await as(OUT, `select * from matrimony_messages('${CID}', null, 50)`); check('non-participant cannot read the conversation', isErr(r), r)
r = await as(MOD, `select * from matrimony_messages('${CID}', null, 50)`); check('moderators have no unrestricted access to conversations', isErr(r), r)
r = await as(null, `select * from matrimony_messages('${CID}', null, 50)`); check('guest cannot read conversations', isErr(r), r)
r = await as(F2, `select matrimony_send_message('${CID}', 'intruding')`); check('unrelated member cannot send into the conversation', isErr(r), r)
r = await one(`select count(*)::int n from messages where conversation_id='${CID}'`); check('messages persisted', r.n === 2, r)
r = await as(F1, `select * from message_events`); check('realtime events visible only to their recipient', r.every((e) => e.user_id === F1) && r.length >= 1, r)
r = await as(F1, `select matrimony_conversations() as c`); check('conversation list with unread count', r.length === 1 && r[0].c.unread === 1, r)
await as(F1, `select matrimony_mark_read('${CID}')`)
r = await as(F1, `select matrimony_conversations() as c`); check('unread cleared after reading', r[0].c.unread === 0, r)
r = await rpc1(M1, `matrimony_conversation('${CID}')`); check('read receipt shown when both enable it', r.their_last_read_at !== null && r.can_send === true, r)
await as(M1, `update user_settings set read_receipts=false where user_id='${M1}'`)
r = await rpc1(F1, `matrimony_conversation('${CID}')`); check('read receipts respect privacy preferences', r.their_last_read_at === null, r)
await as(M1, `select matrimony_send_message('${CID}', 'Second')`)
await as(M1, `select matrimony_send_message('${CID}', 'Third')`)
r = await one(`select count(*)::int n from notifications where user_id='${F1}' and kind='matrimony_message' and read_at is null`)
check('one unread message notification per conversation (no spam)', r.n === 1, r)
r = await one(`select body from notifications where user_id='${F1}' and kind='matrimony_message'`); check('message notification contains no message content', !/Second|Third/.test(r.body), r)

// ============================================================ photographs
const fPath = `${P[F1]}/11111111-1111-1111-1111-111111111111.jpg`, mPath = `${P[M1]}/22222222-2222-2222-2222-222222222222.jpg`
r = await as(F1, `insert into storage.objects (bucket_id, name) values ('matrimony-photos','${fPath}')`); check('owner uploads to private matrimony bucket', Array.isArray(r), r)
r = await as(F1, `insert into storage.objects (bucket_id, name) values ('matrimony-photos','${mPath}')`); check('cannot upload into another member’s folder', isErr(r), r)
await as(M1, `insert into storage.objects (bucket_id, name) values ('matrimony-photos','${mPath}')`)
r = await as(F1, `select matrimony_add_photo('${mPath}')`); check('cannot register another member’s photograph', isErr(r), r)
await as(F1, `select matrimony_add_photo('${fPath}')`)
await as(M1, `select matrimony_add_photo('${mPath}')`)
const canSee = async (u, path) => { const x = await as(u, `select name from storage.objects where bucket_id='matrimony-photos' and name='${path}'`); return Array.isArray(x) && x.length === 1 }
check('owner can preview their own photograph', await canSee(F1, fPath), null)
check('photograph hidden after acceptance until the owner authorises', !(await canSee(M1, fPath)), null)
r = await as(M1, `select matrimony_photos_of('${P[F1]}') as p`); check('no photo paths returned without authorisation', r.length === 0, r)
await as(F1, `select matrimony_share_photos('${INTRO}', true)`)
check('authorised introduced member can view', await canSee(M1, fPath), null)
r = await as(M1, `select matrimony_photos_of('${P[F1]}') as p`); check('authorised paths returned', r.length === 1, r)
check('sharing is independent: F1 still cannot see M1’s photos', !(await canSee(F1, mPath)), null)
check('unrelated member never sees photographs', !(await canSee(F2, fPath)), null)
check('guest never sees photographs', !(await canSee(null, fPath)), null)
check('moderator has no photograph access', !(await canSee(MOD, fPath)), null)
const dPath = `${P[F2]}/33333333-3333-3333-3333-333333333333.jpg`
await as(F2, `insert into storage.objects (bucket_id, name) values ('matrimony-photos','${dPath}')`)
r = await as(M1, `select name from storage.objects where bucket_id='matrimony-photos' and name='${dPath}'`); check('photos of members without an introduction stay private', r.length === 0, r)
await as(F1, `select matrimony_share_photos('${INTRO}', false)`)
check('revoked photograph permission takes effect immediately', !(await canSee(M1, fPath)), null)
await as(F1, `select matrimony_share_photos('${INTRO}', true)`)

// ============================================================ family
const REPMAIL = 'repparent@example.com'
const INV = await rpc1(F1, `matrimony_invite_rep('${REPMAIL}', true, false, false)`)
check('family invitation created', typeof INV === 'string', INV)
r = await as(F1, `select matrimony_invite_rep('nobody-here@example.com', true, false, false) as v`); check('invitation responds the same for unknown emails (no account discovery)', Array.isArray(r), r)
r = await as(F1, `select matrimony_invite_rep('fathima@example.com', true, false, false)`); check('cannot invite yourself', isErr(r), r)
r = await one(`select count(*)::int n from notifications where user_id='${REP}' and kind='matrimony_family_invite'`); check('invitee notified', r.n === 1, r)
r = await as(REP, `select matrimony_rep_invitations() as c`); check('invitee sees the pending invitation', r.length === 1 && r[0].c.status === 'pending', r)
r = await as(OUT, `select matrimony_respond_rep('${INV}', true)`); check('another account cannot accept the invitation', isErr(r), r)
r = await as(REP, `select matrimony_family_view('${INV}')`); check('no access before acceptance', isErr(r), r)
const INV_U = await rpc1(F1, `matrimony_invite_rep('unconfirmed@example.com', true, false, false)`)
r = await as(UNC, `select matrimony_respond_rep('${INV_U}', true)`); check('unconfirmed email cannot accept an invitation', isErr(r), r)
await as(F1, `select matrimony_revoke_rep('${INV_U}')`)
await as(REP, `select matrimony_respond_rep('${INV}', true)`)
r = await one(`select status, rep_id from matrimony_family_reps where id='${INV}'`); check('representative explicitly accepts', r.status === 'accepted' && r.rep_id === REP, r)
r = await one(`select count(*)::int n from notifications where user_id='${F1}' and kind='matrimony_family_response'`); check('member notified of acceptance', r.n === 1, r)
r = await one(`select family_access from user_settings where user_id='${F1}'`); check('family setting reflects the real representative state', r.family_access === true, r)
let fv = await rpc1(REP, `matrimony_family_view('${INV}')`)
check('representative sees only permitted categories', fv.profile && fv.introductions === null && fv.interests === null, fv)
check('representative never receives messages, photographs or answers', !JSON.stringify(fv).match(/answers|Assalamu|\.jpg|date_of_birth/), fv)
await as(F1, `select matrimony_update_rep('${INV}', false, true, false)`)
fv = await rpc1(REP, `matrimony_family_view('${INV}')`)
check('member changes sharing permissions precisely', fv.profile === null && Array.isArray(fv.introductions) && fv.introductions.length === 1, fv)
r = await one(`select count(*)::int n from notifications where user_id='${REP}' and kind='matrimony_family_permissions'`); check('representative notified of permission change', r.n === 1, r)
const I4 = await rpc1(M3, `matrimony_send_interest('${P[F1]}')`)
r = await as(REP, `select matrimony_respond_interest('${I4}', true)`); check('representative cannot accept introductions for the member', isErr(r), r)
r = await as(REP, `select matrimony_share_photos('${INTRO}', true)`); check('representative cannot share the member’s photographs', isErr(r), r)
await as(F1, `select matrimony_revoke_rep('${INV}')`)
r = await as(REP, `select matrimony_family_view('${INV}')`); check('revoked representative loses access', isErr(r), r)
r = await one(`select family_access from user_settings where user_id='${F1}'`); check('family setting cleared on revocation', r.family_access === false, r)
const INV2 = await rpc1(F2, `matrimony_invite_rep('${REPMAIL}', true, false, false)`)
await as(REP, `select matrimony_respond_rep('${INV2}', false)`)
r = await one(`select status from matrimony_family_reps where id='${INV2}'`); check('invitation can be declined', r.status === 'declined', r)

// ============================================== moderation & governance
const ORG = (await as(ORGOWN, `insert into associations (name, district) values ('Kandy Malay Circle','Kandy') returning id`))[0].id
await as(ADMIN, `select verify_association('${ORG}','approve')`)
for (const u of [PRES, F2]) { await as(u, `select request_join_association('${ORG}')`); await as(ORGOWN, `select review_association_member('${ORG}','${u}',true)`) }
await as(ORGOWN, `select set_association_member_role('${ORG}','${PRES}','president')`)
const EV = (await as(PRES, `insert into events (association_id, title, category, starts_at, venue) values ('${ORG}','Malay Heritage Evening','cultural', now() + interval '9 days', 'Kandy') returning id`))[0].id
r = await as(PRES, `select publish_event('${EV}')`); check('existing permissions unchanged: president publishes events', !isErr(r), r)
await as(F2, `select register_for_event('${EV}')`)
r = await as(PRES, `select set_association_member_role('${ORG}','${F2}','organizer')`); check('existing permissions unchanged: president cannot assign roles', isErr(r), r)
for (const [u, label] of [[ORGOWN, 'organisation owner'], [PRES, 'organisation president']]) {
  r = await as(u, `select matrimony_mod_reports('pending')`); check(`${label} has no matrimonial moderation access`, isErr(r), r)
  r = await as(u, `select matrimony_mod_verifications()`); check(`${label} cannot see verification documents`, isErr(r), r)
}
r = await rpc1(PRES, `can_moderate_matrimony()`); check('organisation roles do not grant matrimony moderation', r === false, r)
r = await rpc1(MOD, `can_moderate_matrimony()`); check('platform moderators can moderate matrimony', r === true, r)
r = await as(F1, `insert into user_roles (user_id, role) values ('${F1}','moderator')`); check('members cannot grant themselves moderator', isErr(r), r)
r = await as(F1, `select set_user_role('${F1}','moderator',true)`); check('set_user_role refuses non-admins', isErr(r), r)

const msgId = (await one(`select id from messages where conversation_id='${CID}' and sender_id='${M1}' order by created_at limit 1`)).id
const REPT = await rpc1(F1, `matrimony_report('${P[M1]}', 'message', 'Pressured me to share my phone number', '${msgId}', false)`)
check('message report submitted', typeof REPT === 'string', REPT)
r = await as(F1, `select matrimony_report('${P[M1]}', 'message', 'x', '${msgId}', false)`); check('report needs a reason', isErr(r), r)
r = await as(F2, `select matrimony_report('${P[M1]}', 'message', 'Fabricated report', '${msgId}', false)`); check('cannot report a message from a conversation you are not in', isErr(r), r)
r = await as(OUT, `select matrimony_report('${P[M1]}', 'profile', 'Never met this person')`); check('only members who encountered a profile can report it', isErr(r), r)
r = await as(MOD, `select matrimony_mod_reports('pending') as c`)
check('moderator sees the report with only the single reported message', r.length === 1 && r[0].c.message_excerpt === 'Wa alaikum assalam.' && !('reporter' in r[0].c) && !JSON.stringify(r[0].c).includes(F1), r)
check('moderator view excludes date of birth and contact details', !JSON.stringify(r[0].c).match(/date_of_birth|@example/), r)
r = await as(M1, `select * from matrimony_reports`); check('reports not directly readable', isErr(r), r)
const impRep = await rpc1(F2, `matrimony_report('${P[SUS]}', 'impersonation', 'Using photographs of someone I know')`)
check('impersonation report accepted', typeof impRep === 'string', impRep)
r = await as(MOD, `select matrimony_mod_resolve_report('${impRep}', 'actioned', 'Impersonation confirmed', true)`)
r = await one(`select suspended_at is not null s from matrimony_profiles where user_id='${SUS}'`); check('moderator suspends the matrimonial profile', r.s, r)
ids = await discoverIds(F2); check('suspended profile excluded from discovery', !ids.includes(P[SUS]), ids)
r = await as(F2, `select matrimony_view('${P[SUS]}')`); check('suspended profile cannot be viewed', isErr(r), r)
r = await as(SUS, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('suspended member cannot discover', isErr(r) && /suspended/.test(r), r)
r = await as(SUS, `select full_name from profiles where id='${SUS}'`); check('community account unaffected by matrimonial suspension', r.length === 1, r)
r = await one(`select count(*)::int n from audit_logs where action in ('matrimony.profile_suspended','matrimony.report_actioned')`); check('privileged actions audited', r.n === 2, r)
r = await one(`select count(*)::int n from notifications where user_id='${SUS}' and kind='matrimony_moderation'`); check('suspended member notified', r.n === 1, r)
r = await one(`select count(*)::int n from notifications where user_id='${F2}' and kind='matrimony_moderation'`); check('reporter told the report was reviewed', r.n === 1, r)
r = await as(MOD, `select matrimony_mod_resolve_report('${impRep}', 'dismissed', 'second look')`); check('a report is reviewed once', isErr(r), r)
await as(MOD, `select matrimony_mod_reinstate('${P[SUS]}', 'Appeal upheld')`)
r = await one(`select suspended_at from matrimony_profiles where user_id='${SUS}'`); check('moderator can reinstate', r.suspended_at === null, r)
r = await as(F1, `select matrimony_mod_suspend('${P[M1]}', 'not allowed')`); check('members cannot suspend others', isErr(r), r)

// identity verification by document (only while an administrator has enabled document uploads)
await as(DOCU, `select matrimony_start('Dania', (current_date - interval '29 years')::date, true)`)
const P_DOCU = await pid(DOCU)
const docPath = `${P_DOCU}/44444444-4444-4444-4444-444444444444.jpg`
r = await as(DOCU, `insert into storage.objects (bucket_id, name) values ('matrimony-verification','${docPath}')`); check('identity documents cannot be uploaded while document collection is disabled', isErr(r), r)
r = await as(DOCU, `select matrimony_request_verification('nic', '${docPath}')`); check('document verification refused while disabled (in-person offered instead)', isErr(r) && /in-person/.test(r), r)
r = await as(MOD, `select matrimony_set_document_uploads(true)`); check('only administrators can enable document collection', isErr(r), r)
await as(ADMIN, `select matrimony_set_document_uploads(true)`)
await as(DOCU, `insert into storage.objects (bucket_id, name) values ('matrimony-verification','${docPath}')`)
const VR = await rpc1(DOCU, `matrimony_request_verification('nic', '${docPath}')`)
check('verification request submitted', typeof VR === 'string', VR)
r = await one(`select identity_status from matrimony_profiles where user_id='${DOCU}'`); check('identity pending, not verified', r.identity_status === 'pending', r)
r = await as(DOCU, `select matrimony_save_profile('{"date_of_birth":"1990-01-01"}'::jsonb)`); check('date of birth locked while verification is pending', isErr(r), r)
r = await rpc1(DOCU, `matrimony_preview()`); check('unverified identity never shows a verified badge, even with a confirmed email', r.email_confirmed === true && r.identity_verified === false && r.age_verified === false, r)
const docVisible = async (u) => { const x = await as(u, `select name from storage.objects where bucket_id='matrimony-verification' and name='${docPath}'`); return Array.isArray(x) && x.length === 1 }
check('moderator can open the pending document', await docVisible(MOD), null)
check('other members cannot open identity documents', !(await docVisible(M1)), null)
check('organisation officers cannot open identity documents', !(await docVisible(ORGOWN)), null)
r = await as(MOD, `select matrimony_mod_verifications() as c`); check('moderator queue lists the pending request', r.some((x) => x.c.id === VR), r)
await as(MOD, `select matrimony_mod_review_verification('${VR}', true, '')`)
r = await one(`select identity_status, adult_verified_at is not null a from matrimony_profiles where user_id='${DOCU}'`); check('identity and age verified only by a moderator decision', r.identity_status === 'verified' && r.a, r)
check('ordinary members still cannot read the document queued for deletion', !(await docVisible(M1)) && !(await docVisible(ORGOWN)), null)
r = await rpc1(MOD, `matrimony_document_cleanup_confirm('${docPath}')`); check('deletion is not confirmed while the file still exists', r === false, r)
await as(MOD, `delete from storage.objects where bucket_id='matrimony-verification' and name='${docPath}'`)
r = await rpc1(MOD, `matrimony_document_cleanup_confirm('${docPath}')`); check('deletion confirmed only after the file is gone', r === true, r)
r = await one(`select document_path, (select count(*)::int from storage.objects where name='${docPath}') files from matrimony_verification_requests where id='${VR}'`)
check('document reference and file removed after review', r.document_path === null && r.files === 0, r)
check('no one can read the document once deletion is confirmed', !(await docVisible(MOD)) && !(await docVisible(DOCU)), null)
r = await one(`select count(*)::int n from notifications where user_id='${DOCU}' and kind='matrimony_verification'`); check('verification result notified', r.n === 1, r)
r = await one(`select count(*)::int n from audit_logs where action='matrimony.verification_approved' and target='${DOCU}'`); check('verification decision audited', r.n === 1, r)
const modDoc = `${await (async () => { await as(MOD, `select matrimony_start('Moderator', '1985-05-05', true)`); return pid(MOD) })()}/55555555-5555-5555-5555-555555555555.pdf`
await as(MOD, `insert into storage.objects (bucket_id, name) values ('matrimony-verification','${modDoc}')`)
const MVR = await rpc1(MOD, `matrimony_request_verification('passport', '${modDoc}')`)
r = await as(MOD, `select matrimony_mod_review_verification('${MVR}', true, '')`); check('moderators cannot verify themselves', isErr(r), r)
await as(ADMIN, `select matrimony_set_document_uploads(false)`)

// ============================================================ blocking
await as(M1, `select matrimony_block('${P[F1]}')`)
r = await one(`select status from matrimony_introductions where id='${INTRO}'`); check('blocking ends the introduction', r.status === 'ended', r)
r = await as(F1, `select matrimony_send_message('${CID}', 'Are you there?')`); check('blocked members cannot message', isErr(r), r)
r = await as(F1, `select matrimony_conversations() as c`); check('conversation hidden after blocking', r.length === 0, r)
check('blocking revokes photograph access', !(await canSee(M1, fPath)), null)
r = await as(F1, `select matrimony_saved_list() as c`); check('saved profile removed after blocking', r.length === 0, r)
r = await as(F1, `select matrimony_view('${P[M1]}')`); check('blocked profile cannot be viewed', isErr(r), r)
r = await as(F1, `select matrimony_send_interest('${P[M1]}')`); check('no interests between blocked members', isErr(r), r)
ids = await discoverIds(M1); check('blocked member excluded from discovery both ways', !ids.includes(P[F1]), ids)
r = await as(M1, `select matrimony_blocked_list() as c`); check('blocked list available for unblocking', r.length === 1, r)
await as(M1, `select matrimony_unblock('${P[F1]}')`)
r = await one(`select status from matrimony_introductions where id='${INTRO}'`); check('unblocking does not silently restore an introduction', r.status === 'ended', r)

// ended introductions
const I5 = await rpc1(M3, `matrimony_send_interest('${P[F2]}')`)
const INTRO2 = await rpc1(F2, `matrimony_respond_interest('${I5}', true)`)
const CID2 = (await one(`select id from conversations where introduction_id='${INTRO2}'`)).id
await as(M3, `select matrimony_send_message('${CID2}', 'Hello')`)
r = await as(F2, `select matrimony_end_introduction('${INTRO2}')`); check('either participant can end an introduction', !isErr(r), r)
r = await as(M3, `select matrimony_send_message('${CID2}', 'Wait')`); check('no messages after the introduction ends', isErr(r) && /ended/.test(r), r)
r = await one(`select count(*)::int n from notifications where user_id='${M3}' and kind='matrimony_ended'`); check('other participant notified of the ending', r.n === 1, r)
r = await as(M3, `select matrimony_end_introduction('${INTRO2}')`); check('an introduction ends only once', isErr(r), r)
r = await as(OUT, `select matrimony_end_introduction('${INTRO2}')`); check('unrelated members cannot end introductions', isErr(r), r)

// ============================================================ rate limits
await db.exec(`insert into matrimony_rate_events (user_id, action) select '${M5}', 'discover' from generate_series(1, 120)`)
r = await as(M5, `select matrimony_discover('{}'::jsonb, 12, 0)`); check('discovery rate limited (anti-scraping)', isErr(r) && /Too many/.test(r), r)

// ======================================================= account lifecycle
await as(M3, `select matrimony_pause()`)
ids = await discoverIds(F1); check('paused profile hidden from discovery', !ids.includes(P[M3]), ids)
r = await as(M3, `select matrimony_send_interest('${P[F1]}')`); check('paused member cannot send interests', isErr(r), r)
r = await one(`select matrimony_visible from user_settings where user_id='${M3}'`); check('settings reflect the pause', r.matrimony_visible === false, r)
await as(M3, `select matrimony_resume()`)
r = await one(`select matrimony_pair_eligible('${F1}','${M3}') e`); check('resumed profile is discoverable again', r.e === true, r)
r = await one(`select status from matrimony_profiles where user_id='${M3}'`); check('profile reactivated', r.status === 'active', r)

await as(F2, `select matrimony_delete_profile()`)
r = await one(`select count(*)::int n from matrimony_profiles where user_id='${F2}'`); check('matrimonial profile deleted', r.n === 0, r)
r = await one(`select (select count(*)::int from profiles where id='${F2}') p, (select count(*)::int from association_members where user_id='${F2}' and status='active') m,
  (select count(*)::int from event_rsvps where user_id='${F2}' and status='confirmed') e`)
check('community profile, organisation membership and event registration kept', r.p === 1 && r.m === 1 && r.e === 1, r)
r = await one(`select (select count(*)::int from match_interests where '${F2}' in (from_user, to_user)) i, (select count(*)::int from matrimony_introductions where '${F2}' in (user_a, user_b)) x,
  (select count(*)::int from conversations c where c.introduction_id = '${INTRO2}') c`)
check('interests, introductions and private conversations removed', r.i === 0 && r.x === 0 && r.c === 0, r)
r = await one(`select matrimony_visible from user_settings where user_id='${F2}'`); check('settings reset after profile deletion', r.matrimony_visible === false, r)
r = await as(F2, `delete from storage.objects where bucket_id='matrimony-photos' and name='${dPath}' returning name`)
check('storage cleanup: owner can delete own photograph files before removal', Array.isArray(r), r)
r = await as(F2, `select matrimony_start('Farah', (current_date - interval '26 years')::date, true)`); check('member may start again after deleting', !isErr(r), r)

await as(MOD, `select matrimony_mod_suspend('${P[M4]}', 'Abusive messages to several members')`)
await as(M4, `select matrimony_delete_profile()`)
r = await as(M4, `select matrimony_start('Mustafa', '1990-02-02', true)`); check('deleting while suspended does not allow a fresh start', isErr(r) && /restricted/.test(r), r)

// full account deletion with organisation safeguards
await mk(DEL, 34, 'male', prefsM, answersFor(31))
const P_DEL = await pid(DEL)
const I6 = await rpc1(DEL, `matrimony_send_interest('${P[F1]}')`)
const INTRO3 = await rpc1(F1, `matrimony_respond_interest('${I6}', true)`)
const CID3 = (await one(`select id from conversations where introduction_id='${INTRO3}'`)).id
await as(DEL, `select matrimony_send_message('${CID3}', 'Nice to meet you')`)
const delMsg = (await one(`select id from messages where conversation_id='${CID3}'`)).id
await rpc1(F1, `matrimony_report('${P_DEL}', 'message', 'Inappropriate request', '${delMsg}', false)`)
await as(DEL, `insert into storage.objects (bucket_id, name) values ('matrimony-photos','${P_DEL}/66666666-6666-6666-6666-666666666666.jpg')`)
await as(DEL, `select matrimony_add_photo('${P_DEL}/66666666-6666-6666-6666-666666666666.jpg')`)
r = await rpc1(DEL, `account_deletion_check()`); check('deletion pre-check passes without organisation obligations', r === null, r)
r = await as(DEL, `select delete_my_account()`); check('full account deletion succeeds', !isErr(r), r)
r = await one(`select (select count(*)::int from matrimony_profiles where user_id='${DEL}') p, (select count(*)::int from conversations where id='${CID3}') c,
  (select count(*)::int from matrimony_photos where user_id='${DEL}') ph, (select count(*)::int from match_interests where '${DEL}' in (from_user, to_user)) i`)
check('account deletion removes matrimonial profile, photos, interests and conversations', r.p === 0 && r.c === 0 && r.ph === 0 && r.i === 0, r)
r = await one(`select reported_id, message_excerpt from matrimony_reports where kind='message' and reason='Inappropriate request'`)
check('reports about a deleted account are anonymised', r.reported_id === null && r.message_excerpt === null, r)
r = await one(`select count(*)::int n from notifications where user_id='${F1}' and kind='matrimony_ended'`); check('partner notified that the introduction ended', r.n >= 1, r)
r = await as(F1, `select name from storage.objects where bucket_id='matrimony-photos' and name like '${P_DEL}/%'`); check('orphaned files (if any) are unreadable', r.length === 0, r)

await mk(ORGOWN, 38, 'male', prefsM, answersFor(41))
r = await rpc1(ORGOWN, `account_deletion_check()`); check('organisation owner with members is warned before any deletion', typeof r === 'string' && /Transfer ownership/.test(r), r)
r = await as(ORGOWN, `select delete_my_account()`); check('organisation ownership safeguard still blocks deletion', isErr(r), r)
r = await one(`select count(*)::int n from matrimony_profiles where user_id='${ORGOWN}'`); check('blocked deletion leaves matrimonial data intact', r.n === 1, r)

finish()
