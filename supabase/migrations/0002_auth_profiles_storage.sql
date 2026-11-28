-- Kita Melayu — authentication, profiles, roles, storage and account lifecycle
-- Apply after 0001_foundation.sql.

-- ------------------------------------------------------- private settings
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  read_receipts boolean not null default true,
  tree_searchable boolean not null default false,
  matrimony_visible boolean not null default false,
  hide_photos boolean not null default true,
  family_access boolean not null default false,
  ancestor_check boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.user_settings enable row level security;
create policy "settings owner read" on public.user_settings for select to authenticated using (user_id = auth.uid());
create policy "settings owner insert" on public.user_settings for insert to authenticated with check (user_id = auth.uid());
create policy "settings owner update" on public.user_settings for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ------------------------------------------------------------- timestamps
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.user_settings for each row execute function public.touch_updated_at();

-- Members may not change their own id or created_at.
create or replace function public.protect_profile_columns()
returns trigger language plpgsql as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles for each row execute function public.protect_profile_columns();

-- ------------------------------------------------------ new-user provisioning
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _name text := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120);
begin
  if char_length(_name) < 2 then _name := 'Member'; end if;
  insert into public.profiles (id, full_name) values (new.id, _name) on conflict (id) do nothing;
  insert into public.user_settings (user_id) values (new.id) on conflict (user_id) do nothing;
  -- Every account starts as a member. Elevated roles are granted only by admins.
  insert into public.user_roles (user_id, role) values (new.id, 'member') on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Backfill users created before this migration.
insert into public.profiles (id, full_name)
select id, coalesce(nullif(left(trim(raw_user_meta_data ->> 'full_name'), 120), ''), 'Member') from auth.users
on conflict (id) do nothing;
insert into public.user_settings (user_id) select id from auth.users on conflict do nothing;
insert into public.user_roles (user_id, role) select id, 'member' from auth.users on conflict do nothing;

-- --------------------------------------------- guests vs members (profiles)
-- Guests (anon) never see member profiles. Members see public profiles.
drop policy if exists "public profiles readable" on public.profiles;
create policy "members read profiles" on public.profiles for select to authenticated
  using (is_public or id = auth.uid() or public.is_staff());

-- ------------------------------------------------------ role management
create or replace function public.set_user_role(target uuid, _role public.app_role, enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    raise exception 'Only administrators can change roles' using errcode = '42501';
  end if;
  if target = auth.uid() and _role = 'admin' and not enabled then
    raise exception 'Administrators cannot remove their own admin role' using errcode = '42501';
  end if;
  if enabled then
    insert into public.user_roles (user_id, role, granted_by) values (target, _role, auth.uid()) on conflict do nothing;
  else
    delete from public.user_roles where user_id = target and role = _role;
  end if;
  insert into public.audit_logs (actor_id, action, target, meta)
  values (auth.uid(), case when enabled then 'role.granted' else 'role.revoked' end, target::text, jsonb_build_object('role', _role));
end $$;

-- Authors cannot un-hide posts that moderators have hidden.
create or replace function public.protect_post_moderation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.hidden is distinct from old.hidden and not public.is_staff() then
    raise exception 'Only moderators can change post visibility' using errcode = '42501';
  end if;
  new.author_id := old.author_id;
  return new;
end $$;
create trigger posts_protect before update on public.posts for each row execute function public.protect_post_moderation();

-- Only staff may change review status; submitters cannot self-approve.
create or replace function public.protect_review_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status
     and not (public.is_staff() or (tg_table_name = 'janazah_announcements' and public.has_role('verified_rep'))) then
    raise exception 'Only moderators can change review status' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger janazah_protect before update on public.janazah_announcements for each row execute function public.protect_review_status();
create trigger events_protect before update on public.events for each row execute function public.protect_review_status();

-- ------------------------------------------------------ account deletion
-- Runs with elevated rights on the server; the client never holds a service key.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  insert into public.audit_logs (actor_id, action, target) values (null, 'account.deleted', uid::text);
  delete from auth.users where id = uid; -- cascades to profiles, settings, roles, matrimony, trees, messages
end $$;

-- ------------------------------------------------------ function privileges
revoke all on function public.delete_my_account() from public, anon;
revoke all on function public.set_user_role(uuid, public.app_role, boolean) from public, anon;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.set_user_role(uuid, public.app_role, boolean) to authenticated;

-- ------------------------------------------------------------ table grants
-- RLS decides row access; grants decide which tables each role may touch at all.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;
-- Guests may read only approved public content (RLS filters to approved rows).
grant select on public.janazah_announcements, public.events, public.associations, public.posts to anon;
-- Audit logs are append-only through security-definer functions.
revoke insert, update, delete on public.audit_logs from authenticated;
-- Roles are changed only through set_user_role().
revoke insert, update, delete on public.user_roles from authenticated;

-- ------------------------------------------------------------------ storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('member-documents', 'member-documents', false, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false;

-- Avatars: files live at avatars/<user-id>/<file>. Owners write; signed-in
-- members may view avatars of public profiles. Guests cannot read.
create policy "avatars owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars owner update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars members read" on storage.objects for select to authenticated
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.profiles p where p.id::text = (storage.foldername(name))[1] and p.is_public)
      or public.is_staff()
    )
  );

-- Member documents (family photographs, records): owner only.
create policy "documents owner all" on storage.objects for all to authenticated
  using (bucket_id = 'member-documents' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'member-documents' and (storage.foldername(name))[1] = auth.uid()::text);

-- Ensure PostgREST picks up the new schema immediately.
notify pgrst, 'reload schema';
