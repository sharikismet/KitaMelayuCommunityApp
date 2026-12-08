-- Staging delivery foundation; no scheduler, credentials or sender activation.
-- Use only existing server-generated inbox recipients. No message text in queue.
create table public.push_delivery_queue (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null references public.notifications(id) on delete cascade,
 installation_id uuid not null references public.push_device_registrations(installation_id) on delete cascade,
 created_at timestamptz not null default now(),
 available_at timestamptz not null default now(),
 attempts integer not null default 0 check(attempts between 0 and 3),
 lease uuid,
 leased_until timestamptz,
 finished_at timestamptz,
 unique(notification_id,installation_id)
);
create index push_queue_due_idx on public.push_delivery_queue(available_at,created_at) where finished_at is null;
alter table public.push_delivery_queue enable row level security;
revoke all on public.push_delivery_queue from public,anon,authenticated,service_role;

create or replace function public.enqueue_inbox_push()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.read_at is not null or public.platform_account_status(new.user_id) is distinct from 'active' then return new; end if;
 insert into public.push_delivery_queue(notification_id,installation_id)
 select new.id,d.installation_id from public.push_device_registrations d
 where d.user_id=new.user_id and d.expires_at>now()
 on conflict do nothing;
 return new;
end $$;
revoke all on function public.enqueue_inbox_push() from public,anon,authenticated,service_role;
create trigger enqueue_inbox_push after insert on public.notifications for each row execute function public.enqueue_inbox_push();

create or replace function public.push_delivery_eligible(_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(
 select 1 from public.push_delivery_queue q
 join public.notifications n on n.id=q.notification_id
 join public.push_device_registrations d on d.installation_id=q.installation_id and d.user_id=n.user_id
 join auth.sessions s on s.id=d.session_id and s.user_id=d.user_id
 join auth.users u on u.id=d.user_id and u.email_confirmed_at is not null
 where q.id=_id and q.finished_at is null and q.created_at>now()-interval '1 hour'
 and d.expires_at>now() and n.read_at is null and public.platform_account_status(d.user_id)='active')
$$;
revoke all on function public.push_delivery_eligible(uuid) from public,anon,authenticated,service_role;

create or replace function public.push_delivery_preview()
returns integer language sql stable security definer set search_path=pg_catalog,public as $$
 select count(*)::integer from public.push_delivery_queue q where q.finished_at is null
 and q.attempts<3 and q.available_at<=now() and (q.leased_until is null or q.leased_until<=now())
 and public.push_delivery_eligible(q.id)
$$;
create or replace function public.push_delivery_claim()
returns table(id uuid,lease uuid) language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 -- Bound history maintenance and claim volume. No overlapping claim of a live lease.
 delete from public.push_delivery_queue q where q.id in (
  select z.id from public.push_delivery_queue z where z.created_at<now()-interval '24 hours' order by z.created_at limit 200);
 return query
 with ready as (select q.id from public.push_delivery_queue q where q.finished_at is null
  and q.attempts<3 and q.available_at<=now() and (q.leased_until is null or q.leased_until<=now())
  and public.push_delivery_eligible(q.id) order by q.created_at,q.id limit 10 for update skip locked)
 update public.push_delivery_queue q set attempts=q.attempts+1,lease=gen_random_uuid(),leased_until=now()+interval '2 minutes'
 from ready where q.id=ready.id returning q.id,q.lease;
end $$;
-- Recheck live recipient/session/read/expiry immediately before network call.
create or replace function public.push_delivery_target(_id uuid,_lease uuid)
returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select d.token from public.push_delivery_queue q join public.push_device_registrations d on d.installation_id=q.installation_id
 where q.id=_id and q.lease=_lease and q.leased_until>now() and public.push_delivery_eligible(q.id)
$$;
create or replace function public.push_delivery_finish(_id uuid,_lease uuid,_outcome text,_used_token text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare q public.push_delivery_queue;
begin
 if _outcome not in ('sent','skip','retry','invalid') or _outcome is null then raise exception 'Invalid outcome'; end if;
 select * into q from public.push_delivery_queue where id=_id and lease=_lease and leased_until>now() and finished_at is null for update;
 if not found then return false; end if;
 if _outcome='invalid' then
  -- Do not remove a token rotated since the attempted send.
  delete from public.push_device_registrations where installation_id=q.installation_id and token=_used_token;
 end if;
 update public.push_delivery_queue set lease=null,leased_until=null,
 finished_at=case when _outcome='retry' and attempts<3 then null else now() end,
 available_at=now()+interval '5 minutes' where id=_id;
 return true;
end $$;
revoke all on function public.push_delivery_preview(),public.push_delivery_claim(),public.push_delivery_target(uuid,uuid),public.push_delivery_finish(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.push_delivery_preview(),public.push_delivery_claim(),public.push_delivery_target(uuid,uuid),public.push_delivery_finish(uuid,uuid,text,text) to service_role;
