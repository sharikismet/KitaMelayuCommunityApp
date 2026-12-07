-- Phase 9 QA: permanent tombstones for claimed cleanup paths, and opt-in
-- namespace object-count quotas. No destructive Storage operation here.
-- This serializes reference creation, upload authorization and cleanup claim
-- at READ COMMITTED. Real concurrent PostgreSQL/Storage tests are mandatory.
create table public.media_path_tombstones (
  bucket text not null, path text not null, claimed_at timestamptz not null default now(),
  primary key(bucket,path)
);
alter table public.media_path_tombstones enable row level security;
revoke all on public.media_path_tombstones from public,anon,authenticated;
insert into public.media_path_tombstones(bucket,path)
select bucket,path from public.media_cleanup_leases on conflict do nothing;

create or replace function public.media_tombstone_claim()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.media_path_tombstones(bucket,path) values(new.bucket,new.path)
    on conflict do nothing;
  return new;
end $$;
revoke all on function public.media_tombstone_claim() from public,anon,authenticated;
create trigger media_tombstone_on_claim before insert or update on public.media_cleanup_leases
for each row execute function public.media_tombstone_claim();

create or replace function public.media_guard_reference()
returns trigger language plpgsql security definer set search_path=public as $$
declare p text:=to_jsonb(new)->>tg_argv[1];
begin
  if p is null or p='' then return new; end if;
  if tg_op='UPDATE' then
    if p is not distinct from (to_jsonb(old)->>tg_argv[1])
      and (to_jsonb(new)->>'deleted_at') is not distinct from (to_jsonb(old)->>'deleted_at') then return new; end if;
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Media reference requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  if exists(select 1 from public.media_path_tombstones t where t.bucket=tg_argv[0] and t.path=p) then
    raise exception 'This media path was retired. Upload a new file.' using errcode='55000';
  end if;
  return new;
end $$;
revoke all on function public.media_guard_reference() from public,anon,authenticated;
create trigger media_path_guard_path before insert or update on public.matrimony_photos
for each row execute function public.media_guard_reference('matrimony-photos','path');
create trigger media_path_guard_document_path before insert or update on public.matrimony_verification_requests
for each row execute function public.media_guard_reference('matrimony-verification','document_path');
create trigger media_path_guard_file_path before insert or update on public.genealogy_archive_items
for each row execute function public.media_guard_reference('genealogy-archive','file_path');
create trigger media_path_guard_cover_path before insert or update on public.family_trees
for each row execute function public.media_guard_reference('genealogy-archive','cover_path');
create trigger media_path_guard_image_path before insert or update on public.posts
for each row execute function public.media_guard_reference('community-media','image_path');
create trigger media_path_guard_attachment_path before insert or update on public.messages
for each row execute function public.media_guard_reference('community-media','attachment_path');
create trigger media_path_guard_cover_path before insert or update on public.community_groups
for each row execute function public.media_guard_reference('community-media','cover_path');
create trigger media_path_guard_cover_path before insert or update on public.events
for each row execute function public.media_guard_reference('community-media','cover_path');
create trigger media_path_guard_cover_path before insert or update on public.associations
for each row execute function public.media_guard_reference('community-media','cover_path');
create trigger media_path_guard_logo_path before insert or update on public.associations
for each row execute function public.media_guard_reference('community-media','logo_path');
create trigger media_path_guard_path before insert or update on public.event_gallery
for each row execute function public.media_guard_reference('community-media','path');
create trigger media_path_guard_path before insert or update on public.association_gallery
for each row execute function public.media_guard_reference('community-media','path');
create trigger media_path_guard_path before insert or update on public.service_media
for each row execute function public.media_guard_reference('services-media','path');

