-- Registration foundation only. No notification sender or automatic delivery.
-- Device tokens are not member/admin readable. Bind to actual Auth session,
-- so successful server logout and account deletion cascade to registrations.
create table public.push_device_registrations (
  installation_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references auth.sessions(id) on delete cascade,
  token text not null unique check(char_length(token) between 20 and 4096),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '30 days'
);
create index push_devices_user_idx on public.push_device_registrations(user_id);
create index push_devices_session_idx on public.push_device_registrations(session_id);
alter table public.push_device_registrations enable row level security;
revoke all on public.push_device_registrations from public,anon,authenticated,service_role;

create or replace function public.push_registration_session(_expected_user uuid)
returns uuid language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare uid uuid:=auth.uid(); sid uuid;
begin
 if uid is null or uid is distinct from _expected_user then raise exception 'Sign in again' using errcode='42501'; end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if sid is null or not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=uid)
 then raise exception 'Sign in again' using errcode='42501'; end if;
 return sid;
end $$;
revoke all on function public.push_registration_session(uuid) from public,anon,authenticated,service_role;

create or replace function public.register_my_push_device(_expected_user uuid,_installation uuid,_token text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare sid uuid; n integer;
begin
 sid:=public.push_registration_session(_expected_user);
 if public.platform_account_status(_expected_user) is distinct from 'active'
 or not exists(select 1 from auth.users u where u.id=_expected_user and u.email_confirmed_at is not null)
 then raise exception 'Active verified-email account required' using errcode='42501'; end if;
 if _installation is null or _token is null or char_length(_token) not between 20 and 4096
 or _token ~ '[[:space:][:cntrl:]]' then raise exception 'Invalid device registration' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('kita-push:'||_expected_user::text,0));
 delete from public.push_device_registrations where user_id=_expected_user and expires_at<=now();
 if exists(select 1 from public.push_device_registrations where installation_id=_installation
 and (user_id<>_expected_user or session_id<>sid)) then raise exception 'Device registration unavailable' using errcode='42501'; end if;
 select count(*) into n from public.push_device_registrations where user_id=_expected_user and installation_id<>_installation;
 if n>=8 then raise exception 'Device registration limit reached' using errcode='22023'; end if;
 insert into public.push_device_registrations(installation_id,user_id,session_id,token)
 values(_installation,_expected_user,sid,_token)
 on conflict(installation_id) do update set token=excluded.token,updated_at=now(),expires_at=now()+interval '30 days'
 where push_device_registrations.user_id=_expected_user and push_device_registrations.session_id=sid;
 if not found then raise exception 'Device registration unavailable' using errcode='42501'; end if;
 return true;
exception when unique_violation then
 raise exception 'Device registration unavailable' using errcode='42501';
end $$;

create or replace function public.my_push_device_registered(_expected_user uuid,_installation uuid)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare sid uuid;
begin
 sid:=public.push_registration_session(_expected_user);
 return public.platform_account_status(_expected_user)='active' and exists(
 select 1 from public.push_device_registrations where installation_id=_installation and user_id=_expected_user and session_id=sid and expires_at>now());
end $$;

create or replace function public.revoke_my_push_device(_expected_user uuid,_installation uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare sid uuid;
begin
 sid:=public.push_registration_session(_expected_user);
 delete from public.push_device_registrations where installation_id=_installation and user_id=_expected_user and session_id=sid;
 return true;
end $$;

revoke all on function public.register_my_push_device(uuid,uuid,text),public.my_push_device_registered(uuid,uuid),public.revoke_my_push_device(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.register_my_push_device(uuid,uuid,text),public.my_push_device_registered(uuid,uuid),public.revoke_my_push_device(uuid,uuid) to authenticated;
