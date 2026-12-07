-- Limit each destructive worker invocation to an explicitly configured bucket.
-- The original service-only RPC remains for existing trusted operators during
-- migration; the new Edge Function must use this scoped RPC exclusively.
create or replace function public.media_cleanup_claim_bucket(_bucket text,_limit int default 25)
returns table(bucket text,path text,token uuid)
language plpgsql security definer set search_path=public as $$
begin
  if _bucket is null or _bucket not in ('avatars','janazah-photos','matrimony-verification','matrimony-photos','genealogy-archive','community-media','services-media') then raise exception 'Explicit supported cleanup bucket required' using errcode='22023'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Cleanup requires read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  return query
  with candidates as (
    select q.bucket,q.path from public.media_cleanup_pending q
    left join public.media_cleanup_leases l on l.bucket=q.bucket and l.path=q.path
    where q.bucket=_bucket and q.queued_at<now()-interval '15 minutes'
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
revoke all on function public.media_cleanup_claim_bucket(text,int) from public,anon,authenticated;
grant execute on function public.media_cleanup_claim_bucket(text,int) to service_role;

create or replace function public.media_cleanup_preview_bucket(_bucket text)
returns integer language plpgsql stable security definer set search_path=public as $$
begin
  if _bucket is null or _bucket not in ('avatars','janazah-photos','matrimony-verification','matrimony-photos','genealogy-archive','community-media','services-media') then raise exception 'Explicit supported cleanup bucket required' using errcode='22023'; end if;
  return (select count(*)::int from (
    select distinct q.bucket,q.path from public.media_cleanup_pending q
    left join public.media_cleanup_leases l on l.bucket=q.bucket and l.path=q.path
    where q.bucket=_bucket and q.queued_at<now()-interval '15 minutes'
      and (l.path is null or (l.leased_until<=now() and l.retry_after<=now() and l.attempts<20))
      and public.media_cleanup_unreferenced(q.bucket,q.path)
  ) candidates);
end $$;
revoke all on function public.media_cleanup_preview_bucket(text) from public,anon,authenticated;
grant execute on function public.media_cleanup_preview_bucket(text) to service_role;

create or replace function public.admin_health()
returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  return jsonb_build_object(
    'database','available',
    'realtime','configured by Supabase; publication membership is not exposed to the browser',
    'scheduled_jobs','Server job entry point available; deployment and cadence require separate verification.',
    'scheduled_last_run',(select jsonb_build_object('at',last_run_at,'announcements',announcements,'reminders',reminders) from public.platform_job_health where job='community_due'),
    'native_push','not configured',
    'server_media_worker','Worker code available; deployment and schedule not verified',
    'matrimony_document_uploads',public.matrimony_documents_enabled(),
    'cleanup',jsonb_build_object(
      'matrimony',(select count(*) from public.matrimony_document_cleanup where confirmed_at is null),
      'genealogy',(select count(*) from public.genealogy_file_cleanup where confirmed_at is null),
      'community',(select count(*) from public.community_file_cleanup where confirmed_at is null),
      'matrimony_photos',(select count(*) from public.matrimony_photo_cleanup where confirmed_at is null),
      'services',(select count(*) from public.service_media_cleanup where confirmed_at is null),
      'avatars',(select count(*) from public.detached_display_media_cleanup where bucket='avatars' and confirmed_at is null),
      'janazah_photos',(select count(*) from public.detached_display_media_cleanup where bucket='janazah-photos' and confirmed_at is null),
      'detached_community_media',(select count(*) from public.detached_display_media_cleanup where bucket='community-media' and confirmed_at is null),
      'retry_limit_reached',(select count(*) from public.media_cleanup_leases where attempts>=20)),
    'announcements_due',(select count(*) from public.platform_announcements where status='scheduled' and publish_at<=now()),
    'restrictions_active',(select count(*) from public.account_restrictions where active and (expires_at is null or expires_at>now())));
end $$;
