-- Read-only Storage ownership preflight. Do not modify Storage metadata or remove bytes here.
-- Preserve existing ownership/final administrator checks. The existing transactional deletion RPC
-- calls this check again under its lifecycle lock.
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
    when exists(select 1 from storage.objects o where o.owner_id=auth.uid()::text or o.owner=auth.uid())
      then 'Your account still owns stored files. Secure media removal or transfer must be completed before account deletion. No files have been removed by this check.'
  end
$$;

-- Bind the destructive operation to the account displayed in the current client.
create or replace function public.delete_my_account_confirmed(_expected_user uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or _expected_user is distinct from auth.uid() then
    raise exception 'Account changed. Sign in again before deleting your account.' using errcode='42501';
  end if;
  perform public.delete_my_account();
end $$;
revoke all on function public.delete_my_account_confirmed(uuid) from public,anon,authenticated;
grant execute on function public.delete_my_account_confirmed(uuid) to authenticated;
