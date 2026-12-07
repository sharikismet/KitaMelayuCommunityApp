-- Phase 9.1: administrative accountability and final-admin lifecycle.
-- Serialize application role changes, account restrictions and account deletion
-- through a shared transaction lock. The checks run after acquiring the lock.
-- Operator-level SQL and Auth administration remain outside the app safeguards.

create or replace function public.set_user_role(target uuid,_role public.app_role,enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
declare active_admins int;
begin
  perform pg_catalog.pg_advisory_xact_lock(740912, 1);
  perform public.platform_require_admin();
  if target=auth.uid() and _role='admin' and not enabled then raise exception 'Administrators cannot remove their own admin role' using errcode='42501'; end if;
  if _role='member' and not enabled then raise exception 'The base member role cannot be removed' using errcode='22023'; end if;
  if _role='admin' and not enabled then
    select count(*) into active_admins from public.user_roles r where r.role='admin' and r.user_id<>target and public.platform_account_status(r.user_id)='active';
    if active_admins=0 then raise exception 'The final active administrator cannot be removed' using errcode='55000'; end if;
  end if;
  if enabled then insert into public.user_roles(user_id,role,granted_by) values(target,_role,auth.uid()) on conflict do nothing;
  else delete from public.user_roles where user_id=target and role=_role; end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),case when enabled then 'role.granted' else 'role.revoked' end,target::text,jsonb_build_object('role',_role));
end $$;

create or replace function public.admin_set_role(_target uuid,_role public.app_role,_enabled boolean,_reason text,_confirm text)
returns void language plpgsql security definer set search_path=public as $$
declare reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if char_length(reason)<5 then raise exception 'A documented reason is required' using errcode='22023'; end if;
  if _target is null or _role is null or _enabled is null then raise exception 'Role action requires a target, role and decision' using errcode='22023'; end if;
  if _confirm is distinct from (case when _enabled then 'GRANT' else 'REVOKE' end) then raise exception 'Confirmation did not match' using errcode='22023'; end if;
  perform public.set_user_role(_target,_role,_enabled);
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'admin.role_reason',_target::text,jsonb_build_object('role',_role,'enabled',_enabled,'reason',reason));
end $$;

-- Only the security-definer administrative wrapper may call the legacy helper.
-- Existing role grants are preserved; the database owner retains operator access.
revoke execute on function public.set_user_role(uuid,public.app_role,boolean) from public,anon,authenticated;

create or replace function public.admin_restrict_member(_target uuid,_action text,_reason text,_expires timestamptz default null,_confirm text default '')
returns void language plpgsql security definer set search_path=public as $$
declare v_reason text:=btrim(coalesce(_reason,'')); rid uuid; admins int;
begin
  perform pg_catalog.pg_advisory_xact_lock(740912, 1);
  perform public.platform_require_admin();
  if _target=auth.uid() then raise exception 'Another administrator must review your account' using errcode='42501'; end if;
  if char_length(v_reason)<5 then raise exception 'A documented reason is required' using errcode='22023'; end if;
  if _target is null or _action is null then raise exception 'Restriction requires a target and action' using errcode='22023'; end if;
  if _confirm is distinct from upper(_action) then raise exception 'Confirmation did not match' using errcode='22023'; end if;
  if _action in ('suspend','restrict') then
    if exists(select 1 from public.user_roles where user_id=_target and role='admin') then
      select count(*) into admins from public.user_roles r where r.role='admin' and r.user_id<>_target and public.platform_account_status(r.user_id)='active';
      if admins=0 then raise exception 'The final active administrator cannot be restricted' using errcode='55000'; end if;
    end if;
    if exists(select 1 from public.account_restrictions where user_id=_target and active) then raise exception 'This account already has an active restriction' using errcode='55000'; end if;
    insert into public.account_restrictions(user_id,kind,reason,imposed_by,expires_at)
      values(_target,case when _action='suspend' then 'suspension' else 'restriction' end,v_reason,auth.uid(),_expires) returning id into rid;
    perform public.notify_user(_target,'account_restriction',case when _action='suspend' then 'Account suspended' else 'Account restricted' end,
      v_reason,'/account',null);
    insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'account.'||_action,_target::text,jsonb_build_object('reason',v_reason,'expires_at',_expires,'restriction_id',rid));
  elsif _action='reinstate' then
    update public.account_restrictions set active=false,lifted_by=auth.uid(),lifted_at=now(),lift_reason=v_reason where user_id=_target and active returning id into rid;
    if not found then raise exception 'No active restriction' using errcode='P0002'; end if;
    perform public.notify_user(_target,'account_reinstated','Account access restored',v_reason,'/account',null);
    insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'account.reinstated',_target::text,jsonb_build_object('reason',v_reason,'restriction_id',rid));
  else raise exception 'Unknown action' using errcode='22023'; end if;
end $$;

create or replace function public.account_deletion_check()
returns text language sql stable security definer set search_path=public as $$
  select case
    when exists(select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='admin')
      and not exists(select 1 from public.user_roles r where r.role='admin' and r.user_id<>auth.uid() and public.platform_account_status(r.user_id)='active')
      then 'The final active administrator cannot delete their account. Appoint another active administrator first.'
    when exists (select 1 from public.associations a where a.owner_id=auth.uid() and (
      exists(select 1 from public.association_members m where m.association_id=a.id and m.user_id<>auth.uid() and m.status='active')
      or exists(select 1 from public.events e where e.association_id=a.id and e.status in ('pending','approved'))))
      then 'You own an organisation with members or active events. Transfer ownership before deleting your account.'
    when exists(select 1 from public.family_trees t where t.owner_id=auth.uid() and exists(select 1 from public.tree_collaborators c where c.tree_id=t.id))
      then 'You own a family tree shared with collaborators. Transfer its ownership or delete that tree in Kita Roots before deleting your account.'
    when exists(select 1 from public.community_groups g where g.owner_id=auth.uid() and exists(select 1 from public.community_group_members m where m.group_id=g.id and m.user_id<>auth.uid() and m.status='active'))
      then 'You own a community group with members. Transfer ownership or delete that group before deleting your account.'
  end
$$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path=public,auth as $$
declare uid uuid:=auth.uid(); blocker text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912, 1);
  blocker:=public.account_deletion_check();
  if blocker is not null then raise exception '%',blocker using errcode='55000'; end if;
  perform public.community_prepare_account_deletion();
  perform public.services_prepare_account_deletion();
  insert into public.audit_logs(actor_id,action,target) values(null,'account.deleted',uid::text);
  perform public.matrimony_purge(uid,true);
  perform public.genealogy_purge_account(uid);
  delete from public.community_groups where owner_id=uid;
  delete from public.associations where owner_id=uid;
  delete from auth.users where id=uid;
end $$;

-- Ensure a durable pending record exists for service media removed by cascades,
-- including another contributor's media attached to a deleted listing.
-- The worker must delete storage objects through the Storage API, not SQL.
create or replace function public.service_media_queue_on_delete()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.service_media_cleanup(path)
    values(old.path)
    on conflict(path) do nothing;
  return old;
end $$;
revoke all on function public.service_media_queue_on_delete() from public,anon,authenticated;
create trigger service_media_queue_after_delete
after delete on public.service_media for each row
execute function public.service_media_queue_on_delete();