-- Preserve safety reporting even when evidence is already retired. Existing
-- open snapshots protect their referenced files. A new report retains text
-- but cannot reattach a retired file by storing its old path.
create or replace function public.media_guard_report_snapshot()
returns trigger language plpgsql security definer set search_path=public as $$
declare k text; p text;
begin
  if new.status<>'open' or new.snapshot is null then return new; end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Media report requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  foreach k in array tg_argv[1:tg_nargs-1] loop
    p:=new.snapshot->>k;
    if p is not null and exists(select 1 from public.media_path_tombstones t where t.bucket=tg_argv[0] and t.path=p) then
      new.snapshot:=new.snapshot-k;
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.media_guard_report_snapshot() from public,anon,authenticated;
create trigger media_guard_community_report before insert or update on public.community_reports
for each row execute function public.media_guard_report_snapshot('community-media','image_path','attachment_path','cover_path');
create trigger media_guard_genealogy_report before insert or update on public.genealogy_reports
for each row execute function public.media_guard_report_snapshot('genealogy-archive','file_path');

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
  and not exists(select 1 from public.events where cover_path=_path)
  and not exists(select 1 from public.associations where cover_path=_path or logo_path=_path)
  and not exists(select 1 from public.event_gallery where path=_path)
  and not exists(select 1 from public.association_gallery where path=_path)
  and not exists(select 1 from public.messages where attachment_path=_path and deleted_at is null)
  and not exists(select 1 from public.community_reports where status='open' and (snapshot->>'image_path'=_path or snapshot->>'attachment_path'=_path or snapshot->>'cover_path'=_path))
 when 'services-media' then not exists(select 1 from public.service_media where path=_path)
 else false end
$$;

create or replace function public.media_cleanup_claim(_limit int default 25)
returns table(bucket text,path text,token uuid)
language plpgsql security definer set search_path=public as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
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

-- Counts are per storage namespace, not global per member: Roots per tree,
-- event/association per resource, Matrimony per public ID, others per member.
-- NULL means no additional limit; only an operator can configure limits.
create table public.media_namespace_quotas (
  bucket text primary key, max_objects integer check(max_objects between 1 and 100000)
);
alter table public.media_namespace_quotas enable row level security;
revoke all on public.media_namespace_quotas from public,anon,authenticated;
insert into public.media_namespace_quotas(bucket) values
('avatars'),('member-documents'),('janazah-photos'),('community-media'),
('genealogy-archive'),('matrimony-photos'),('matrimony-verification'),('services-media');

create or replace function public.media_upload_allowed(_bucket text,_path text)
returns boolean language plpgsql volatile security definer set search_path=public as $$
declare root text:=split_part(_path,'/',1); scope_id text:=split_part(_path,'/',2); cap integer; n bigint; uid uuid:=auth.uid();
begin
  if _bucket not in ('avatars','member-documents','janazah-photos','community-media','genealogy-archive','matrimony-photos','matrimony-verification','services-media') then return true; end if;
  if uid is null or root is null or root='' then return false; end if;
  -- Do not expose quota/tombstone state for someone else's private namespace.
  if _bucket='genealogy-archive' then
    if not coalesce(public.genealogy_can_upload(_path),false) then return false; end if;
  elsif _bucket in ('matrimony-photos','matrimony-verification') then
    if root is distinct from public.matrimony_my_public_id()::text then return false; end if;
  elsif _bucket='community-media' and root='events' then
    if not coalesce(public.can_organize_event(public.try_uuid(scope_id)),false) then return false; end if;
  elsif _bucket='community-media' and root='associations' then
    if not (coalesce(public.is_association_owner(public.try_uuid(scope_id)),false) or coalesce(public.can_organize_association(public.try_uuid(scope_id)),false)) then return false; end if;
  elsif root is distinct from uid::text then return false;
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  if exists(select 1 from public.media_path_tombstones t where t.bucket=_bucket and t.path=_path) then return false; end if;
  select max_objects into cap from public.media_namespace_quotas where bucket=_bucket;
  if cap is null then return true; end if;
  -- Existing object updates do not consume a new slot; original write policies
  -- continue to determine whether an update is actually authorised.
  if exists(select 1 from storage.objects o where o.bucket_id=_bucket and o.name=_path) then return true; end if;
  select count(*) into n from storage.objects o where o.bucket_id=_bucket
    and split_part(o.name,'/',1)=root
    and (_bucket<>'community-media' or root not in ('events','associations') or split_part(o.name,'/',2)=scope_id);
  return n<cap;
end $$;
revoke all on function public.media_upload_allowed(text,text) from public,anon,authenticated;
grant execute on function public.media_upload_allowed(text,text) to authenticated;
-- Restrictive policies intersect existing permissive write grants; no new
-- upload rights, no custom storage schema triggers, no change to file bytes.
create policy "media path and quota insert guard" on storage.objects as restrictive for insert to authenticated
with check (public.media_upload_allowed(bucket_id,name));
create policy "media path and quota update guard" on storage.objects as restrictive for update to authenticated
using (true) with check (public.media_upload_allowed(bucket_id,name));
