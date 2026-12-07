// Phase 3.2 governance suite. Seeds realistic data under migrations 0001–0004, applies 0005,
// then proves: data preserved, single owner, owner-only governance, read-only official roles,
// officer publishing, suspension handling, scoped galleries, platform separation,
// waiting-list promotion, per-attendee reminders, ownership transfer and account deletion.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr, applyRest } = await setup('governance', { until: '0004' })

const U = (n) => `00000000-0000-0000-0000-0000000001${String(n).padStart(2, '0')}`
const ADMIN = U(1), MOD = U(2), REP = U(3), OWN = U(4), CO = U(5), PRES = U(6), SEC = U(7), TRE = U(8), ORG = U(9), MEM = U(10), A2OWN = U(11), OUT = U(12), W1 = U(13), W2 = U(14), W3 = U(15)
const users = [[ADMIN, 'Ayesha Admin'], [MOD, 'Musa Moderator'], [REP, 'Rashid Rep'], [OWN, 'Omar Owner'], [CO, 'Cora Co-owner'], [PRES, 'Priya President'], [SEC, 'Sami Secretary'], [TRE, 'Tariq Treasurer'], [ORG, 'Oriel Organiser'], [MEM, 'Mina Member'], [A2OWN, 'Other Owner'], [OUT, 'Outsider'], [W1, 'Wafa One'], [W2, 'Waleed Two'], [W3, 'Wardah Three']]
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ${users.map(([id, n]) => `('${id}','${id}@x','{"full_name":"${n}"}')`).join(',')};
  insert into user_roles (user_id, role) values ('${ADMIN}','admin'),('${MOD}','moderator'),('${REP}','verified_rep');`)
const one = async (sql) => (await db.query(sql)).rows[0]
let r

// ------------------------------------------------------------ seed under 0004 rules
const A = (await as(OWN, `insert into associations (name, district) values ('Slave Island Malay Society','Colombo') returning id`))[0].id
const A2 = (await as(A2OWN, `insert into associations (name) values ('Hambantota Malay Union') returning id`))[0].id
await as(ADMIN, `select verify_association('${A}','approve')`)
await as(ADMIN, `select verify_association('${A2}','approve')`)
for (const u of [CO, PRES, SEC, TRE, ORG, MEM, W1, W2, W3]) await as(u, `select request_join_association('${A}')`)
for (const u of [CO, PRES, SEC, TRE, ORG, MEM, W1, W2, W3]) await as(OWN, `select review_association_member('${A}','${u}',true)`)
await as(OWN, `select set_association_member_role('${A}','${CO}','owner')`) // allowed under 0004 (second owner)
await as(OWN, `select set_association_member_role('${A}','${PRES}','president')`)
await as(OWN, `select set_association_member_role('${A}','${SEC}','secretary')`)
await as(OWN, `select set_association_member_role('${A}','${ORG}','organizer')`)
await as(SEC, `select set_committee_listing('${A}', true, 'Founder & Owner')`) // misleading self-typed title (0004)
const evSql = (title, extra = '', vals = '') => `insert into events (association_id, title, category, starts_at, venue${extra}) values ('${A}','${title}','cultural', now() + interval '5 days', 'BMICH'${vals}) returning id`
const LEGACY = (await as(ORG, evSql('Legacy Gala', ', capacity', ', 2')))[0].id
await as(MOD, `select review_event('${LEGACY}','approve')`)
for (const u of [MEM, W1, W2]) await as(u, `select register_for_event('${LEGACY}')`) // MEM, W1 confirmed; W2 waitlisted
const SEC_DRAFT = (await as(SEC, evSql('Secretary Draft')))[0].id // pending event created by a secretary under 0004
await db.exec(`insert into events (association_id, title, category, starts_at, status, published_at) values ('${A}','Soon Gathering','social', now() + interval '3 hours', 'approved', now())`)
const SOON = (await one(`select id from events where title='Soon Gathering'`)).id
await as(MEM, `select register_for_event('${SOON}')`)
await as(MEM, `select send_event_reminders()`) // old per-event reminder already sent to MEM
const before = (await db.query(`select event_id, user_id, status, ticket_code from event_rsvps order by event_id, user_id`)).rows

// ------------------------------------------------------------ apply 0005
await applyRest()

r = (await db.query(`select event_id, user_id, status, ticket_code from event_rsvps order by event_id, user_id`)).rows
check('existing registrations and ticket codes preserved', JSON.stringify(r) === JSON.stringify(before), { before, r })
r = await one(`select status, confirmed_count, waitlist_count from events where id='${LEGACY}'`)
check('existing published event intact with consistent counts', r.status === 'approved' && r.confirmed_count === 2 && r.waitlist_count === 1, r)
r = await one(`select count(*)::int n from association_members where association_id='${A}' and status='active'`)
check('existing memberships preserved', r.n === 10, r)
r = await one(`select owner_id, founder_id, (select role from association_members where association_id='${A}' and user_id='${CO}') co from associations where id='${A}'`)
check('single authoritative owner; extra owner demoted to president; founder recorded', r.owner_id === OWN && r.founder_id === OWN && r.co === 'president', r)
r = await one(`select count(*)::int n from association_members where association_id='${A}' and role='owner'`); check('exactly one owner row', r.n === 1, r)
r = await one(`select count(*)::int n from audit_logs where action='association.extra_owner_demoted'`); check('owner normalisation audited', r.n === 1, r)
r = await one(`select count(*)::int n from association_members where public_title is not null`); check('misleading public titles cleared', r.n === 0, r)
r = await one(`select status from events where id='${SEC_DRAFT}'`); check('existing pending event kept as a draft', r.status === 'pending', r)

// ------------------------------------------------------------ ownership
const B = (await as(OUT, `insert into associations (name, owner_id) values ('Outsider Club','${MEM}') returning id, owner_id, founder_id`))[0]
check('registrant automatically becomes owner and founder', B.owner_id === OUT && B.founder_id === OUT, B)
r = await one(`select role, status from association_members where association_id='${B.id}' and user_id='${OUT}'`); check('owner membership created', r.role === 'owner' && r.status === 'active', r)
r = await as(OWN, `select set_association_member_role('${A}','${PRES}','owner')`); check('ordinary role assignment cannot create another owner', isErr(r), r)
r = await as(MEM, `select set_association_member_role('${A}','${MEM}','owner')`); check('member cannot grant themselves ownership', isErr(r), r)
r = await as(MEM, `update association_members set role='owner' where user_id='${MEM}' returning 1`); check('no direct role update', isErr(r) || r.length === 0, r)
r = await as(MEM, `update associations set owner_id='${MEM}' where id='${A}' returning 1`); check('member cannot take owner_id', isErr(r) || r.length === 0, r)
r = await as(OWN, `update associations set owner_id='${MEM}', founder_id='${MEM}', description='Est. 1922' where id='${A}' returning owner_id, founder_id`)
check('owner cannot rewrite owner/founder via profile edit', Array.isArray(r) && r[0].owner_id === OWN && r[0].founder_id === OWN, r)
r = await db.query(`insert into association_members (association_id, user_id, role, status) values ('${A}','${OUT}','owner','active')`).then(() => 'ok', (e) => 'ERR ' + e.message)
check('database forbids a second owner row', isErr(r) || String(r).startsWith('ERR'), r)
r = await as(OWN, `select remove_association_member('${A}','${OWN}')`); check('owner cannot leave', isErr(r), r)
r = await as(PRES, `select remove_association_member('${A}','${OWN}')`); check('owner cannot be removed', isErr(r), r)

// ------------------------------------------------------------ owner-only governance
r = await as(OWN, `select set_association_member_role('${A}','${TRE}','treasurer')`); check('owner appoints treasurer', Array.isArray(r), r)
for (const [u, label] of [[PRES, 'president'], [SEC, 'secretary'], [TRE, 'treasurer'], [ORG, 'event organiser'], [MEM, 'member']]) {
  r = await as(u, `select set_association_member_role('${A}','${W3}','committee')`); check(`${label} cannot assign roles`, isErr(r), r)
}
await as(OUT, `select request_join_association('${A}')`)
r = await as(PRES, `select review_association_member('${A}','${OUT}',true)`); check('president cannot approve memberships', isErr(r), r)
r = await as(ORG, `select review_association_member('${A}','${OUT}',true)`); check('event organiser cannot approve memberships', isErr(r), r)
r = await as(PRES, `select remove_association_member('${A}','${W3}')`); check('president cannot remove members', isErr(r), r)
r = await as(PRES, `select * from association_member_list('${A}')`); check('president cannot view member list', isErr(r), r)
r = await as(ADMIN, `select * from association_member_list('${A}')`); check('platform admin cannot view member list', isErr(r), r)
r = await as(PRES, `update associations set description='by president' where id='${A}' returning 1`); check('president cannot edit organisation profile', isErr(r) || r.length === 0, r)
r = await as(PRES, `insert into association_announcements (association_id, author_id, title, body) values ('${A}','${PRES}','Notice','x')`); check('president cannot post announcements', isErr(r), r)
r = await as(OWN, `select review_association_member('${A}','${OUT}',true)`); check('owner approves membership', Array.isArray(r), r)
r = await as(OWN, `select set_association_member_role('${A}','${W3}','committee')`); check('owner appoints committee member', Array.isArray(r), r)
r = await as(OWN, `select remove_association_member('${A}','${OUT}')`); check('owner removes a member', Array.isArray(r), r)
r = await as(W3, `select remove_association_member('${A}','${W3}')`); check('member may leave voluntarily', Array.isArray(r), r)
await as(W3, `select request_join_association('${A}')`); await as(OWN, `select review_association_member('${A}','${W3}',true)`)

// ------------------------------------------------------------ committee listing
r = await as(SEC, `select set_committee_listing('${A}', true, 'Owner')`)
r = await one(`select public_title, show_on_profile from association_members where association_id='${A}' and user_id='${SEC}'`)
check('set_committee_listing ignores supplied titles', r.public_title === null && r.show_on_profile === true, r)
r = await as(SEC, `update association_members set public_title='Founder' where user_id='${SEC}' returning 1`); check('public_title not directly writable', isErr(r) || r.length === 0, r)
r = await db.query(`update association_members set public_title='Founder' where user_id='${SEC}'`).then(() => 'ok', (e) => 'ERR ' + e.message)
check('database constraint rejects any public title', String(r).startsWith('ERR'), r)
await as(OWN, `select set_committee_listing('${A}', true)`)
r = await as(null, `select full_name, role, is_founder from association_committee('${A}')`)
check('committee shows official roles; founder flagged', r.some((x) => x.full_name === 'Sami Secretary' && x.role === 'secretary') && r.some((x) => x.full_name === 'Omar Owner' && x.role === 'owner' && x.is_founder) && !r.some((x) => x.role === 'member'), r)
await as(SEC, `select set_committee_listing('${A}', false)`)
r = await as(null, `select full_name from association_committee('${A}')`); check('committee consent can be withdrawn', !r.some((x) => x.full_name === 'Sami Secretary'), r)

// ------------------------------------------------------------ publishing
const draft = async (who, title, assoc = A) => {
  const x = await as(who, `insert into events (association_id, title, category, starts_at, venue) values ('${assoc}','${title}','social', now() + interval '10 days', 'Hall') returning id`)
  return Array.isArray(x) ? x[0].id : x
}
for (const [u, label] of [[OWN, 'owner'], [PRES, 'president'], [ORG, 'event organiser']]) {
  const id = await draft(u, `${label} event`)
  r = await as(u, `select publish_event('${id}')`); check(`${label} publishes own organisation's event`, Array.isArray(r), r)
}
r = await as(PRES, `select publish_event('${SEC_DRAFT}')`); check('president publishes an internal (legacy) draft', Array.isArray(r), r)
for (const [u, label] of [[SEC, 'secretary'], [TRE, 'treasurer'], [W3, 'committee member'], [MEM, 'member']]) {
  r = await draft(u, `${label} attempt`); check(`${label} cannot create events`, isErr(r), r)
}
const D2 = await draft(ORG, 'Second draft')
for (const [u, label] of [[SEC, 'secretary'], [MEM, 'member'], [A2OWN, 'other organisation owner'], [ADMIN, 'platform admin'], [MOD, 'platform moderator']]) {
  r = await as(u, `select publish_event('${D2}')`); check(`${label} cannot publish`, isErr(r), r)
}
r = await as(ORG, `update events set title='Renamed draft', capacity=50 where id='${D2}' returning title`); check('organiser edits draft', r[0]?.title === 'Renamed draft', r)
r = await as(ORG, `select delete_event_draft('${D2}')`); check('organiser deletes a draft', Array.isArray(r), r)
r = await as(ORG, `select delete_event_draft('${LEGACY}')`); check('published events cannot be deleted', isErr(r), r)
const PEND = (await as(MEM, `insert into associations (name) values ('Pending Society') returning id`))[0].id
r = await draft(MEM, 'Unverified event', PEND); check('unverified organisation cannot create events', isErr(r), r)
await db.exec(`insert into events (association_id, title, category, starts_at) values ('${PEND}','Seeded draft','social', now() + interval '9 days')`)
const PD = (await one(`select id from events where title='Seeded draft'`)).id
r = await as(MEM, `select publish_event('${PD}')`); check('unverified organisation cannot publish', isErr(r) && /verified/.test(r), r)

