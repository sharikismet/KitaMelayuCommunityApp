// Kita Janazah security suite: submission, review workflow, corrections,
// cancellations, private contacts, photos, condolences, alerts and notifications.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr } = await setup('janazah')

const M = '11111111-1111-1111-1111-111111111111' // member (submitter)
const R = '22222222-2222-2222-2222-222222222222' // verified representative
const O = '33333333-3333-3333-3333-333333333333' // other member (subscriber)
const D = '44444444-4444-4444-4444-444444444444' // moderator
await db.exec(`insert into auth.users (id,email,raw_user_meta_data) values
  ('${M}','m@x.com','{"full_name":"Mariam Submitter"}'),('${R}','r@x.com','{"full_name":"Rep"}'),
  ('${O}','o@x.com','{"full_name":"Omar Other"}'),('${D}','d@x.com','{"full_name":"Dina Moderator"}');
  insert into user_roles (user_id, role) values ('${R}','verified_rep'),('${D}','moderator');`)

const base = `deceased_name, district, date_of_death, family_consent, prayer_status, mosque`
const insertAs = (uid, extra = '', vals = '') =>
  as(uid, `insert into janazah_announcements (${base}${extra}) values ('Haji Test Saldin','Colombo','2025-11-27',true,'tba','Masjid Al-Abrar'${vals}) returning id, status, submitted_by`)

let r
// ---- submission
r = await as(null, `insert into janazah_announcements (${base}) values ('Guest Try','Colombo','2025-11-27',true,'tba','x')`)
check('guest cannot submit', isErr(r), r)
r = await as(M, `insert into janazah_announcements (${base}) values ('No Consent','Colombo','2025-11-27',false,'tba','x')`)
check('submission requires family consent', isErr(r), r)
r = await as(M, `insert into janazah_announcements (${base}) values ('Future','Colombo','2999-01-01',true,'tba','x')`)
check('date of death cannot be in the future', isErr(r), r)
r = await as(M, `insert into janazah_announcements (${base}, status, photo_approved, submitted_by) values ('Sneaky','Colombo','2025-11-27',true,'tba','x','approved',true,'${O}') returning status, photo_approved, submitted_by`)
check('member cannot self-publish, self-approve photo or impersonate', Array.isArray(r) && r[0].status === 'pending' && !r[0].photo_approved && r[0].submitted_by === M, r)
r = await insertAs(M, ', photo_path, photo_consent', `, '${M}/p.jpg', true`)
check('member submits announcement with photo', Array.isArray(r) && r[0].status === 'pending', r)
const J = r[0].id
r = await as(M, `insert into janazah_contacts (announcement_id, contact_name, contact_phone, visibility) values ('${J}','Brother','+94 77 123 4567','members') returning announcement_id`)
check('submitter adds private contact', Array.isArray(r) && r.length === 1, r)
r = await as(M, `insert into janazah_contacts (announcement_id, contact_phone) values ('${J}','not-a-phone')`)
check('invalid phone rejected', isErr(r), r)
r = await db.query(`select count(*)::int n from notifications where kind='janazah_moderation' and announcement_id='${J}' and user_id in ('${R}','${D}')`)
check('moderators notified of new submission', r.rows[0].n === 2, r.rows)

// ---- visibility before approval
r = await as(null, `select id from janazah_announcements where id='${J}'`); check('guest cannot see pending', r.length === 0, r)
r = await as(O, `select id from janazah_announcements where id='${J}'`); check('other member cannot see pending', r.length === 0, r)
r = await as(R, `select id from janazah_announcements where id='${J}'`); check('representative sees pending', r.length === 1, r)
r = await as(null, `select * from janazah_contacts`); check('guest cannot read contacts', isErr(r), r)

// ---- direct-update protections
r = await as(R, `update janazah_announcements set status='approved' where id='${J}' returning id`)
check('representative cannot approve by direct update', Array.isArray(r) && r.length === 0, r)
r = await as(M, `update janazah_announcements set deceased_name='Haji Test Saldin Jr', status='approved' where id='${J}' returning deceased_name, status`)
check('submitter edits pending, status stays pending', Array.isArray(r) && r[0].status === 'pending' && r[0].deceased_name.endsWith('Jr'), r)

