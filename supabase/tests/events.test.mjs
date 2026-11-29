// Kita Events & Community Associations security suite (updated for the Phase 3.2 governance
// model: owner-only governance, officer-published events, separate platform safety actions).
// Covers verification, organisation-scoped roles, cross-organisation isolation,
// capacity/waiting lists, tickets, check-in and guest access.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr } = await setup('events')

const U = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`
const ADMIN = U(1), MOD = U(2), O1 = U(3), ORG = U(4), O2 = U(5), M = U(6), M2 = U(7), M3 = U(8), SEC = U(9)
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
  ('${ADMIN}','a@x','{"full_name":"Ayesha Admin"}'),('${MOD}','mo@x','{"full_name":"Musa Moderator"}'),
  ('${O1}','o1@x','{"full_name":"Omar Owner"}'),('${ORG}','org@x','{"full_name":"Oriel Organiser"}'),
  ('${O2}','o2@x','{"full_name":"Other Owner"}'),('${M}','m@x','{"full_name":"Mariam Member"}'),
  ('${M2}','m2@x','{"full_name":"Malik Member"}'),('${M3}','m3@x','{"full_name":"Mina Member"}'),('${SEC}','s@x','{"full_name":"Sara Secretary"}');
  insert into user_roles (user_id, role) values ('${ADMIN}','admin'),('${MOD}','moderator');`)
const one = async (sql) => (await db.query(sql)).rows[0]
let r

// ------------------------------------------------------------ associations
r = await as(null, `insert into associations (name) values ('Guest Club')`); check('guest cannot register an association', isErr(r), r)
r = await as(O1, `insert into associations (name, district, status, verified) values ('Colombo Malay Club','Colombo','approved',true) returning id, status, verified, owner_id`)
check('registration is pending/unverified regardless of input', Array.isArray(r) && r[0].status === 'pending' && r[0].verified === false && r[0].owner_id === O1, r)
const A1 = r[0].id
r = await one(`select role, status from association_members where association_id='${A1}' and user_id='${O1}'`)
check('registrant becomes active owner', r.role === 'owner' && r.status === 'active', r)
r = await one(`select count(*)::int n from notifications where user_id='${ADMIN}' and kind='association_verification_request'`)
check('admins notified of registration', r.n === 1, r)
r = await as(null, `select id from associations where id='${A1}'`); check('guest cannot see pending association', r.length === 0, r)
r = await as(M, `select id from associations where id='${A1}'`); check('other member cannot see pending association', r.length === 0, r)
r = await as(O1, `update associations set status='approved', verified=true, description='Founded 1922' where id='${A1}' returning status, verified, description`)
check('owner edits profile but cannot self-verify', Array.isArray(r) && r[0].status === 'pending' && !r[0].verified && r[0].description === 'Founded 1922', r)
r = await as(O1, `select verify_association('${A1}','approve')`); check('owner cannot call verification', isErr(r), r)
r = await as(MOD, `select verify_association('${A1}','approve')`); check('moderator (non-admin) cannot verify', isErr(r), r)
r = await as(ADMIN, `insert into associations (name) values ('Admins Own Society') returning id`); const A3 = r[0].id
r = await as(ADMIN, `select verify_association('${A3}','approve')`); check('admin cannot verify own association', isErr(r) && /belong/.test(r), r)
r = await as(ADMIN, `select verify_association('${A1}','reject','')`); check('rejection requires a note', isErr(r), r)
r = await as(ADMIN, `select verify_association('${A1}','approve','Documents checked')`); check('admin verifies association', Array.isArray(r), r)
r = await one(`select status, verified from associations where id='${A1}'`); check('association approved + verified', r.status === 'approved' && r.verified, r)
r = await one(`select count(*)::int n from notifications where user_id='${O1}' and kind='association_verified'`); check('owner notified of verification', r.n === 1, r)
r = await as(null, `select name from associations where id='${A1}'`); check('guest sees verified association', r.length === 1, r)

r = await as(O2, `insert into associations (name) values ('Kandy Malay Association') returning id`); const A2 = r[0].id
await as(ADMIN, `select verify_association('${A2}','approve')`)