// ------------------------------------------------------------ cross-organisation isolation & platform separation
const OTHER = await draft(A2OWN, 'Other org event', A2)
await as(A2OWN, `select publish_event('${OTHER}')`)
r = await as(PRES, `select cancel_event('${OTHER}','not ours at all')`); check('officers cannot cancel other organisations\u2019 events', isErr(r), r)
r = await as(ORG, `update events set title='x' where id='${OTHER}' returning 1`); check('officers cannot edit other organisations\u2019 events', isErr(r) || r.length === 0, r)
r = await as(ORG, `select * from event_attendees('${OTHER}')`); check('officers cannot see other organisations\u2019 attendees', isErr(r), r)
r = await as(PRES, `insert into association_gallery (association_id, path, uploaded_by) values ('${A2}','associations/${A2}/gallery/x.jpg','${PRES}')`); check('officers cannot add to other organisations\u2019 gallery', isErr(r), r)
for (const [u, label] of [[OWN, 'owner'], [PRES, 'president'], [ORG, 'event organiser']]) {
  r = await as(u, `select verify_association('${A2}','suspend','Trying platform powers')`); check(`${label} cannot use platform verification`, isErr(r), r)
  r = await as(u, `select set_user_role('${u}','moderator',true)`); check(`${label} cannot grant platform roles`, isErr(r), r)
  r = await as(u, `select platform_remove_event('${OTHER}','Trying platform safety removal')`); check(`${label} cannot use platform safety removal`, isErr(r), r)
}
await db.exec(`insert into janazah_announcements (submitted_by, deceased_name, date_of_death, district, family_consent) values ('${MEM}','Haji Test','2025-11-20','Colombo',true)`)
const J = (await one(`select id from janazah_announcements where deceased_name='Haji Test'`)).id
r = await as(OWN, `select review_janazah('${J}','approve')`); check('organisation owner cannot moderate Janazah', isErr(r), r)
r = await as(PRES, `select id from janazah_announcements where id='${J}'`); check('organisation officer cannot see pending Janazah', r.length === 0, r)
r = await as(ADMIN, `select check_in_ticket('${LEGACY}','AAAAAAAAAAAAAAAA')`); check('platform admin cannot check in without organisation role', isErr(r), r)
r = await as(ADMIN, `update events set title='admin edit' where id='${LEGACY}' returning 1`); check('platform admin cannot edit organisation events', isErr(r) || r.length === 0, r)
r = await as(MEM, `select platform_remove_event('${OTHER}','Members cannot use safety removal')`); check('members cannot use platform removal', isErr(r), r)
r = await as(MOD, `select platform_remove_event('${OTHER}','short')`); check('platform removal requires a recorded reason', isErr(r), r)
r = await as(MOD, `select platform_remove_event('${OTHER}','Reported for misleading fundraising claims')`); check('platform moderator removes an event for safety', Array.isArray(r), r)
r = await one(`select status, removed_by_platform, (select count(*)::int from audit_logs where action='platform.event_removed') a from events where id='${OTHER}'`)
check('platform removal is a separate audited action', r.status === 'cancelled' && r.removed_by_platform && r.a === 1, r)

