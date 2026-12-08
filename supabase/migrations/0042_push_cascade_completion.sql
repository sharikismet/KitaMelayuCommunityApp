-- Invalid device deletion may cascade to other jobs from the same claim batch.
-- A skipped job that no longer exists is successfully discarded, not an error.
create or replace function public.push_delivery_finish(_id uuid,_lease uuid,_outcome text,_used_token text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare q public.push_delivery_queue;
begin
 if _outcome not in ('sent','skip','retry','invalid') or _outcome is null then raise exception 'Invalid outcome'; end if;
 select * into q from public.push_delivery_queue where id=_id and lease=_lease and leased_until>now() and finished_at is null for update;
 if not found then
  return _outcome='skip' and not exists(select 1 from public.push_delivery_queue where id=_id);
 end if;
 if _outcome='invalid' then
  -- Do not remove a token rotated since the attempted send.
  delete from public.push_device_registrations where installation_id=q.installation_id and token=_used_token;
 end if;
 update public.push_delivery_queue set lease=null,leased_until=null,
 finished_at=case when _outcome='retry' and attempts<3 then null else now() end,
 available_at=now()+interval '5 minutes' where id=_id;
 return true;
end $$;
revoke all on function public.push_delivery_finish(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.push_delivery_finish(uuid,uuid,text,text) to service_role;