// ------------------------------------------------------------ membership & roles
r = await as(null, `select request_join_association('${A1}')`); check('guest cannot request to join', isErr(r), r)
r = await as(M, `select request_join_association('${A3}')`); check('cannot join an unverified association', isErr(r), r)
for (const u of [M, ORG, SEC]) await as(u, `select request_join_association('${A1}')`)
r = await as(M, `select request_join_association('${A1}') as s`); check('duplicate join request is idempotent', r[0]?.s === 'pending', r)
r = await one(`select count(*)::int n from notifications where user_id='${O1}' and kind='association_join_request'`); check('owner notified of join requests', r.n === 3, r)
r = await as(M, `select review_association_member('${A1}','${M}',true)`); check('member cannot approve own membership', isErr(r), r)
r = await as(O2, `select review_association_member('${A1}','${M}',true)`); check('other association owner cannot approve (cross-association)', isErr(r), r)
for (const u of [M, ORG, SEC]) await as(O1, `select review_association_member('${A1}','${u}',true)`)
r = await one(`select member_count from associations where id='${A1}'`); check('member count maintained', r.member_count === 4, r)
r = await one(`select count(*)::int n from notifications where user_id='${M}' and kind='association_membership_approved'`); check('member notified of approval', r.n === 1, r)
r = await as(O1, `select set_association_member_role('${A1}','${ORG}','organizer')`); check('owner assigns organizer', Array.isArray(r), r)
r = await as(O1, `select set_association_member_role('${A1}','${SEC}','secretary')`); check('owner assigns secretary', Array.isArray(r), r)
r = await as(ORG, `select set_association_member_role('${A1}','${M}','committee')`); check('organizer cannot assign roles', isErr(r), r)
r = await as(SEC, `select set_association_member_role('${A1}','${M}','president')`); check('secretary cannot assign president', isErr(r), r)
r = await as(SEC, `select set_association_member_role('${A1}','${SEC}','owner')`); check('cannot change own role', isErr(r), r)
r = await as(SEC, `select set_association_member_role('${A1}','${M}','committee')`); check('secretary cannot assign committee (owner-only governance)', isErr(r), r)
r = await as(O1, `select set_association_member_role('${A1}','${M}','committee')`); check('owner assigns committee', Array.isArray(r), r)
r = await as(M, `update association_members set role='owner' where user_id='${M}' returning role`); check('no direct role edits', isErr(r) || r.length === 0, r)
r = await as(O2, `select set_association_member_role('${A1}','${M}','member')`); check('cross-association role change blocked', isErr(r), r)
r = await as(O2, `select * from association_member_list('${A1}')`); check('cross-association member list blocked', isErr(r), r)
r = await as(M, `select * from association_member_list('${A1}')`); check('ordinary member cannot list members', isErr(r), r)
r = await as(null, `select * from association_members`); check('guest cannot read memberships', isErr(r), r)
r = await as(M2, `select * from association_members where association_id='${A1}'`); check('non-member cannot read memberships', r.length === 0, r)
r = await as(O1, `select full_name, role from association_member_list('${A1}')`); check('owner lists members', r.length === 4, r)
r = await as(O2, `update associations set description='hacked' where id='${A1}' returning id`); check('cross-association profile edit blocked', r.length === 0 || isErr(r), r)
await as(ORG, `select set_committee_listing('${A1}', true, 'Founder')`)
await as(M, `select set_committee_listing('${A1}', true, null)`)
r = await as(null, `select full_name, role from association_committee('${A1}')`)
check('committee lists only consenting officers with official roles', r.length === 2 && r.some((x) => x.full_name === 'Oriel Organiser' && x.role === 'organizer') && r.some((x) => x.full_name === 'Mariam Member' && x.role === 'committee') && !r.some((x) => x.full_name === 'Omar Owner'), r)
r = await as(null, `select * from association_committee('${A3}')`); check('committee of unverified association hidden from guests', r.length === 0, r)
r = await as(O1, `select remove_association_member('${A1}','${O1}')`); check('last owner cannot leave', isErr(r), r)

