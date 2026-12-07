-- Phase 9.1: service-only, explicitly queued media cleanup.
-- No SQL deletion of storage.objects. No blanket scan of unreferenced uploads.
create table public.matrimony_photo_cleanup (
  path text primary key, queued_at timestamptz not null default now(),
  attempts integer not null default 0, confirmed_at timestamptz
);
alter table public.matrimony_photo_cleanup enable row level security;
revoke all on public.matrimony_photo_cleanup from public,anon,authenticated;
create or replace function public.queue_removed_matrimony_photo()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.matrimony_photo_cleanup(path) values(old.path)
  on conflict(path) do update set queued_at=now(), confirmed_at=null, attempts=0;
  return old;
end $$;
revoke all on function public.queue_removed_matrimony_photo() from public,anon,authenticated;
create trigger matrimony_photo_cleanup_on_delete after delete on public.matrimony_photos
for each row execute function public.queue_removed_matrimony_photo();

create table public.media_cleanup_leases (
  bucket text not null, path text not null, token uuid not null,
  leased_until timestamptz not null, retry_after timestamptz not null,
  attempts integer not null default 1, primary key(bucket,path)
);
alter table public.media_cleanup_leases enable row level security;
revoke all on public.media_cleanup_leases from public,anon,authenticated;

create view public.media_cleanup_pending as
select 'matrimony-verification'::text bucket,path,queued_at from public.matrimony_document_cleanup where confirmed_at is null
union all select 'matrimony-photos',path,queued_at from public.matrimony_photo_cleanup where confirmed_at is null
union all select 'genealogy-archive',path,queued_at from public.genealogy_file_cleanup where confirmed_at is null
union all select bucket,path,created_at from public.community_file_cleanup where confirmed_at is null and bucket='community-media'
union all select 'services-media',path,requested_at from public.service_media_cleanup where confirmed_at is null;
revoke all on public.media_cleanup_pending from public,anon,authenticated;

create or replace function public.media_cleanup_unreferenced(_bucket text,_path text)
returns boolean language sql stable security definer set search_path=public as $$
select case _bucket
 when 'matrimony-verification' then not exists(select 1 from public.matrimony_verification_requests where document_path=_path)
 when 'matrimony-photos' then not exists(select 1 from public.matrimony_photos where path=_path)
 when 'genealogy-archive' then not exists(select 1 from public.genealogy_archive_items where file_path=_path)
  and not exists(select 1 from public.family_trees where cover_path=_path)
  and not exists(select 1 from public.genealogy_reports where status='open' and snapshot->>'file_path'=_path)
 when 'community-media' then _path ~ '^[0-9a-f-]{36}/'
  and not exists(select 1 from public.posts where image_path=_path and deleted_at is null)
  and not exists(select 1 from public.community_groups where cover_path=_path)
  and not exists(select 1 from public.messages where attachment_path=_path and deleted_at is null)
  and not exists(select 1 from public.community_reports where status='open' and (snapshot->>'image_path'=_path or snapshot->>'attachment_path'=_path or snapshot->>'cover_path'=_path))
 when 'services-media' then not exists(select 1 from public.service_media where path=_path)
 else false end
$$;
revoke all on function public.media_cleanup_unreferenced(text,text) from public,anon,authenticated;

-- Dry run gives only a count; paths remain server-only.
create or replace function public.media_cleanup_preview()
returns integer language sql stable security definer set search_path=public as $$
 select count(*)::int from public.media_cleanup_pending q
 where q.queued_at<now()-interval '15 minutes' and public.media_cleanup_unreferenced(q.bucket,q.path)
$$;

create or replace function public.media_cleanup_claim(_limit int default 25)
returns table(bucket text,path text,token uuid)
language plpgsql security definer set search_path=public as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  return query
  with candidates as (
    select q.bucket,q.path from public.media_cleanup_pending q
    left join public.media_cleanup_leases l on l.bucket=q.bucket and l.path=q.path
    where q.queued_at<now()-interval '15 minutes'
      and (l.path is null or (l.leased_until<=now() and l.retry_after<=now() and l.attempts<20))
      and public.media_cleanup_unreferenced(q.bucket,q.path)
    order by q.queued_at limit least(greatest(coalesce(_limit,25),1),50)
  ), claimed as (
    insert into public.media_cleanup_leases as l(bucket,path,token,leased_until,retry_after)
      select c.bucket,c.path,gen_random_uuid(),now()+interval '10 minutes',now()+interval '15 minutes' from candidates c
    on conflict on constraint media_cleanup_leases_pkey do update
      set token=excluded.token,leased_until=excluded.leased_until,retry_after=excluded.retry_after,attempts=l.attempts+1
    returning l.bucket,l.path,l.token
  ) select c.bucket,c.path,c.token from claimed c;