// ---- review workflow
r = await as(M, `select review_janazah('${J}','approve')`); check('member cannot call review', isErr(r), r)
await db.exec(`insert into user_roles (user_id, role) values ('${M}','verified_rep')`)
r = await as(M, `select review_janazah('${J}','approve')`); check('representative cannot review own submission', isErr(r) && /own/.test(r), r)
await db.exec(`delete from user_roles where user_id='${M}' and role='verified_rep'`)
r = await as(R, `select review_janazah('${J}','request_changes','')`); check('changes request requires a note', isErr(r), r)
r = await as(R, `select review_janazah('${J}','request_changes','Please confirm the mosque name')`); check('representative requests changes', Array.isArray(r), r)
r = await db.query(`select count(*)::int n from notifications where user_id='${M}' and kind='janazah_changes'`)
check('submitter notified of requested changes', r.rows[0].n === 1, r.rows)
r = await as(M, `update janazah_announcements set mosque='Masjid Al-Abrar, Slave Island' where id='${J}' returning changes_requested`)
check('resubmission clears changes-requested flag', Array.isArray(r) && r[0].changes_requested === false, r)
await db.exec(`insert into janazah_alerts (user_id, district) values ('${O}','Colombo'),('${D}','ALL'),('${R}','Kandy')`)
r = await as(O, `insert into janazah_alerts (user_id, district) values ('${M}','Colombo')`); check('cannot subscribe someone else', isErr(r), r)
r = await as(O, `insert into janazah_alerts (user_id, district) values ('${O}','Atlantis')`); check('unknown district rejected', isErr(r), r)
r = await as(D, `select review_janazah('${J}','approve','Verified with family', true)`); check('moderator approves', Array.isArray(r), r)
r = await db.query(`select status, photo_approved, verified_role, published_at is not null pub from janazah_announcements where id='${J}'`)
check('approval records verifier, photo approval and publish time', r.rows[0].status === 'approved' && r.rows[0].photo_approved && r.rows[0].verified_role === 'moderator' && r.rows[0].pub, r.rows)
r = await db.query(`select user_id from notifications where kind='janazah_published' order by user_id`)
check('district + ALL subscribers notified (not Kandy, not reviewer exclusion of submitter)', r.rows.length === 2 && r.rows.some((x) => x.user_id === O) && r.rows.some((x) => x.user_id === D), r.rows)
r = await db.query(`select count(*)::int n from notifications where user_id='${M}' and kind='janazah_approved'`)
check('submitter notified of approval', r.rows[0].n === 1, r.rows)
r = await as(D, `select review_janazah('${J}','approve')`); check('cannot review twice', isErr(r), r)

// ---- public visibility after approval
r = await as(null, `select deceased_name, photo_path from janazah_announcements where id='${J}'`); check('guest sees approved', r.length === 1, r)
r = await as(null, `select * from janazah_contacts`); check('guest still cannot read contacts', isErr(r), r)
r = await as(O, `select contact_phone from janazah_contacts where announcement_id='${J}'`); check('member sees shared contact on published notice', r.length === 1, r)
await db.exec(`update janazah_contacts set visibility='staff' where announcement_id='${J}'`)
r = await as(O, `select contact_phone from janazah_contacts where announcement_id='${J}'`); check('staff-only contact hidden from members', r.length === 0, r)
r = await as(R, `select contact_phone from janazah_contacts where announcement_id='${J}'`); check('representative sees staff-only contact', r.length === 1, r)
r = await as(null, `select id from janazah_revisions`); check('guest cannot read audit trail', isErr(r), r)
r = await as(O, `select id from janazah_revisions where announcement_id='${J}'`); check('other member cannot read audit trail', r.length === 0, r)
r = await as(M, `select action from janazah_revisions where announcement_id='${J}' order by id`)
check('submitter sees full audit trail', r.length >= 4 && r[0].action === 'submitted' && r.some((x) => x.action === 'approved'), r)

// ---- photos
await db.exec(`insert into storage.objects (bucket_id, name) values ('janazah-photos','${M}/p.jpg'),('janazah-photos','${M}/unapproved.jpg')`)
r = await as(null, `select name from storage.objects where bucket_id='janazah-photos'`)
check('guest can read only the approved photo', r.length === 1 && r[0].name === `${M}/p.jpg`, r)
r = await as(O, `insert into storage.objects (bucket_id, name) values ('janazah-photos','${M}/x.jpg')`); check('cannot upload into another folder', isErr(r), r)

