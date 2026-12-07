-- Explicit scheduled-job entry point; this migration installs no new cron jobs.
-- Shared internal publisher is not callable by any API role.
create or replace function public.publish_platform_announcement_internal(_id uuid,_actor uuid,_reason text)
returns boolean language plpgsql security definer set search_path=public as $$
declare a public.platform_announcements;
begin
  select * into a from public.platform_announcements where id=_id for update;
  if not found then raise exception 'Announcement not found' using errcode='P0002'; end if;
  if a.status='published' then return false; end if;
  update public.platform_announcements set status='published',published_by=_actor,published_at=now(),withdrawn_at=null,updated_at=now() where id=_id;
  if a.persistent_notification then
    insert into public.notifications(user_id,kind,title,body,link)
    select p.id,'platform_announcement',a.title,left(a.body,500),'/' from public.profiles p
    where a.audience='members' or (public.platform_account_status(p.id)='active'
      and exists(select 1 from public.user_roles r where r.user_id=p.id and r.role in ('verified_rep','moderator','admin')));
  end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(_actor,'announcement.published',_id::text,jsonb_build_object('reason',_reason,'source',case when _actor is null then 'scheduled_job' else 'administrator' end));
  return true;
end $$;
revoke all on function public.publish_platform_announcement_internal(uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function public.admin_publish_announcement(_id uuid,_publish boolean,_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare a public.platform_announcements; reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if _publish is null or char_length(reason)<5 then raise exception 'A documented reason and action are required' using errcode='22023'; end if;
  if _publish then
    perform public.publish_platform_announcement_internal(_id,auth.uid(),reason);
  else
    select * into a from public.platform_announcements where id=_id for update;
    if not found then raise exception 'Announcement not found' using errcode='P0002'; end if;
    if a.status='withdrawn' then return; end if;
    update public.platform_announcements set status='withdrawn',withdrawn_at=now(),updated_at=now() where id=_id;
    insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'announcement.withdrawn',_id::text,jsonb_build_object('reason',reason));
  end if;
end $$;

create or replace function public.publish_due_announcements_internal(_actor uuid)
returns integer language plpgsql security definer set search_path=public as $$
declare a record; n int:=0;
begin
  for a in select id from public.platform_announcements where status='scheduled' and publish_at<=now()
    order by publish_at,id limit 25 for update skip locked
  loop
    if public.publish_platform_announcement_internal(a.id,_actor,'Scheduled publication') then n:=n+1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.publish_due_announcements_internal(uuid) from public,anon,authenticated,service_role;

create or replace function public.admin_publish_due_announcements()
returns integer language plpgsql security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  return public.publish_due_announcements_internal(auth.uid());
end $$;

-- Only aggregate diagnostics, no recipient IDs, message bodies, or tokens.
create table public.platform_job_health (
  job text primary key check(job='community_due'),
  last_run_at timestamptz not null,
  announcements integer not null check(announcements>=0),
  reminders integer not null check(reminders>=0)
);
alter table public.platform_job_health enable row level security;
revoke all on public.platform_job_health from public,anon,authenticated,service_role;

create or replace function public.run_due_community_jobs()
returns jsonb language plpgsql security definer set search_path=public as $$
declare a int; r int;
begin
  -- No overlap of this entry point. Existing individual reminder/announcement
  -- row locks also protect against the legacy authenticated/administrator paths.
  if not pg_catalog.pg_try_advisory_xact_lock(740912,33) then
    return jsonb_build_object('busy',true);
  end if;
  a:=public.publish_due_announcements_internal(null);
  r:=public.send_event_reminders();
  insert into public.platform_job_health(job,last_run_at,announcements,reminders)
    values('community_due',now(),a,r)
  on conflict(job) do update set last_run_at=excluded.last_run_at,announcements=excluded.announcements,reminders=excluded.reminders;
  return jsonb_build_object('busy',false,'announcements',a,'reminders',r);
end $$;
revoke all on function public.run_due_community_jobs() from public,anon,authenticated;
grant execute on function public.run_due_community_jobs() to service_role;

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
      'retry_limit_reached',(select count(*) from public.media_cleanup_leases where attempts>=20)),
    'announcements_due',(select count(*) from public.platform_announcements where status='scheduled' and publish_at<=now()),
    'restrictions_active',(select count(*) from public.account_restrictions where active and (expires_at is null or expires_at>now())));
end $$;
