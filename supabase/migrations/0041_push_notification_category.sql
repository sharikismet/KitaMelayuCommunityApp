-- Return only the device token and server-assigned kind for an eligible leased
-- delivery. Never include raw inbox title/body, identity details, names or links.
create or replace function public.push_delivery_envelope(_id uuid,_lease uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select jsonb_build_object('token',d.token,'kind',n.kind)
 from public.push_delivery_queue q
 join public.push_device_registrations d on d.installation_id=q.installation_id
 join public.notifications n on n.id=q.notification_id and n.user_id=d.user_id
 where q.id=_id and q.lease=_lease and q.leased_until>now()
 and public.push_delivery_eligible(q.id)
$$;
revoke all on function public.push_delivery_envelope(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.push_delivery_envelope(uuid,uuid) to service_role;
