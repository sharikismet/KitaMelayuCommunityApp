-- Admin-only aggregate Storage metadata, not billing telemetry. No file paths,
-- member identifiers, signed URLs or private contents leave the database.
create or replace function public.admin_storage_overview()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare result jsonb;
begin
  perform public.platform_require_admin();
  with classified as (
    select case when o.bucket_id='community-media' and split_part(o.name,'/',1) in ('events','associations')
      then o.bucket_id||':'||split_part(o.name,'/',1) else o.bucket_id end as quota_key,
      case when o.bucket_id='community-media' and split_part(o.name,'/',1) in ('events','associations')
      then split_part(o.name,'/',2) else split_part(o.name,'/',1) end as scope_id,
      case when (to_jsonb(o)->'metadata'->>'size') ~ '^[0-9]{1,15}$'
      then (to_jsonb(o)->'metadata'->>'size')::numeric else null end as bytes
    from storage.objects o
    where o.bucket_id in ('avatars','matrimony-photos','community-media','genealogy-archive','services-media','janazah-photos','member-documents','matrimony-verification')
  ), per_scope as (
    select quota_key,scope_id,count(*)::int objects,coalesce(sum(bytes),0) known_bytes,
      count(*) filter(where bytes is null)::int unknown_sizes
    from classified group by quota_key,scope_id
  ), per_quota as (
    select q.bucket key,q.max_objects,coalesce(sum(s.objects),0)::bigint objects,
      coalesce(sum(s.known_bytes),0) known_bytes,coalesce(sum(s.unknown_sizes),0)::bigint unknown_sizes,
      count(s.scope_id) filter(where q.max_objects is not null and s.objects>=q.max_objects) at_or_above_limit,
      count(s.scope_id) filter(where q.max_objects is not null and s.objects>q.max_objects) above_limit
    from public.media_namespace_quotas q left join per_scope s on s.quota_key=q.bucket
    group by q.bucket,q.max_objects
  )
  select jsonb_build_object(
    'measured_at',now(),
    'objects',coalesce(sum(objects),0),
    'known_bytes',coalesce(sum(known_bytes),0),
    'unknown_sizes',coalesce(sum(unknown_sizes),0),
    'categories',coalesce(jsonb_agg(to_jsonb(per_quota) order by key),'[]'::jsonb),
    'pending_cleanup',(select count(*) from public.media_cleanup_pending),
    'retry_limit_reached',(select count(*) from public.media_cleanup_leases where attempts>=20),
    'retired_paths',(select count(*) from public.media_path_tombstones)
  ) into result from per_quota;
  return result;
end $$;

create or replace function public.admin_set_media_quota(_key text,_max_objects int,_expected int,_reason text,_confirm text)
returns void language plpgsql security definer set search_path=public as $$
declare previous int; reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if _confirm is distinct from 'UPDATE' or char_length(reason) not between 5 and 1000 then
    raise exception 'Confirm the change and provide a reason (5–1000 characters)' using errcode='22023';
  end if;
  if _key is null or _key not in ('avatars','matrimony-photos','community-media','genealogy-archive','services-media','community-media:events','community-media:associations','janazah-photos') then
    raise exception 'This quota is not editable' using errcode='22023';
  end if;
  if _max_objects is null or _max_objects<1 or _max_objects>100000 or (_key='matrimony-photos' and _max_objects>6) then
    raise exception 'Invalid upload limit' using errcode='22023';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Quota changes require read committed isolation' using errcode='25000'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  select max_objects into previous from public.media_namespace_quotas where bucket=_key for update;
  if not found then raise exception 'Quota not found' using errcode='P0002'; end if;
  if previous is distinct from _expected then raise exception 'Quota changed; refresh before saving' using errcode='55000'; end if;
  if previous is not distinct from _max_objects then return; end if;
  update public.media_namespace_quotas set max_objects=_max_objects where bucket=_key;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'storage.quota_updated',_key,
    jsonb_build_object('previous',previous,'new',_max_objects,'reason',reason));
end $$;
revoke all on function public.admin_storage_overview(),public.admin_set_media_quota(text,int,int,text,text) from public,anon,authenticated;
grant execute on function public.admin_storage_overview(),public.admin_set_media_quota(text,int,int,text,text) to authenticated;