// ------------------------------------------------------------ followers & announcements
r = await as(M2, `insert into association_followers (association_id, user_id) values ('${A1}','${M2}') returning user_id`); check('member follows association', Array.isArray(r) && r.length === 1, r)
r = await as(M2, `insert into association_followers (association_id, user_id) values ('${A1}','${M3}')`); check('cannot follow on behalf of others', isErr(r), r)
r = await as(M2, `insert into association_followers (association_id, user_id) values ('${A3}','${M2}')`); check('cannot follow unverified association', isErr(r), r)
r = await one(`select follower_count from associations where id='${A1}'`); check('follower count maintained', r.follower_count === 1, r)
r = await as(ORG, `insert into association_announcements (association_id, author_id, title, body) values ('${A1}','${ORG}','Hi','x')`); check('organizer cannot post announcements', isErr(r), r)
r = await as(SEC, `insert into association_announcements (association_id, author_id, title, body) values ('${A1}','${SEC}','Hi','x')`); check('secretary cannot post announcements (owner-only)', isErr(r), r)
r = await as(O1, `insert into association_announcements (association_id, author_id, title, body, members_only) values ('${A1}','${O1}','AGM notice','AGM on Sunday', true),('${A1}','${O1}','Open day','All welcome', false) returning id`)
check('owner posts announcements', Array.isArray(r) && r.length === 2, r)
r = await as(null, `select title from association_announcements where association_id='${A1}'`); check('guests see only public announcements', r.length === 1 && r[0].title === 'Open day', r)
r = await as(M, `select title from association_announcements where association_id='${A1}'`); check('members see members-only announcements', r.length === 2, r)

// ------------------------------------------------------------ events
const ev = (assoc, title, extra = '', vals = '') =>
  `insert into events (association_id, title, category, starts_at, end_at, district, venue${extra}) values ('${assoc}','${title}','cultural', now() + interval '7 days', now() + interval '7 days 3 hours', 'Colombo', 'BMICH'${vals}) returning id, status, featured`
r = await as(M, ev(A1, 'Member Event')); check('non-organizer member cannot create event', isErr(r), r)
r = await as(O2, ev(A1, 'Cross Event')); check('other association owner cannot create event (cross-association)', isErr(r), r)
r = await as(ADMIN, ev(A3, 'Unverified Event')); check('cannot create event for unverified association', isErr(r), r)
r = await as(SEC, ev(A1, 'Secretary Event')); check('secretary cannot create events', isErr(r), r)
r = await as(ORG, ev(A1, 'Cultural Evening', ', capacity, status, featured', `, 2, 'approved', true`))
check('organizer creates draft; status forced pending (draft), not featured', Array.isArray(r) && r[0].status === 'pending' && !r[0].featured, r)
const E1 = r[0].id
r = await one(`select count(*)::int n from notifications where user_id='${MOD}' and kind='event_moderation'`); check('platform moderators are not asked to approve routine events', r.n === 0, r)
r = await as(null, `select id from events where id='${E1}'`); check('guest cannot see draft', r.length === 0, r)
r = await as(M, `select id from events where id='${E1}'`); check('member cannot see draft', r.length === 0, r)
r = await as(MOD, `select id from events where id='${E1}'`); check('platform moderator cannot see organisation drafts', r.length === 0, r)
r = await as(MOD, `select publish_event('${E1}')`); check('platform moderator cannot publish without an organisation role', isErr(r), r)
r = await as(ADMIN, `select publish_event('${E1}')`); check('platform admin cannot publish without an organisation role', isErr(r), r)
r = await as(M, `select publish_event('${E1}')`); check('ordinary member cannot publish', isErr(r), r)
r = await as(ORG, `update events set status='approved' where id='${E1}' returning status`); check('direct update cannot publish', Array.isArray(r) && r[0].status === 'pending', r)
r = await as(ORG, `select publish_event('${E1}')`); check('organizer publishes their own event', Array.isArray(r), r)
r = await one(`select status, published_by = '${ORG}' p, published_at is not null t from events where id='${E1}'`); check('publisher and date recorded', r.status === 'approved' && r.p && r.t, r)
r = await one(`select count(*)::int n from notifications where user_id='${M2}' and kind='association_new_event'`); check('followers notified of new event', r.n === 1, r)
r = await one(`select count(*)::int n from notifications where user_id='${M}' and kind='association_new_event'`); check('organisation members notified of new event', r.n === 1, r)
r = await as(ORG, `select publish_event('${E1}')`); check('cannot publish twice', isErr(r), r)
r = await as(null, `select id, confirmed_count from events where id='${E1}'`); check('guest sees published public event', r.length === 1, r)
r = await as(ORG, ev(A1, 'Members AGM', ', visibility', `, 'members'`)); const E2 = r[0].id
await as(O1, `select publish_event('${E2}')`)
r = await as(null, `select id from events where id='${E2}'`); check('guest cannot see members-only event', r.length === 0, r)
r = await as(M3, `select id from events where id='${E2}'`); check('signed-in member sees members-only event', r.length === 1, r)
r = await as(null, `select register_for_event('${E2}')`); check('guest cannot register', isErr(r), r)
r = await as(ORG, `select set_event_featured('${E1}', true)`); check('organizer cannot feature events', isErr(r), r)
r = await as(MOD, `select set_event_featured('${E1}', true)`); check('moderator features event', Array.isArray(r), r)

