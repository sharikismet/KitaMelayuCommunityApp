-- Explicitly detached display media only. No orphan sweep and no Storage byte
-- deletion in SQL. A durable queue survives client removal failures.
create table public.detached_display_media_cleanup (
  bucket text not null check(bucket in ('avatars','community-media')),
  path text not null, queued_at timestamptz not null default now(), confirmed_at timestamptz,
  primary key(bucket,path)
);
alter table public.detached_display_media_cleanup enable row level security;
revoke all on public.detached_display_media_cleanup from public,anon,authenticated;

create or replace function public.queue_detached_display_media()
returns trigger language plpgsql security definer set search_path=public as $$
declare p text:=to_jsonb(old)->>tg_argv[1]; prefix text;
begin
  if p is null or p='' then return old; end if;
  if tg_op='UPDATE' then
    if p is not distinct from (to_jsonb(new)->>tg_argv[1]) then return new; end if;
  end if;
  -- Only queue paths actually in the resource's own namespace, never paths
  -- from malformed legacy rows or a different member/resource.
  prefix:=case tg_table_name
    when 'profiles' then old.id::text||'/'
    when 'events' then 'events/'||old.id::text||'/'
    when 'associations' then 'associations/'||old.id::text||'/'
    when 'event_gallery' then 'events/'||(to_jsonb(old)->>'event_id')||'/'
    when 'association_gallery' then 'associations/'||(to_jsonb(old)->>'association_id')||'/'
    else null end;
  if prefix is not null and left(p,length(prefix))=prefix and length(p)>length(prefix) then
    insert into public.detached_display_media_cleanup(bucket,path) values(tg_argv[0],p)
    on conflict(bucket,path) do update set queued_at=now(),confirmed_at=null;
  end if;
  if tg_op='UPDATE' then return new; end if;
  return old;
end $$;
revoke all on function public.queue_detached_display_media() from public,anon,authenticated;
create trigger queue_detached_avatar after update of avatar_path or delete on public.profiles
for each row execute function public.queue_detached_display_media('avatars','avatar_path');
create trigger queue_detached_event_cover after update of cover_path or delete on public.events
for each row execute function public.queue_detached_display_media('community-media','cover_path');
create trigger queue_detached_org_cover after update of cover_path or delete on public.associations
for each row execute function public.queue_detached_display_media('community-media','cover_path');
create trigger queue_detached_org_logo after update of logo_path or delete on public.associations
for each row execute function public.queue_detached_display_media('community-media','logo_path');
create trigger queue_detached_event_gallery after update of path or delete on public.event_gallery
for each row execute function public.queue_detached_display_media('community-media','path');
create trigger queue_detached_org_gallery after update of path or delete on public.association_gallery
for each row execute function public.queue_detached_display_media('community-media','path');

-- An avatar cannot be reassigned to a retired path. Existing event/association
-- reference guards from 0021 already cover the shared bucket.
create trigger media_path_guard_avatar_path before insert or update on public.profiles
for each row execute function public.media_guard_reference('avatars','avatar_path');

create or replace view public.media_cleanup_pending as
select 'matrimony-verification'::text bucket,path,queued_at from public.matrimony_document_cleanup where confirmed_at is null
union all select 'matrimony-photos',path,queued_at from public.matrimony_photo_cleanup where confirmed_at is null
union all select 'genealogy-archive',path,queued_at from public.genealogy_file_cleanup where confirmed_at is null
union all select bucket,path,created_at from public.community_file_cleanup where confirmed_at is null and bucket='community-media'
union all select 'services-media',path,requested_at from public.service_media_cleanup where confirmed_at is null
union all select d.bucket,d.path,d.queued_at from public.detached_display_media_cleanup d where d.confirmed_at is null
  and not exists(select 1 from public.community_file_cleanup c where c.bucket=d.bucket and c.path=d.path and c.confirmed_at is null);
revoke all on public.media_cleanup_pending from public,anon,authenticated;

create or replace function public.media_cleanup_unreferenced(_bucket text,_path text)
returns boolean language sql stable security definer set search_path=public as $$
select case _bucket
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
