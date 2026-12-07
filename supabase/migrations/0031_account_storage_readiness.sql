-- Account-owned Storage inventory and bounded explicit cleanup of detached
-- avatar / Janazah uploads only. No SQL byte deletion or automatic sweep.
-- No member-specific paths are returned to the browser.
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
    'review',count(*) filter(where not queued and not eligible)::int) into result from classified;
  return result;
end $$;

create or replace function public.queue_my_account_detached_uploads(_expected_user uuid,_confirm text)
returns integer language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); n integer;
begin
  if uid is null or _expected_user is distinct from uid then raise exception 'Account changed. Sign in again.' using errcode='42501'; end if;
  if _confirm is distinct from 'QUEUE DETACHED FILES' then raise exception 'Explicit confirmation required' using errcode='22023'; end if;
  perform public.platform_require_active_account();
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

-- Preview counts the same currently claimable distinct objects as the worker.
create or replace function public.media_cleanup_preview()
returns integer language sql stable security definer set search_path=public as $$
 select count(*)::int from (
   select distinct q.bucket,q.path from public.media_cleanup_pending q
   left join public.media_cleanup_leases l on l.bucket=q.bucket and l.path=q.path
   where q.queued_at<now()-interval '15 minutes'
     and (l.path is null or (l.leased_until<=now() and l.retry_after<=now() and l.attempts<20))
     and public.media_cleanup_unreferenced(q.bucket,q.path)
 ) eligible
$$;
revoke all on function public.media_cleanup_preview() from public,anon,authenticated;
grant execute on function public.media_cleanup_preview() to service_role;