// ------------------------------------------------------------ registration, capacity, waiting list
r = await as(M, `select register_for_event('${E1}') as s`); check('member registers (confirmed)', r[0]?.s === 'confirmed', r)
r = await as(M, `select register_for_event('${E1}') as s`); check('duplicate registration prevented', r[0]?.s === 'already_confirmed', r)
r = await one(`select count(*)::int n, max(ticket_code) code from event_rsvps where event_id='${E1}' and user_id='${M}'`)
check('one row with an unpredictable 16-char ticket', r.n === 1 && /^[A-HJ-NP-Z2-9]{16}$/.test(r.code), r)
const TICKET_M = r.code
r = await as(M2, `select register_for_event('${E1}') as s`); check('second registration fills capacity', r[0]?.s === 'confirmed', r)
r = await as(M3, `select register_for_event('${E1}') as s`); check('over capacity goes to waiting list', r[0]?.s === 'waitlisted', r)
r = await one(`select confirmed_count, waitlist_count, (select count(*)::int from event_rsvps where event_id='${E1}' and status='confirmed') actual from events where id='${E1}'`)
check('no overbooking: confirmed never exceeds capacity', r.confirmed_count === 2 && r.actual === 2 && r.waitlist_count === 1, r)
r = await one(`select ticket_code from event_rsvps where event_id='${E1}' and user_id='${M3}'`); check('waitlisted registration has no ticket', r.ticket_code === null, r)
r = await as(ORG, `update events set capacity=1 where id='${E1}'`); check('capacity cannot drop below confirmed', isErr(r), r)
r = await as(M, `insert into event_rsvps (event_id, user_id, status) values ('${E2}','${M}','confirmed')`); check('no direct registration inserts', isErr(r), r)
r = await as(M, `update event_rsvps set checked_in_at=now() where user_id='${M}' returning 1`); check('member cannot self check-in via table', isErr(r) || r.length === 0, r)
r = await as(M2, `select user_id from event_rsvps where event_id='${E1}'`); check('members see only their own registration', r.length === 1, r)
r = await as(null, `select * from event_rsvps`); check('guest cannot read registrations', isErr(r), r)
r = await as(M, `select * from event_attendees('${E1}')`); check('attendee cannot list attendees', isErr(r), r)
r = await as(O2, `select * from event_attendees('${E1}')`); check('cross-association attendee list blocked', isErr(r), r)
r = await as(ADMIN, `select * from event_attendees('${E1}')`); check('platform admin cannot list attendees without an organisation role', isErr(r), r)
r = await as(ORG, `select full_name, status from event_attendees('${E1}')`); check('organizer lists attendees', r.length === 3, r)

// ------------------------------------------------------------ check-in
r = await as(M, `select check_in_ticket('${E1}','${TICKET_M}')`); check('attendee cannot check in own ticket', isErr(r), r)
r = await as(O2, `select check_in_ticket('${E1}','${TICKET_M}')`); check('other association organiser cannot check in (cross-association)', isErr(r), r)
r = await as(MOD, `select check_in_ticket('${E1}','${TICKET_M}')`); check('platform moderator who is not an organiser cannot check in', isErr(r), r)
r = await as(ORG, `select check_in_ticket('${E2}','${TICKET_M}')`); check('ticket rejected at a different event', isErr(r) && /not valid/.test(r), r)
r = await as(ORG, `select check_in_ticket('${E1}','ZZZZZZZZZZZZZZZZ')`); check('unknown ticket rejected', isErr(r), r)
r = await as(ORG, `select check_in_ticket('${E1}','${TICKET_M.slice(0, 4)}-${TICKET_M.slice(4, 8)} ${TICKET_M.slice(8).toLowerCase()}') as res`)
check('organizer checks in ticket (manual format tolerated)', r[0]?.res?.result === 'checked_in' && r[0].res.name === 'Mariam Member', r)
const firstAt = (await one(`select checked_in_at from event_rsvps where event_id='${E1}' and user_id='${M}'`)).checked_in_at
r = await as(ORG, `select check_in_ticket('${E1}','${TICKET_M}') as res`)
const secondAt = (await one(`select checked_in_at from event_rsvps where event_id='${E1}' and user_id='${M}'`)).checked_in_at
check('ticket cannot be reused after check-in', r[0]?.res?.result === 'already_checked_in' && String(firstAt) === String(secondAt), r)
r = await as(ORG, `select register_for_event('${E2}') as s`)
const TICKET_ORG = (await one(`select ticket_code from event_rsvps where event_id='${E2}' and user_id='${ORG}'`)).ticket_code
r = await as(ORG, `select check_in_ticket('${E2}','${TICKET_ORG}')`); check('organizer cannot check themselves in', isErr(r) && /yourself/.test(r), r)
r = await as(ORG, `select set_attendee_check_in('${E2}','${ORG}', true)`); check('organizer cannot manually check themselves in', isErr(r), r)
r = await as(ORG, `select set_attendee_check_in('${E1}','${M3}', true)`); check('waitlisted attendee cannot be checked in', isErr(r), r)
r = await as(ORG, `select set_attendee_check_in('${E1}','${M2}', true)`); check('manual check-in fallback', Array.isArray(r), r)
r = await as(M, `select cancel_event_registration('${E1}')`); check('checked-in attendee cannot cancel', isErr(r), r)
await as(ORG, `select set_attendee_check_in('${E1}','${M2}', false)`)