// ---- edits after approval
r = await as(M, `update janazah_announcements set deceased_name='Changed' where id='${J}' returning id`)
check('approved announcement cannot be edited directly', isErr(r) || r.length === 0, r)
r = await as(O, `select request_janazah_correction('${J}','{"mosque":"Other"}','Wrong mosque name')`); check('unrelated member cannot request correction', isErr(r), r)
r = await as(M, `select request_janazah_correction('${J}','{"status":"approved"}','Trying to sneak')`); check('non-whitelisted field rejected', isErr(r), r)
r = await as(M, `select request_janazah_correction('${J}','{"photo_path":"${O}/x.jpg"}','Use this photo')`); check('cannot attach another users photo', isErr(r), r)
r = await as(M, `select request_janazah_correction('${J}','{"burial_status":"confirmed","burial_note":"After Asr"}','Burial time confirmed') as res`)
check('submitter requests correction (pending)', Array.isArray(r) && r[0].res === 'requested', r)
const C1 = (await db.query(`select id from janazah_corrections where status='pending' limit 1`)).rows[0].id
r = await as(null, `select * from janazah_corrections`); check('guest cannot read corrections', isErr(r), r)
r = await as(D, `select review_janazah_correction('${C1}', true, 'Confirmed with family')`); check('moderator approves correction', Array.isArray(r), r)
r = await db.query(`select burial_status, burial_note from janazah_announcements where id='${J}'`)
check('approved correction applied', r.rows[0].burial_status === 'confirmed' && r.rows[0].burial_note === 'After Asr', r.rows)
r = await as(R, `select request_janazah_correction('${J}','{"prayer_note":"After Zuhr"}','Typo in prayer time') as res`)
check('representative correction applies immediately', Array.isArray(r) && r[0].res === 'applied', r)
r = await db.query(`select count(*)::int n from janazah_revisions where announcement_id='${J}' and action in ('corrected','correction_approved','correction_requested')`)
check('corrections are audited', r.rows[0].n === 3, r.rows)

// ---- condolences and duas
r = await as(null, `insert into janazah_condolences (announcement_id, message) values ('${J}','x')`); check('guest cannot post condolence', isErr(r), r)
r = await as(O, `insert into janazah_condolences (announcement_id, message, author_name, author_id) values ('${J}','May Allah grant him Jannah','Fake','${M}') returning author_name, author_id`)
check('condolence author forced to caller', Array.isArray(r) && r[0].author_name === 'Omar Other' && r[0].author_id === O, r)
r = await as(O, `insert into janazah_condolences (announcement_id, kind) values ('${J}','dua') returning id`); check('member makes dua', Array.isArray(r) && r.length === 1, r)
r = await as(O, `insert into janazah_condolences (announcement_id, kind) values ('${J}','dua')`); check('one dua per member', isErr(r), r)
r = await db.query(`select count(*)::int n from notifications where user_id='${M}' and kind='janazah_condolence'`)
check('family notified of condolence (not of duas)', r.rows[0].n === 1, r.rows)
r = await as(null, `select author_name, message from janazah_condolences where announcement_id='${J}'`); check('guest reads condolences on published notice', r.length === 2, r)
r = await as(M, `update janazah_condolences set hidden=true where author_id='${O}' returning id`); check('member cannot hide condolences', isErr(r) || r.length === 0, r)
r = await as(D, `update janazah_condolences set hidden=true where kind='condolence' returning id`); check('moderator hides condolence', Array.isArray(r) && r.length === 1, r)
r = await as(null, `select id from janazah_condolences where announcement_id='${J}'`); check('hidden condolence not public', r.length === 1, r)

// ---- notifications
r = await as(O, `select id from notifications where user_id='${M}'`); check('cannot read others notifications', r.length === 0, r)
r = await as(M, `insert into notifications (user_id, kind, title) values ('${M}','x','Fake')`); check('members cannot forge notifications', isErr(r), r)
r = await as(M, `select notify_user('${O}','x','spam',null,null,null)`); check('internal notify function not callable', isErr(r), r)
r = await as(M, `select mark_notifications_read()`)
r = await db.query(`select count(*)::int n from notifications where user_id='${M}' and read_at is null`)
check('mark all read', r.rows[0].n === 0, r.rows)
r = await as(null, `select mark_notifications_read()`); check('guest cannot call notification functions', isErr(r), r)

// ---- cancellation
r = await as(O, `select cancel_janazah('${J}','Not mine to cancel')`); check('unrelated member cannot cancel', isErr(r), r)
r = await as(M, `select cancel_janazah('${J}','Posted twice by mistake') as res`); check('submitter cancellation of published notice needs review', Array.isArray(r) && r[0].res === 'requested', r)
r = await as(null, `select id from janazah_announcements where id='${J}'`); check('still public while cancellation pending', r.length === 1, r)
const C2 = (await db.query(`select id from janazah_corrections where kind='cancellation' and status='pending'`)).rows[0].id
r = await as(R, `select review_janazah_correction('${C2}', true, 'Duplicate confirmed')`); check('representative approves cancellation', Array.isArray(r), r)
r = await as(null, `select id from janazah_announcements where id='${J}'`); check('cancelled notice no longer public', r.length === 0, r)
r = await as(null, `select name from storage.objects where bucket_id='janazah-photos'`); check('photo of cancelled notice no longer public', r.length === 0, r)
r = await db.query(`select count(*)::int n from janazah_revisions where announcement_id='${J}' and action in ('cancellation_requested','cancelled')`)
check('cancellation audited', r.rows[0].n === 2, r.rows)

