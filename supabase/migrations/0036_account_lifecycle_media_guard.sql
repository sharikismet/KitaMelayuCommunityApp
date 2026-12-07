-- Serialize managed Storage write authorization and account-deletion preflight.
-- This protects database operations, not atomicity of actual Storage bytes.
-- Existing namespace, quota, tombstone and role policies remain in force.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path=public,auth as $$
declare uid uuid:=auth.uid(); blocker text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912, 1);
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Account deletion requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  if not exists(select 1 from auth.users where id=uid) then raise exception 'Account no longer exists' using errcode='42501'; end if;
  blocker:=public.account_deletion_check();
  if blocker is not null then raise exception '%',blocker using errcode='55000'; end if;
  perform public.community_prepare_account_deletion();
  perform public.services_prepare_account_deletion();
  insert into public.audit_logs(actor_id,action,target) values(null,'account.deleted',uid::text);
  perform public.matrimony_purge(uid,true);
  perform public.genealogy_purge_account(uid);
  delete from public.community_groups where owner_id=uid;
  delete from public.associations where owner_id=uid;
  delete from auth.users where id=uid;
end $$;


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
  if not exists(select 1 from auth.users u where u.id=uid) then return false; end if;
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

-- Permit narrowly scoped, caller-owned privacy cleanup even for restricted
-- members. No additional upload, read, or byte-deletion permission is granted.
create or replace function public.queue_my_account_detached_uploads(_expected_user uuid,_confirm text)
returns integer language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); n integer;
begin
  if uid is null or _expected_user is distinct from uid then raise exception 'Account changed. Sign in again.' using errcode='42501'; end if;
  if _confirm is distinct from 'QUEUE DETACHED FILES' then raise exception 'Explicit confirmation required' using errcode='22023'; end if;
  if not exists(select 1 from auth.users where id=uid) then raise exception 'Account no longer exists' using errcode='42501'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  insert into public.detached_display_media_cleanup(bucket,path)
    select o.bucket_id,o.name from storage.objects o
    where (o.owner_id=uid::text or o.owner=uid)
      and o.bucket_id in ('avatars','janazah-photos')
      and split_part(o.name,'/',1)=uid::text
      and public.media_cleanup_unreferenced(o.bucket_id,o.name)
      and not exists(select 1 from public.media_cleanup_pending q where q.bucket=o.bucket_id and q.path=o.name)
    order by o.bucket_id,o.name limit 25
    on conflict(bucket,path) do update set queued_at=now(),confirmed_at=null
      where detached_display_media_cleanup.confirmed_at is not null;
  get diagnostics n=row_count;
  return n;
end $$;
revoke all on function public.my_account_storage_readiness(),public.queue_my_account_detached_uploads(uuid,text) from public,anon,authenticated;
grant execute on function public.my_account_storage_readiness(),public.queue_my_account_detached_uploads(uuid,text) to authenticated;


create or replace function public.detach_my_account_avatar(_expected_user uuid,_confirm text)
returns boolean language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); p text;
begin
  if uid is null or _expected_user is distinct from uid then raise exception 'Account changed. Sign in again.' using errcode='42501'; end if;
  if _confirm is distinct from 'REMOVE PROFILE PHOTO' then raise exception 'Explicit confirmation required' using errcode='22023'; end if;
  if not exists(select 1 from auth.users where id=uid) then raise exception 'Account no longer exists' using errcode='42501'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
  -- Lock profile first, consistent with profile UPDATE before media reference trigger.
  select avatar_path into p from public.profiles where id=uid for update;
  if p is null then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  if split_part(p,'/',1) is distinct from uid::text or p !~ '^[0-9a-f-]{36}/[^/]+$'
    or not exists(select 1 from storage.objects o where o.bucket_id='avatars' and o.name=p and (o.owner_id=uid::text or o.owner=uid)) then
    raise exception 'Profile photo ownership requires separate review' using errcode='55000';
  end if;
  update public.profiles set avatar_path=null where id=uid;
  -- Existing 0025 trigger durably queues the detached path. Do not retire until claim.
  return true;
end $$;
revoke all on function public.detach_my_account_avatar(uuid,text) from public,anon,authenticated;
grant execute on function public.detach_my_account_avatar(uuid,text) to authenticated;