// ------------------------------------------------------------ cancellation + waiting-list promotion
r = await as(M2, `select cancel_event_registration('${E1}')`); check('attendee cancels registration', Array.isArray(r), r)
r = await one(`select status, ticket_code from event_rsvps where event_id='${E1}' and user_id='${M3}'`)
check('earliest waitlisted promoted with a new ticket', r.status === 'confirmed' && /^[A-HJ-NP-Z2-9]{16}$/.test(r.ticket_code), r)
r = await one(`select ticket_code from event_rsvps where event_id='${E1}' and user_id='${M2}'`); check('cancelled ticket invalidated', r.ticket_code === null, r)
r = await one(`select confirmed_count, waitlist_count from events where id='${E1}'`); check('counts consistent after promotion', r.confirmed_count === 2 && r.waitlist_count === 0, r)
r = await one(`select (select count(*)::int from notifications where user_id='${M3}' and kind='event_waitlist_promoted') p, (select count(*)::int from notifications where user_id='${M2}' and kind='event_registration_cancelled') c`)
check('promotion and cancellation notifications', r.p === 1 && r.c === 1, r)
r = await as(M2, `select register_for_event('${E1}') as s`); check('re-registration joins the back of the waiting list', r[0]?.s === 'waitlisted', r)

// ------------------------------------------------------------ deadlines, updates, cancellation
await db.exec(`insert into events (association_id, title, category, starts_at, registration_deadline, status, published_at) values ('${A1}','Closed Reg','sports', now() + interval '3 days', now() - interval '1 hour', 'approved', now())`)
const E3 = (await one(`select id from events where title='Closed Reg'`)).id
r = await as(M, `select register_for_event('${E3}')`); check('registration deadline enforced', isErr(r) && /closed/.test(r), r)
r = await as(ORG, `update events set venue='Galle Face Hotel', status='cancelled', association_id='${A2}', featured=false where id='${E1}' returning venue, status, association_id, featured`)
check('organizer edits venue; protected fields unchanged', Array.isArray(r) && r[0].venue === 'Galle Face Hotel' && r[0].status === 'approved' && r[0].association_id === A1 && r[0].featured === true, r)
r = await one(`select count(*)::int n from notifications where kind='event_updated' and link like '%${E1}'`); check('registrants notified of event update', r.n === 3, r)
r = await as(O2, `select cancel_event('${E1}','Not mine')`); check('other association cannot cancel event', isErr(r), r)
r = await as(MOD, `select cancel_event('${E1}','Moderator routine cancel')`); check('platform moderator cannot use routine cancellation', isErr(r), r)
r = await as(ORG, `select cancel_event('${E1}','Venue unavailable due to weather')`); check('organizer cancels event', Array.isArray(r), r)
r = await one(`select count(*)::int n from notifications where kind='event_cancelled'`); check('registrants notified of cancellation', r.n === 3, r)
r = await as(M, `select register_for_event('${E1}')`); check('cannot register for cancelled event', isErr(r), r)
r = await as(ORG, `select check_in_ticket('${E1}','${TICKET_M}')`); check('cannot check in to cancelled event', isErr(r), r)
r = await as(ORG, `update events set title='Revived' where id='${E1}' returning id`); check('cancelled event cannot be edited', isErr(r) || r.length === 0, r)
r = await as(null, `select status from events where id='${E1}'`); check('cancelled published event still visible with status', r[0]?.status === 'cancelled', r)