// ------------------------------------------------------------ galleries & media
r = await as(PRES, `insert into association_gallery (association_id, path, uploaded_by) values ('${A}','associations/${A}/gallery/a.jpg','${PRES}') returning 1`); check('president adds to organisation gallery', Array.isArray(r) && r.length === 1, r)
r = await as(ORG, `insert into event_gallery (event_id, path, uploaded_by) values ('${LEGACY}','events/${LEGACY}/g.jpg','${ORG}') returning 1`); check('event organiser adds event photos', Array.isArray(r) && r.length === 1, r)
r = await as(SEC, `insert into association_gallery (association_id, path, uploaded_by) values ('${A}','associations/${A}/gallery/b.jpg','${SEC}')`); check('secretary cannot add gallery photos', isErr(r), r)
r = await as(MEM, `insert into event_gallery (event_id, path, uploaded_by) values ('${LEGACY}','events/${LEGACY}/m.jpg','${MEM}')`); check('member cannot add event photos', isErr(r), r)
r = await as(PRES, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A}/gallery/p.jpg') returning 1`); check('president uploads to gallery folder', Array.isArray(r) && r.length === 1, r)
r = await as(PRES, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A}/logo.jpg')`); check('president cannot upload profile media', isErr(r), r)
r = await as(ORG, `insert into storage.objects (bucket_id, name) values ('community-media','events/${LEGACY}/cover.jpg') returning 1`); check('organiser uploads event media', Array.isArray(r) && r.length === 1, r)
r = await as(PRES, `insert into storage.objects (bucket_id, name) values ('community-media','events/${OTHER}/x.jpg')`); check('cross-organisation event media blocked', isErr(r), r)

