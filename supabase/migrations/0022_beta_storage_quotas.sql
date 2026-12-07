-- Owner-approved beta object-count configuration; QA/staging only until release approval.
-- Each quota counts actual storage object metadata, including unregistered uploads
-- and files pending removal. Existing objects are never deleted by this migration.
-- Storage policies and permanent path retirement from 0021 remain in force.
insert into public.media_namespace_quotas(bucket,max_objects) values
  ('avatars',5),
  ('matrimony-photos',6),
  ('community-media',50),
  ('genealogy-archive',30),
  ('services-media',20),
  ('community-media:events',20),
  ('community-media:associations',30),
  ('janazah-photos',10)
on conflict(bucket) do update set max_objects=excluded.max_objects;

create or replace function public.media_upload_allowed(_bucket text,_path text)
returns boolean language plpgsql volatile security definer set search_path=public as $$
declare root text:=split_part(_path,'/',1); scope_id text:=split_part(_path,'/',2); cap integer; quota_key text; n bigint; uid uuid:=auth.uid();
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
  -- The shared community bucket has three independent quota classes.
  quota_key:=case
    when _bucket='community-media' and root='events' then 'community-media:events'
    when _bucket='community-media' and root='associations' then 'community-media:associations'
    else _bucket end;
  select q.max_objects into cap from public.media_namespace_quotas q where q.bucket=quota_key;
  if cap is null then return true; end if;
  -- Existing object updates do not consume a new slot; original write policies
  -- continue to determine whether an update is actually authorised.
  if exists(select 1 from storage.objects o where o.bucket_id=_bucket and o.name=_path) then return true; end if;
  select count(*) into n from storage.objects o where o.bucket_id=_bucket
    and split_part(o.name,'/',1)=root
    and (_bucket<>'community-media' or root not in ('events','associations') or split_part(o.name,'/',2)=scope_id);
  return n<cap;
end $$;
-- Preserve restricted execution grants explicitly.
revoke all on function public.media_upload_allowed(text,text) from public,anon,authenticated;
grant execute on function public.media_upload_allowed(text,text) to authenticated;
