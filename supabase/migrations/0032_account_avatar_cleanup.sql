-- Account deletion preparation: explicit removal of the member's own current
-- avatar reference only. Storage bytes remain queued until verified cleanup.
create or replace function public.my_account_storage_readiness()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
  with owned as (
    select o.bucket_id bucket,o.name path from storage.objects o
    where (o.owner_id=uid::text or o.owner=uid)
  ), classified as (
    select o.*,
      exists(select 1 from public.media_cleanup_pending q where q.bucket=o.bucket and q.path=o.path) queued,
      (o.bucket in ('avatars','janazah-photos') and split_part(o.path,'/',1)=uid::text
       and coalesce(public.media_cleanup_unreferenced(o.bucket,o.path),false)) eligible
    from owned o
  )
  select jsonb_build_object('owned',count(*)::int,
    'queued',count(*) filter(where queued)::int,
    'eligible',count(*) filter(where eligible and not queued)::int,
    'review',count(*) filter(where not queued and not eligible)::int,
    'active_avatar',exists(select 1 from classified c join public.profiles p on p.id=uid and p.avatar_path=c.path
      where c.bucket='avatars' and c.path ~ '^[0-9a-f-]{36}/[^/]+$' and split_part(c.path,'/',1)=uid::text)) into result from classified;
  return result;
end $$;


create or replace function public.detach_my_account_avatar(_expected_user uuid,_confirm text)
returns boolean language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); p text;
begin
  if uid is null or _expected_user is distinct from uid then raise exception 'Account changed. Sign in again.' using errcode='42501'; end if;
  if _confirm is distinct from 'REMOVE PROFILE PHOTO' then raise exception 'Explicit confirmation required' using errcode='22023'; end if;
  perform public.platform_require_active_account();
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

-- Intersect the existing owner-delete policy; never delete a still-referenced avatar.
create or replace function public.avatar_photo_can_remove(_path text)
returns boolean language plpgsql volatile security definer set search_path=public as $$
begin
  if auth.uid() is null or split_part(_path,'/',1) is distinct from auth.uid()::text then return false; end if;
  if current_setting('transaction_isolation') <> 'read committed' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  return coalesce(public.media_cleanup_unreferenced('avatars',_path),false);
end $$;
revoke all on function public.avatar_photo_can_remove(text) from public,anon,authenticated;
grant execute on function public.avatar_photo_can_remove(text) to authenticated;
create policy "avatar referenced photo deletion guard" on storage.objects as restrictive for delete to authenticated
using (bucket_id <> 'avatars' or public.avatar_photo_can_remove(name));

-- One claim per unique bucket/path even if multiple queues identify it.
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
    group by q.bucket,q.path
    order by min(q.queued_at),q.bucket,q.path limit least(greatest(coalesce(_limit,25),1),50)
  ), claimed as (
    insert into public.media_cleanup_leases as l(bucket,path,token,leased_until,retry_after)
      select c.bucket,c.path,gen_random_uuid(),now()+interval '10 minutes',now()+interval '15 minutes' from candidates c
    on conflict on constraint media_cleanup_leases_pkey do update
      set token=excluded.token,leased_until=excluded.leased_until,retry_after=excluded.retry_after,attempts=l.attempts+1
    returning l.bucket,l.path,l.token
  ) select c.bucket,c.path,c.token from claimed c;
end $$;