// ------------------------------------------------------------ waiting list & capacity increase
r = await one(`select status from event_rsvps where event_id='${LEGACY}' and user_id='${W2}'`); check('W2 waitlisted before capacity change', r.status === 'waitlisted', r)
await as(W3, `select register_for_event('${LEGACY}')`)
r = await as(ORG, `update events set capacity=3 where id='${LEGACY}' returning capacity`); check('organiser raises capacity', r[0]?.capacity === 3, r)
r = (await db.query(`select user_id, status, ticket_code from event_rsvps where event_id='${LEGACY}' order by registered_at`)).rows
check('capacity increase promotes in registration order', r.find((x) => x.user_id === W2).status === 'confirmed' && /^[A-HJ-NP-Z2-9]{16}$/.test(r.find((x) => x.user_id === W2).ticket_code) && r.find((x) => x.user_id === W3).status === 'waitlisted', r)
r = await one(`select confirmed_count, waitlist_count from events where id='${LEGACY}'`); check('counts consistent after promotion', r.confirmed_count === 3 && r.waitlist_count === 1, r)
r = await one(`select count(*)::int n from notifications where user_id='${W2}' and kind='event_waitlist_promoted'`); check('promoted attendee notified', r.n === 1, r)

// ------------------------------------------------------------ reminders after migration
r = await as(MEM, `select send_event_reminders() as n`); check('no duplicate reminder for attendees reminded before 0005', r[0]?.n === 0, r)
await as(W1, `select register_for_event('${SOON}')`)
r = await as(MEM, `select send_event_reminders() as n`)
const rem = await one(`select (select count(*)::int from notifications where user_id='${W1}' and kind='event_reminder' and link like '%${SOON}%') w1, (select count(*)::int from notifications where user_id='${MEM}' and kind='event_reminder') mem`)
check('late registrant reminded; earlier attendee not reminded twice', r[0]?.n === 1 && rem.w1 === 1 && rem.mem === 1, { r, rem })

