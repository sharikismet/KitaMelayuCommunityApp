-- Caller-only personal object allowance. No arbitrary member ID or file paths.
create or replace function public.my_media_allowances()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare uid uuid:=auth.uid(); pid uuid; result jsonb;
begin
  if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
  perform public.platform_require_active_account();
  pid:=public.matrimony_my_public_id();
  with scopes as (
    select k.bucket,k.prefix from (values
      ('avatars',uid::text),('community-media',uid::text),
      ('services-media',uid::text),('janazah-photos',uid::text),
      ('matrimony-photos',pid::text)
    ) as k(bucket,prefix) where k.prefix is not null
  ), counts as (
    select s.bucket,count(o.name)::int used
    from scopes s left join storage.objects o on o.bucket_id=s.bucket
      and split_part(o.name,'/',1)=s.prefix
    group by s.bucket
  )
  select coalesce(jsonb_agg(jsonb_build_object('key',c.bucket,'used',c.used,
    'limit',q.max_objects,'remaining',case when q.max_objects is null then null else greatest(q.max_objects-c.used,0) end)
    order by c.bucket),'[]'::jsonb) into result
  from counts c join public.media_namespace_quotas q on q.bucket=c.bucket;
  return result;
end $$;
revoke all on function public.my_media_allowances() from public,anon,authenticated;
grant execute on function public.my_media_allowances() to authenticated;
