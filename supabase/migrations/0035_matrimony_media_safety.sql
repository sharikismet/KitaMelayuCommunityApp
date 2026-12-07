-- Matrimony media retirement must follow a successful reference transaction.
-- Existing registered-photo and verification-request queues remain authoritative.
create or replace function public.matrimony_queue_owned_detached(_bucket text,_path text)
returns boolean language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); pid uuid;
begin
  if uid is null or _bucket is null or _bucket not in ('matrimony-photos','matrimony-verification') or _path is null then
    raise exception 'Own matrimonial upload required' using errcode='42501';
  end if;
  select public_id into pid from public.matrimony_profiles where user_id=uid;
  if pid is null or split_part(_path,'/',1) is distinct from pid::text or _path !~ '^[0-9a-f-]{36}/[^/]+$' then
    raise exception 'Own matrimonial upload required' using errcode='42501';
  end if;
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  if not public.media_cleanup_unreferenced(_bucket,_path) then return false; end if;
  if not exists(select 1 from storage.objects o where o.bucket_id=_bucket and o.name=_path and (o.owner_id=uid::text or o.owner=uid)) then return false; end if;
  if _bucket='matrimony-photos' then
    insert into public.matrimony_photo_cleanup(path) values(_path)
    on conflict(path) do update set queued_at=now(),confirmed_at=null,attempts=0 where matrimony_photo_cleanup.confirmed_at is not null;
  else
    insert into public.matrimony_document_cleanup(path,user_id) values(_path,uid)
    on conflict(path) do update set queued_at=now(),confirmed_at=null,attempts=0 where matrimony_document_cleanup.confirmed_at is not null;
  end if;
  return true;
end $$;
revoke all on function public.matrimony_queue_owned_detached(text,text) from public,anon,authenticated;
grant execute on function public.matrimony_queue_owned_detached(text,text) to authenticated;

-- Confirm the exact profile displayed by the client. Queue verified-owner,
-- unregistered files before removing the profile; all steps roll back together.
create or replace function public.matrimony_delete_profile_confirmed(_expected_public_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); pid uuid;
begin
  if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select public_id into pid from public.matrimony_profiles where user_id=uid for update;
  if pid is null or pid is distinct from _expected_public_id then raise exception 'Matrimonial profile changed. Reopen settings.' using errcode='42501'; end if;
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  insert into public.matrimony_photo_cleanup(path)
    select o.name from storage.objects o where o.bucket_id='matrimony-photos' and split_part(o.name,'/',1)=pid::text
      and o.name ~ '^[0-9a-f-]{36}/[^/]+$' and (o.owner_id=uid::text or o.owner=uid)
      and public.media_cleanup_unreferenced(o.bucket_id,o.name)
    on conflict(path) do update set queued_at=now(),confirmed_at=null,attempts=0 where matrimony_photo_cleanup.confirmed_at is not null;
  insert into public.matrimony_document_cleanup(path,user_id)
    select o.name,uid from storage.objects o where o.bucket_id='matrimony-verification' and split_part(o.name,'/',1)=pid::text
      and o.name ~ '^[0-9a-f-]{36}/[^/]+$' and (o.owner_id=uid::text or o.owner=uid)
      and public.media_cleanup_unreferenced(o.bucket_id,o.name)
    on conflict(path) do update set queued_at=now(),confirmed_at=null,attempts=0 where matrimony_document_cleanup.confirmed_at is not null;
  perform public.matrimony_delete_profile();
end $$;
revoke all on function public.matrimony_delete_profile_confirmed(uuid) from public,anon,authenticated;
grant execute on function public.matrimony_delete_profile_confirmed(uuid) to authenticated;

-- A lost response to registration is not permission to remove a live photo or ID.
create or replace function public.matrimony_media_can_remove(_bucket text,_path text)
returns boolean language plpgsql volatile security definer set search_path=public as $$
begin
  if auth.uid() is null or _bucket not in ('matrimony-photos','matrimony-verification') then return false; end if;
  if current_setting('transaction_isolation')<>'read committed' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  return coalesce(public.media_cleanup_unreferenced(_bucket,_path),false);
end $$;
revoke all on function public.matrimony_media_can_remove(text,text) from public,anon,authenticated;
grant execute on function public.matrimony_media_can_remove(text,text) to authenticated;
create policy "matrimony referenced media deletion guard" on storage.objects as restrictive for delete to authenticated
using (bucket_id not in ('matrimony-photos','matrimony-verification') or public.matrimony_media_can_remove(bucket_id,name));