// ------------------------------------------------------------ suspension
r = await as(OWN, `select verify_association('${A}','suspend','Self suspension attempt')`); check('owner cannot suspend own organisation', isErr(r), r)
r = await as(ADMIN, `select verify_association('${A}','suspend','')`); check('suspension requires a note', isErr(r), r)
r = await as(ADMIN, `select verify_association('${A}','suspend','Complaints under investigation')`); check('admin suspends organisation', Array.isArray(r), r)
r = await as(null, `select id from events where id='${LEGACY}'`); check('suspended organisation event hidden from guests', r.length === 0, r)
r = await as(OUT, `select id from events where id='${LEGACY}'`); check('hidden from non-registered members', r.length === 0, r)
r = await as(MEM, `select id, status from events where id='${LEGACY}'`); check('registered attendee keeps access', r.length === 1, r)
r = await one(`select count(*)::int n from notifications where kind='event_unavailable' and link like '%${LEGACY}%'`); check('registrants notified event unavailable', r.n === 4, r)
r = await as(OUT, `select register_for_event('${LEGACY}')`); check('no new registrations while suspended', isErr(r), r)
const SD = await draft(PRES, 'Suspended draft'); check('suspended organisation cannot create events', typeof SD === 'string' && SD.startsWith('ERR'), SD)
r = await as(OWN, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A}/new-logo.jpg')`); check('suspended organisation cannot upload profile media', isErr(r), r)
r = await as(PRES, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A}/gallery/s.jpg')`); check('suspended organisation cannot upload gallery media', isErr(r), r)
r = await as(PRES, `insert into association_gallery (association_id, path, uploaded_by) values ('${A}','associations/${A}/gallery/s.jpg','${PRES}')`); check('suspended organisation cannot add gallery items', isErr(r), r)
r = await as(OWN, `update associations set description='during suspension' where id='${A}' returning 1`); check('suspended organisation profile frozen', isErr(r) || r.length === 0, r)
r = await as(null, `select name from associations where id='${A}'`); check('suspended organisation hidden from directory', r.length === 0, r)
r = await as(PRES, `select check_in_ticket('${LEGACY}','AAAAAAAAAAAAAAAA')`); check('suspended organisation cannot check in tickets', isErr(r) && /not active/.test(r), r)
r = await as(PRES, `select set_attendee_check_in('${LEGACY}','${MEM}',true)`); check('suspended organisation cannot manually check in attendees', isErr(r) && /not active/.test(r), r)
r = await as(ADMIN, `select verify_association('${A}','reinstate')`); check('admin reinstates organisation', Array.isArray(r), r)
r = await as(null, `select id from events where id='${LEGACY}'`); check('events visible again after reinstatement', r.length === 1, r)