end $$;

create or replace function public.media_cleanup_ready(_bucket text,_path text,_token uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.media_cleanup_leases l where l.bucket=_bucket and l.path=_path and l.token=_token and l.leased_until>now())
   and exists(select 1 from public.media_cleanup_pending q where q.bucket=_bucket and q.path=_path)
   and public.media_cleanup_unreferenced(_bucket,_path)
$$;

create or replace function public.media_cleanup_finish(_bucket text,_path text,_token uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare gone boolean; n integer;
begin
  select attempts into n from public.media_cleanup_leases where bucket=_bucket and path=_path and token=_token and leased_until>now() for update;
  if not found then return false; end if;
  gone:=public.media_cleanup_unreferenced(_bucket,_path) and not exists(select 1 from storage.objects where bucket_id=_bucket and name=_path);
  if gone then
    case _bucket
      when 'matrimony-verification' then update public.matrimony_document_cleanup set confirmed_at=now(),attempts=attempts+1,last_attempt_at=now() where path=_path;
      when 'matrimony-photos' then update public.matrimony_photo_cleanup set confirmed_at=now(),attempts=attempts+1 where path=_path;
      when 'genealogy-archive' then update public.genealogy_file_cleanup set confirmed_at=now(),attempts=attempts+1,last_attempt_at=now() where path=_path;
      when 'community-media' then update public.community_file_cleanup set confirmed_at=now(),attempts=attempts+1 where path=_path and bucket=_bucket;
      when 'services-media' then update public.service_media_cleanup set confirmed_at=now(),attempts=attempts+1 where path=_path;
      else return false;
    end case;
    delete from public.media_cleanup_leases where bucket=_bucket and path=_path and token=_token;
  else
    update public.media_cleanup_leases set leased_until=now(),retry_after=now()+least(interval '24 hours',interval '15 minutes'*power(2,least(n,7))) where bucket=_bucket and path=_path and token=_token;
  end if;
  return gone;
end $$;

revoke all on function public.media_cleanup_preview(),public.media_cleanup_claim(int),public.media_cleanup_ready(text,text,uuid),public.media_cleanup_finish(text,text,uuid) from public,anon,authenticated;
grant execute on function public.media_cleanup_preview(),public.media_cleanup_claim(int),public.media_cleanup_ready(text,text,uuid),public.media_cleanup_finish(text,text,uuid) to service_role;

create or replace function public.admin_health()
returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  return jsonb_build_object(
    'database','available',
    'realtime','configured by Supabase; publication membership is not exposed to the browser',
    'scheduled_jobs','No reliable pg_cron diagnostics are available through the application. Event reminders use the existing authenticated fallback.',
    'native_push','not configured',
    'server_media_worker','Worker code available; deployment and schedule not verified',
    'matrimony_document_uploads',public.matrimony_documents_enabled(),
    'cleanup',jsonb_build_object(
      'matrimony',(select count(*) from public.matrimony_document_cleanup where confirmed_at is null),
      'genealogy',(select count(*) from public.genealogy_file_cleanup where confirmed_at is null),
      'community',(select count(*) from public.community_file_cleanup where confirmed_at is null),
      'matrimony_photos',(select count(*) from public.matrimony_photo_cleanup where confirmed_at is null),
      'services',(select count(*) from public.service_media_cleanup where confirmed_at is null),
      'retry_limit_reached',(select count(*) from public.media_cleanup_leases where attempts>=20)),
    'announcements_due',(select count(*) from public.platform_announcements where status='scheduled' and publish_at<=now()),
    'restrictions_active',(select count(*) from public.account_restrictions where active and (expires_at is null or expires_at>now())));
end $$;
