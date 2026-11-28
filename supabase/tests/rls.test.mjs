// Runs both migrations in an in-process PostgreSQL (PGlite) with stubbed Supabase auth/storage
// schemas and asserts the security model. Usage: pnpm test:db
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
const db = new PGlite()
const M = new URL('../migrations/', import.meta.url).pathname
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
grant usage on schema storage to anon, authenticated; grant all on storage.objects to authenticated;
`)
for (const f of fs.readdirSync(M).sort()) { await db.exec(fs.readFileSync(M + f, 'utf8')); console.log('applied', f) }

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222'
await db.exec(`insert into auth.users (id,email,raw_user_meta_data) values ('${A}','a@x.com','{"full_name":"Aisha Saldin"}'),('${B}','b@x.com','{"full_name":"B"}');`)
const as = async (uid, sql) => {
  const role = uid ? 'authenticated' : 'anon'
  try {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid ?? ''}',false); set role ${role};`)
    const r = await db.query(sql); return r.rows
  } catch (e) { return 'ERR: ' + e.message } finally { await db.exec('reset role') }
}
let failed = 0
const check = (name, ok, detail) => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(detail)) }
let r
r = await db.query(`select (select count(*) from profiles)::int p,(select count(*) from user_settings)::int s,(select count(*) from user_roles where role='member')::int m, (select full_name from profiles where id='${B}') bname`)
check('signup trigger provisions profile/settings/member role', r.rows[0].p===2&&r.rows[0].s===2&&r.rows[0].m===2&&r.rows[0].bname==='Member', r.rows)
r = await as(A, `select id from profiles`); check('member reads public profiles', Array.isArray(r)&&r.length===2, r)
r = await as(A, `update profiles set headline='Architect' where id='${A}' returning id`); check('member updates own profile', r.length===1, r)
r = await as(A, `update profiles set headline='x' where id='${B}' returning id`); check('member cannot update others', r.length===0, r)
r = await as(A, `update profiles set is_public=false where id='${A}' returning id`)
r = await as(B, `select id from profiles where id='${A}'`); check('private profile hidden from other members', r.length===0, r)
r = await as(null, `select * from profiles`); check('guest cannot read profiles', String(r).startsWith('ERR'), r)
r = await as(null, `select * from user_settings`); check('guest cannot read settings', String(r).startsWith('ERR'), r)
r = await as(B, `select * from user_settings where user_id='${A}'`); check('member cannot read others settings', r.length===0, r)
r = await as(A, `insert into user_roles (user_id, role) values ('${A}','admin')`); check('member cannot self-grant role (insert)', String(r).startsWith('ERR'), r)
r = await as(A, `select set_user_role('${A}','admin',true)`); check('member cannot call set_user_role', String(r).startsWith('ERR'), r)
await db.exec(`insert into user_roles (user_id, role) values ('${A}','admin')`)
r = await as(A, `select set_user_role('${B}','moderator',true)`); check('admin grants moderator', Array.isArray(r), r)
r = await as(B, `select role from user_roles where user_id='${B}' order by role`); check('member reads own roles', r.length===2, r)
r = await as(A, `select action from audit_logs`); check('role change audited, admin reads audit', r.length===1, r)
r = await as(B, `select * from audit_logs`); check('non-admin cannot read audit', r.length===0, r)
r = await as(A, `insert into storage.objects (bucket_id,name) values ('avatars','${A}/a.png') returning id`); check('owner uploads avatar', Array.isArray(r)&&r.length===1, r)
r = await as(A, `insert into storage.objects (bucket_id,name) values ('avatars','${B}/a.png')`); check('cannot upload into another users folder', String(r).startsWith('ERR'), r)
r = await as(null, `select * from storage.objects`); check('guest cannot read storage', String(r).startsWith('ERR')||r.length===0, r)
r = await as(B, `insert into storage.objects (bucket_id,name) values ('member-documents','${B}/d.pdf') returning id`)
r = await as(A, `select name from storage.objects where bucket_id='member-documents'`); check('documents private to owner', r.length===0, r)
r = await db.query(`select id, public from storage.buckets order by id`); check('buckets private', r.rows.every(b=>!b.public)&&r.rows.length===2, r.rows)
await db.exec(`insert into janazah_announcements (submitted_by, deceased_name, date_of_death, district, family_contact, status) values ('${B}','Approved One','2025-11-27','Colombo','x','approved'),('${B}','Pending One','2025-11-27','Colombo','x','pending')`)
r = await as(null, `select deceased_name from janazah_announcements`); check('guest sees only approved janazah', r.length===1&&r[0].deceased_name==='Approved One', r)
r = await as(B, `update janazah_announcements set status='approved' where deceased_name='Pending One' returning id`); check('moderator B approves janazah', Array.isArray(r)&&r.length===1, r)
await db.exec(`insert into posts (author_id, body, hidden) values ('${B}','hidden post', true)`)
await db.exec(`delete from user_roles where user_id='${B}' and role='moderator'`)
r = await as(B, `update posts set hidden=false returning id`); check('author cannot unhide moderated post', String(r).startsWith('ERR'), r)
r = await as(A, `select * from matrimony_profiles`); check('matrimony policy has no recursion', Array.isArray(r), r)
r = await as(null, `select delete_my_account()`); check('guest cannot call delete_my_account', String(r).startsWith('ERR'), r)
r = await as(B, `select delete_my_account()`); check('member deletes own account', Array.isArray(r), r)
r = await db.query(`select (select count(*) from auth.users where id='${B}')::int u,(select count(*) from profiles where id='${B}')::int p,(select count(*) from user_roles where user_id='${B}')::int r,(select count(*) from janazah_announcements where submitted_by is null)::int j`)
check('deletion cascades, keeps public notices', r.rows[0].u===0&&r.rows[0].p===0&&r.rows[0].r===0&&r.rows[0].j===2, r.rows)

console.log(failed ? `${failed} check(s) failed` : 'All checks passed')
process.exit(failed ? 1 : 0)