// ------------------------------------------------------------ ownership transfer
r = await as(PRES, `select offer_ownership_transfer('${A}','${MEM}')`); check('non-owner cannot offer ownership', isErr(r), r)
r = await as(OWN, `select offer_ownership_transfer('${A}','${OUT}')`); check('ownership can only go to an active member', isErr(r), r)
r = await as(OWN, `select offer_ownership_transfer('${A}','${PRES}')`); check('owner offers ownership to president', Array.isArray(r), r)
r = await as(MEM, `select accept_ownership_transfer('${A}')`); check('only the invited member can accept', isErr(r), r)
r = await one(`select owner_id from associations where id='${A}'`); check('ownership unchanged until accepted', r.owner_id === OWN, r)
r = await as(ADMIN, `select admin_restrict_member('${PRES}','suspend','QA transfer restriction',null,'SUSPEND')`); check('recipient platform suspension succeeds', !isErr(r), r)
r = await as(PRES, `select accept_ownership_transfer('${A}')`); check('suspended recipient cannot accept ownership transfer', isErr(r), r)
r = await as(ADMIN, `select admin_restrict_member('${PRES}','reinstate','QA transfer restoration',null,'REINSTATE')`); check('recipient platform reinstatement succeeds', !isErr(r), r)
r = await as(PRES, `select accept_ownership_transfer('${A}')`); check('president accepts ownership', Array.isArray(r), r)
r = await one(`select owner_id, founder_id, (select role from association_members where association_id='${A}' and user_id='${OWN}') old, (select role from association_members where association_id='${A}' and user_id='${PRES}') neu, (select count(*)::int from association_members where association_id='${A}' and role='owner') owners from associations where id='${A}'`)
check('atomic transfer: one owner, previous owner becomes president, founder preserved', r.owner_id === PRES && r.old === 'president' && r.neu === 'owner' && r.owners === 1 && r.founder_id === OWN, r)
r = await one(`select count(*)::int n from audit_logs where action='association.ownership_transferred'`); check('ownership transfer audited', r.n === 1, r)
r = await as(OWN, `select set_association_member_role('${A}','${MEM}','committee')`); check('previous owner lost governance rights', isErr(r), r)

// ------------------------------------------------------------ account deletion
r = await as(PRES, `select delete_my_account()`); check('owner of an active organisation cannot delete account', isErr(r) && /Transfer ownership/.test(r), r)
const solo = (await as(W1, `insert into associations (name) values ('Solo Society') returning id`))[0].id
await as(W3, `select register_for_event('${SOON}')`)
const pre = await one(`select confirmed_count c from events where id='${LEGACY}'`)
r = await as(W2, `select delete_my_account()`); check('confirmed attendee deletes account', Array.isArray(r), r)
r = await one(`select confirmed_count, waitlist_count, (select status from event_rsvps where event_id='${LEGACY}' and user_id='${W3}') w3 from events where id='${LEGACY}'`)
check('deleted attendee frees place and next waitlisted is promoted', r.confirmed_count === pre.c && r.waitlist_count === 0 && r.w3 === 'confirmed', { pre, r })
r = await as(W1, `select delete_my_account()`); check('sole owner of an empty organisation can delete account', Array.isArray(r), r)
r = await one(`select count(*)::int n from associations where id='${solo}'`); check('empty organisation removed with its owner', r.n === 0, r)
r = await one(`select confirmed_count, (select count(*)::int from event_rsvps where event_id='${SOON}' and status='confirmed') actual from events where id='${SOON}'`)
check('counts stay consistent after account deletions', r.confirmed_count === r.actual, r)

finish()