// ------------------------------------------------------------ bookmarks, galleries, storage
r = await as(M, `insert into event_bookmarks (event_id, user_id) values ('${E2}','${M}') returning 1`); check('member saves event', Array.isArray(r) && r.length === 1, r)
r = await as(ORG, ev(A1, 'Draft Picnic')); const E4 = r[0].id
r = await as(M, `insert into event_bookmarks (event_id, user_id) values ('${E4}','${M}')`); check('cannot save unpublished event', isErr(r), r)
r = await as(M2, `select * from event_bookmarks where user_id='${M}'`); check('saved events are private', r.length === 0, r)
r = await as(ORG, `insert into event_gallery (event_id, path, uploaded_by) values ('${E2}','events/${E2}/a.jpg','${ORG}') returning id`); check('organizer adds event photo', Array.isArray(r) && r.length === 1, r)
r = await as(ORG, `insert into event_gallery (event_id, path, uploaded_by) values ('${E2}','events/${E3}/a.jpg','${ORG}')`); check('gallery path must belong to the event', isErr(r), r)
r = await as(M, `insert into event_gallery (event_id, path, uploaded_by) values ('${E2}','events/${E2}/b.jpg','${M}')`); check('member cannot add event photos', isErr(r), r)
r = await as(ORG, `insert into storage.objects (bucket_id, name) values ('community-media','events/${E2}/cover.jpg'),('community-media','events/${E4}/cover.jpg'),('community-media','associations/${A1}/logo.png') returning 1`)
check('organizer cannot upload organisation profile media (owner only)', isErr(r), r)
r = await as(ORG, `insert into storage.objects (bucket_id, name) values ('community-media','events/${E2}/cover.jpg'),('community-media','events/${E4}/cover.jpg') returning 1`)
check('organizer uploads event media', Array.isArray(r) && r.length === 2, r)
r = await as(SEC, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A1}/logo.png')`); check('secretary cannot upload organisation media', isErr(r), r)
r = await as(O1, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A1}/logo.png') returning 1`); check('owner uploads organisation profile media', Array.isArray(r) && r.length === 1, r)
r = await as(O2, `insert into storage.objects (bucket_id, name) values ('community-media','events/${E2}/x.jpg')`); check('cross-association media upload blocked', isErr(r), r)
r = await as(O2, `insert into storage.objects (bucket_id, name) values ('community-media','associations/${A1}/x.jpg')`); check('cross-association logo upload blocked', isErr(r), r)
r = await as(null, `select name from storage.objects where bucket_id='community-media' order by name`)
check('guest reads media of public items only (not members-only/unpublished events)', r.length === 1 && r[0].name === `associations/${A1}/logo.png`, r)
r = await as(M, `select name from storage.objects where bucket_id='community-media' and name like 'events/%'`); check('member reads members-only event media, not drafts', r.length === 1 && r[0].name.includes(E2), r)

// ------------------------------------------------------------ reminders & audit
await db.exec(`insert into events (association_id, title, category, starts_at, status, published_at) values ('${A1}','Soon','social', now() + interval '2 hours', 'approved', now())`)
const E5 = (await one(`select id from events where title='Soon'`)).id
await as(M, `select register_for_event('${E5}')`)
r = await as(M, `select send_event_reminders() as n`); const n1 = r[0]?.n
r = await as(M, `select send_event_reminders() as n`); const n2 = r[0]?.n
r = await one(`select count(*)::int n from notifications where user_id='${M}' and kind='event_reminder'`)
check('reminders sent once, 24h before start', n1 === 1 && n2 === 0 && r.n === 1, { n1, n2, r })
await as(M3, `select register_for_event('${E5}')`)
r = await as(M, `select send_event_reminders() as n`)
const late = await one(`select (select count(*)::int from notifications where user_id='${M3}' and kind='event_reminder') m3, (select count(*)::int from notifications where user_id='${M}' and kind='event_reminder') m`)
check('late registrant reminded without duplicating earlier attendees', r[0]?.n === 1 && late.m3 === 1 && late.m === 1, { r, late })
r = await as(null, `select send_event_reminders()`); check('guest cannot trigger reminders', isErr(r), r)
r = await one(`select array_agg(distinct action order by action) a from audit_logs where action like 'association.%' or action like 'event.%'`)
check('privileged actions audited', ['association.approve', 'association.role_changed', 'event.published', 'event.cancelled', 'event.featured', 'event.manual_check_in', 'event.check_in_undone'].every((x) => r.a.includes(x)), r)

finish()