// ---- withdraw + reject
r = await insertAs(M); const J2 = r[0].id
r = await as(M, `select cancel_janazah('${J2}','Family asked to wait') as res`); check('submitter withdraws own pending', Array.isArray(r) && r[0].res === 'cancelled', r)
r = await insertAs(M); const J3 = r[0].id
r = await as(R, `select review_janazah('${J3}','reject','Could not verify with family')`); check('representative rejects with note', Array.isArray(r), r)
r = await as(M, `select status, moderator_note from janazah_announcements where id='${J3}'`); check('submitter sees rejection note', r[0]?.status === 'rejected' && !!r[0].moderator_note, r)
r = await as(M, `update janazah_announcements set deceased_name='Retry' where id='${J3}' returning id`); check('rejected cannot be edited', isErr(r) || r.length === 0, r)
r = await as(null, `select id from janazah_announcements where id in ('${J2}','${J3}')`); check('withdrawn/rejected never public', r.length === 0, r)
r = await as(M, `select id from audit_logs`); check('members cannot read global audit log', r.length === 0, r)
r = await db.query(`select count(*)::int n from audit_logs where action like 'janazah.%'`); check('global audit log populated', r.rows[0].n > 8, r.rows)

r = await insertAs(M)
const privateNotice=r[0].id
await as(D,`select review_janazah('${privateNotice}','approve')`)
r = await as(D,`select request_janazah_correction('${privateNotice}','{"contact_phone":"+94 77 123 4567"}','Contact added for reviewer only')`)
check('reviewer can add contact without explicit sharing',!isErr(r),r)
r=await as(O,`select contact_phone from janazah_contacts where announcement_id='${privateNotice}'`)
check('contact added by correction defaults to staff-only',!isErr(r)&&r.length===0,r)
r=await as(M,`select visibility from janazah_contacts where announcement_id='${privateNotice}'`)
check('submitting family can see newly added staff-only contact',!isErr(r)&&r[0]?.visibility==='staff',r)
r=await insertAs(M)
const pinNotice=r[0].id
r=await as(M,`update janazah_announcements set mosque_latitude=6.92,mosque_longitude=79.85 where id='${pinNotice}' returning id`)
check('pending notice accepts confirmed venue coordinate pair',!isErr(r)&&r.length===1,r)
r=await as(M,`update janazah_announcements set cemetery_latitude=999,cemetery_longitude=80 where id='${pinNotice}' returning id`)
check('invalid burial venue rejected',isErr(r),r)
r=await as(null,`select mosque_latitude from janazah_announcements where id='${pinNotice}'`)
check('pending venue location is not public',r.length===0,r)
await as(D,`select review_janazah('${pinNotice}','approve')`)
r=await as(null,`select mosque_latitude,mosque_longitude from janazah_announcements where id='${pinNotice}'`)
check('approved venue coordinates visible on public notice',Number(r[0]?.mosque_latitude)===6.92&&Number(r[0]?.mosque_longitude)===79.85,r)
r=await as(D,`select request_janazah_correction('${pinNotice}','{"cemetery_latitude":7.1,"cemetery_longitude":80.1}','Confirmed burial venue')`)
check('reviewer can correct both venue coordinates',!isErr(r),r)
r=await as(M,`select request_janazah_correction('${pinNotice}','{"mosque_latitude":7}','Incomplete pin')`)
check('incomplete venue correction rejected',isErr(r),r)
r=await as(D,`select request_janazah_correction('${pinNotice}','{"mosque_latitude":null,"mosque_longitude":null}','Remove public pin')`)
check('reviewer can clear venue coordinate pair',!isErr(r),r)
// ---- default alerts and registration location (new signup flow)
const NEW='55555555-5555-5555-5555-555555555555'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values('${NEW}','new@x.test',now(),'{"full_name":"New Member","registration_details":{"city":"Wattala","district":"Gampaha"}}')`)
r=await db.query(`select p.district,exists(select 1 from janazah_alerts where user_id=p.id and district='ALL') enabled from profiles p where p.id='${NEW}'`)
check('new signup saves district and defaults to all Janazah alerts',r.rows[0].district==='Gampaha'&&r.rows[0].enabled,r.rows)
r=await insertAs(M)
const JNEW=r[0].id
r=await db.query(`select count(*)::int n from notifications where announcement_id='${JNEW}' and user_id='${NEW}'`)
check('new member not notified before approval',r.rows[0].n===0,r.rows)
r=await as(D,`select review_janazah('${JNEW}','approve')`)
r=await db.query(`select count(*)::int n from notifications where announcement_id='${JNEW}' and user_id='${NEW}' and kind='janazah_published'`)
check('new member receives approved Janazah without manual subscription',r.rows[0].n===1,r.rows)
r=await as(NEW,`delete from janazah_alerts where user_id='${NEW}' and district='ALL'`)
check('member can disable default alert',!isErr(r),r)

finish()
