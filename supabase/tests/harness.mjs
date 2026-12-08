// Shared PGlite harness: an in-process PostgreSQL with stubbed Supabase `auth` and
// `storage` schemas and Supabase's default table privileges, then every migration
// in ../migrations applied in order.
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

/** opts.until: apply migrations up to and including this prefix (e.g. '0004'); call applyRest() later. */
export async function setup(suite, opts = {}) {
  const db = new PGlite()
  const dir = new URL('../migrations/', import.meta.url).pathname
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    -- Supabase grants ALL on new public tables to the API roles by default.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, owner_id text, owner uuid);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
    grant usage on schema storage to anon, authenticated; grant all on storage.objects to anon, authenticated;
  `)
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  const first = opts.until ? files.filter((f) => f.slice(0, 4) <= opts.until) : files
  const rest = files.filter((f) => !first.includes(f))
  for (const f of first) await db.exec(fs.readFileSync(dir + f, 'utf8'))
  console.log(`[${suite}] migrations applied: ${first.join(', ')}`)
  const applyRest = async () => {
    for (const f of rest) await db.exec(fs.readFileSync(dir + f, 'utf8'))
    console.log(`[${suite}] then applied: ${rest.join(', ')}`)
  }

  /** Run SQL as a signed-in user (uid) or as a guest (null). Returns rows or 'ERR: …'. */
  const as = async (uid, sql) => {
    const role = uid ? 'authenticated' : 'anon'
    try {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid ?? ''}',false); set role ${role};`)
      const r = await db.query(sql)
      return r.rows
    } catch (e) {
      return 'ERR: ' + e.message
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`)
    }
  }
  let failed = 0
  let passed = 0
  const check = (name, ok, detail) => {
    ok ? passed++ : failed++
    console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(detail))
  }
  const finish = () => {
    console.log(`[${suite}] ${passed} passed, ${failed} failed`)
    if (failed) process.exitCode = 1
  }
  return { db, as, check, finish, applyRest, isErr: (r) => typeof r === 'string' && r.startsWith('ERR') }
}
