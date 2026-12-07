-- Explicitly abandoned, caller-owned uploads only. Never sweep historical
-- Janazah photos or decide a retention period in a storage migration.
alter table public.detached_display_media_cleanup drop constraint detached_display_media_cleanup_bucket_check;
alter table public.detached_display_media_cleanup add constraint detached_display_media_cleanup_bucket_check
  check(bucket in ('avatars','community-media','janazah-photos'));

create or replace function public.media_cleanup_unreferenced(_bucket text,_path text)
returns boolean language sql stable security definer set search_path=public as $$
select case _bucket
 when 'janazah-photos' then _path ~ '^[0-9a-f-]{36}/[^/]+$'
  and not exists(select 1 from public.janazah_announcements where photo_path=_path)
  and not exists(select 1 from public.janazah_corrections where changes->>'photo_path'=_path)
  and not exists(select 1 from public.janazah_revisions where before->>'photo_path'=_path or after->>'photo_path'=_path)
 when 'avatars' then _path ~ '^[0-9a-f-]{36}/[^/]+$' and not exists(select 1 from public.profiles where avatar_path=_path)
 when 'matrimony-verification' then not exists(select 1 from public.matrimony_verification_requests where document_path=_path)
 when 'matrimony-photos' then not exists(select 1 from public.matrimony_photos where path=_path)
 when 'genealogy-archive' then not exists(select 1 from public.genealogy_archive_items where file_path=_path)
  and not exists(select 1 from public.family_trees where cover_path=_path)
  and not exists(select 1 from public.genealogy_reports where status='open' and snapshot->>'file_path'=_path)
 when 'community-media' then (_path ~ '^[0-9a-f-]{36}/' or _path ~ '^(events|associations)/[0-9a-f-]{36}/')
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

create trigger media_path_guard_janazah_photo before insert or update on public.janazah_announcements
for each row execute function public.media_guard_reference('janazah-photos','photo_path');

create or replace function public.media_guard_janazah_history()
returns trigger language plpgsql security definer set search_path=public as $$
declare k text; p text; j jsonb:=to_jsonb(new);
begin
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Media reference requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  foreach k in array tg_argv[0:tg_nargs-1] loop
    p:=j->k->>'photo_path';
    if p is not null and exists(select 1 from public.media_path_tombstones t where t.bucket='janazah-photos' and t.path=p) then
      raise exception 'This media path was retired. Upload a new file.' using errcode='55000';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.media_guard_janazah_history() from public,anon,authenticated;
create trigger media_guard_janazah_correction before insert or update on public.janazah_corrections
for each row execute function public.media_guard_janazah_history('changes');
create trigger media_guard_janazah_revision before insert or update on public.janazah_revisions
for each row execute function public.media_guard_janazah_history('before','after');

-- Do not let direct client deletes erase a currently referenced notice or
-- historical evidence. Existing retention/withdrawal policy needs owner review.
create or replace function public.janazah_photo_can_remove(_path text)
returns boolean language plpgsql volatile security definer set search_path=public as $$
begin
  if auth.uid() is null or split_part(_path,'/',1) is distinct from auth.uid()::text then return false; end if;
  if current_setting('transaction_isolation') <> 'read committed' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  return coalesce(public.media_cleanup_unreferenced('janazah-photos',_path),false);
end $$;
revoke all on function public.janazah_photo_can_remove(text) from public,anon,authenticated;
grant execute on function public.janazah_photo_can_remove(text) to authenticated;
create policy "janazah referenced photo deletion guard" on storage.objects as restrictive for delete to authenticated
using (bucket_id <> 'janazah-photos' or public.janazah_photo_can_remove(name));

-- Explicitly abandon an unreferenced upload within the caller's own namespace.
-- This is not deletion permission, nor a reservation of storage capacity.
create or replace function public.queue_my_abandoned_upload(_bucket text,_path text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or _bucket is null or _bucket not in ('avatars','janazah-photos') or _path is null
    or split_part(_path,'/',1) is distinct from auth.uid()::text or _path !~ '^[0-9a-f-]{36}/[^/]+$' then
    raise exception 'Only your own unused upload can be queued' using errcode='42501';
  end if;
  perform public.platform_require_active_account();
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  if not coalesce(public.media_cleanup_unreferenced(_bucket,_path),false) then return false; end if;
  if not exists(select 1 from storage.objects where bucket_id=_bucket and name=_path) then return false; end if;
  insert into public.detached_display_media_cleanup(bucket,path) values(_bucket,_path)
    on conflict(bucket,path) do nothing;
  return true;
end $$;
revoke all on function public.queue_my_abandoned_upload(text,text) from public,anon,authenticated;
grant execute on function public.queue_my_abandoned_upload(text,text) to authenticated;

create or replace function public.media_cleanup_finish(_bucket text,_path text,_token uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare gone boolean; n integer;
begin
  select attempts into n from public.media_cleanup_leases where bucket=_bucket and path=_path and token=_token and leased_until>now() for update;
  if not found then return false; end if;
  gone:=public.media_cleanup_unreferenced(_bucket,_path) and not exists(select 1 from storage.objects where bucket_id=_bucket and name=_path);
  if gone then
    update public.detached_display_media_cleanup set confirmed_at=now() where bucket=_bucket and path=_path and confirmed_at is null;
    case _bucket
      when 'avatars' then null;
      when 'janazah-photos' then null;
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
revoke all on function public.media_cleanup_unreferenced(text,text),public.media_cleanup_finish(text,text,uuid) from public,anon,authenticated;
grant execute on function public.media_cleanup_finish(text,text,uuid) to service_role;
