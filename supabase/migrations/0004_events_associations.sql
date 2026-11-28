-- Kita Melayu — Phase 3: Kita Events and Community Associations
-- Incremental migration. Apply after 0001–0003. Earlier migrations are not modified.
--
-- Security model
--   * Guests see only APPROVED associations and PUBLISHED, PUBLIC events.
--   * Association permissions are scoped per association via association_members
--     (owner / president / secretary / committee / organizer / member).
--   * Only platform admins verify associations; only moderators/admins approve events;
--     nobody reviews their own submission.
--   * Registration, capacity, waiting lists, tickets and check-in run only through
--     SECURITY DEFINER functions that lock the event row (no overbooking).
--   * Privileged actions are written to audit_logs.

-- ================================================================== helpers
create or replace function public.is_sl_district(_d text)
returns boolean language sql immutable as $$
  select _d in ('Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
    'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
    'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya')
$$;

create or replace function public.try_uuid(_t text)
returns uuid language sql immutable as $$
  select case when _t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then _t::uuid end
$$;

create or replace function public.audit(_action text, _target text, _meta jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, action, target, meta) values (auth.uid(), _action, _target, _meta)
$$;

-- ============================================================== associations
alter table public.associations
  add column if not exists description text,
  add column if not exists history text,
  add column if not exists district text,
  add column if not exists logo_path text,
  add column if not exists cover_path text,
  add column if not exists contact_email text,
  add column if not exists contact_phone text,
  add column if not exists website text,
  add column if not exists founded_year int,
  add column if not exists status public.review_status not null default 'pending',
  add column if not exists reviewed_by uuid references auth.users (id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists member_count int not null default 0,
  add column if not exists follower_count int not null default 0,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

update public.associations set status = 'approved' where verified and status = 'pending';

alter table public.associations
  add constraint associations_name_len check (char_length(name) between 3 and 150) not valid,
  add constraint associations_text_len check (coalesce(char_length(description), 0) <= 3000 and coalesce(char_length(history), 0) <= 6000) not valid,
  add constraint associations_district check (district is null or public.is_sl_district(district)) not valid,
  add constraint associations_email check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') not valid,
  add constraint associations_phone check (contact_phone is null or contact_phone ~ '^\+?[0-9 ()-]{7,20}$') not valid,
  add constraint associations_website check (website is null or website ~* '^https?://') not valid,
  add constraint associations_founded check (founded_year is null or founded_year between 1700 and 2100) not valid;

create index if not exists associations_public_idx on public.associations (name) where status = 'approved';
create index if not exists associations_district_idx on public.associations (district) where status = 'approved';

create table if not exists public.association_members (
  association_id uuid not null references public.associations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'president', 'secretary', 'committee', 'organizer', 'member')),
  status text not null default 'pending' check (status in ('pending', 'active')),
  public_title text check (public_title is null or char_length(public_title) <= 80),
  show_on_profile boolean not null default false,
  requested_at timestamptz not null default now(),
  joined_at timestamptz,
  primary key (association_id, user_id)
);
create index if not exists association_members_user_idx on public.association_members (user_id);
create index if not exists association_members_status_idx on public.association_members (association_id, status);

-- Existing owners become active association owners.
insert into public.association_members (association_id, user_id, role, status, joined_at)
select id, owner_id, 'owner', 'active', now() from public.associations where owner_id is not null
on conflict do nothing;

create table if not exists public.association_followers (
  association_id uuid not null references public.associations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (association_id, user_id)
);
create index if not exists association_followers_user_idx on public.association_followers (user_id);

create table if not exists public.association_announcements (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  title text not null check (char_length(title) between 3 and 150),
  body text not null check (char_length(body) between 1 and 5000),
  members_only boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists association_announcements_idx on public.association_announcements (association_id, created_at desc);

create table if not exists public.association_gallery (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations (id) on delete cascade,
  path text not null,
  caption text check (caption is null or char_length(caption) <= 200),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (path like 'associations/' || association_id::text || '/%')
);
create index if not exists association_gallery_idx on public.association_gallery (association_id, created_at desc);

-- Association-scoped permission helpers (always for the calling user).
create or replace function public.association_role(_aid uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.association_members where association_id = _aid and user_id = auth.uid() and status = 'active'
$$;
create or replace function public.can_manage_association(_aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.association_role(_aid) in ('owner', 'president', 'secretary'), false)
$$;
create or replace function public.can_organize_association(_aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.association_role(_aid) in ('owner', 'president', 'secretary', 'organizer'), false)
$$;
create or replace function public.association_is_public(_aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.associations where id = _aid and status = 'approved')
$$;

-- ==================================================================== events
alter table public.events
  add column if not exists end_at timestamptz,
  add column if not exists district text,
  add column if not exists maps_url text,
  add column if not exists cover_path text,
  add column if not exists registration_mode text not null default 'rsvp',
  add column if not exists external_url text,
  add column if not exists registration_deadline timestamptz,
  add column if not exists capacity int,
  add column if not exists contact_name text,
  add column if not exists contact_phone text,
  add column if not exists contact_email text,
  add column if not exists visibility text not null default 'public',
  add column if not exists featured boolean not null default false,
  add column if not exists created_by uuid references auth.users (id) on delete set null,
  add column if not exists reviewed_by uuid references auth.users (id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists moderator_note text,
  add column if not exists published_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists confirmed_count int not null default 0,
  add column if not exists waitlist_count int not null default 0,
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table public.events
  add constraint events_category check (category in ('cultural', 'sports', 'religious', 'charity', 'youth', 'social', 'education', 'meeting')) not valid,
  add constraint events_title_len check (char_length(title) between 3 and 150) not valid,
  add constraint events_desc_len check (description is null or char_length(description) <= 5000) not valid,
  add constraint events_district check (district is null or public.is_sl_district(district)) not valid,
  add constraint events_mode check (registration_mode in ('rsvp', 'external', 'open')) not valid,
  add constraint events_visibility check (visibility in ('public', 'members')) not valid,
  add constraint events_capacity check (capacity is null or capacity between 1 and 100000) not valid,
  add constraint events_end_after_start check (end_at is null or end_at >= starts_at) not valid,
  add constraint events_deadline check (registration_deadline is null or registration_deadline <= coalesce(end_at, starts_at)) not valid,
  add constraint events_external_url check (registration_mode <> 'external' or external_url ~* '^https://') not valid,
  add constraint events_urls check ((maps_url is null or maps_url ~* '^https://') and (external_url is null or external_url ~* '^https://')) not valid,
  add constraint events_contact check (
    (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    and (contact_phone is null or contact_phone ~ '^\+?[0-9 ()-]{7,20}$')
    and (contact_name is null or char_length(contact_name) <= 120)) not valid;

create index if not exists events_published_idx on public.events (starts_at) where status = 'approved';
create index if not exists events_association_idx on public.events (association_id, starts_at desc);
create index if not exists events_pending_idx on public.events (created_at) where status = 'pending';

create or replace function public.can_organize_event(_eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_organize_association(association_id) from public.events where id = _eid), false)
$$;

-- Published = approved, or cancelled after publication (so registrants see the notice).
create or replace function public.can_view_event(_eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.events e where e.id = _eid and (
      ((e.status = 'approved' or (e.status = 'cancelled' and e.published_at is not null))
        and (e.visibility = 'public' or auth.uid() is not null))
      or public.can_organize_association(e.association_id)
      or public.is_staff()))
$$;

-- ============================================================ registrations
-- Extend the 0001 event_rsvps table into full registrations.
alter table public.event_rsvps
  add column if not exists status text not null default 'confirmed',
  add column if not exists registered_at timestamptz not null default now(),
  add column if not exists cancelled_at timestamptz,
  add column if not exists checked_in_by uuid references auth.users (id) on delete set null;
alter table public.event_rsvps alter column ticket_code drop not null;
alter table public.event_rsvps alter column ticket_code drop default;
alter table public.event_rsvps add constraint event_rsvps_status check (status in ('confirmed', 'waitlisted', 'cancelled')) not valid;
create unique index if not exists event_rsvps_ticket_code_key on public.event_rsvps (ticket_code) where ticket_code is not null;
create index if not exists event_rsvps_waitlist_idx on public.event_rsvps (event_id, registered_at) where status = 'waitlisted';
create index if not exists event_rsvps_user_idx on public.event_rsvps (user_id, registered_at desc);

-- 16 characters from an unambiguous 32-letter alphabet = 80 random bits.
create or replace function public.new_ticket_code()
returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 32) + 1, 1), '' order by n)
  from (select decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex') b) s,
       lateral (select i, row_number() over (order by i) n from generate_series(0, 31) i where i not in (6, 8, 22, 24) limit 16) g
$$;

create table if not exists public.event_bookmarks (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index if not exists event_bookmarks_user_idx on public.event_bookmarks (user_id, created_at desc);

create table if not exists public.event_gallery (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  path text not null,
  caption text check (caption is null or char_length(caption) <= 200),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (path like 'events/' || event_id::text || '/%')
);
create index if not exists event_gallery_idx on public.event_gallery (event_id, created_at desc);

-- ============================================================ write guards
create or replace function public.associations_guard()
returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    new.status := 'pending';
    new.verified := false;
    new.created_at := now();
    new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    new.member_count := 0; new.follower_count := 0;
  else
    if old.status = 'rejected' then
      raise exception 'This registration was not approved' using errcode = '42501';
    end if;
    new.id := old.id; new.owner_id := old.owner_id; new.status := old.status; new.verified := old.verified;
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.review_note := old.review_note;
    new.member_count := old.member_count; new.follower_count := old.follower_count; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists associations_guard on public.associations;
create trigger associations_guard before insert or update on public.associations
  for each row execute function public.associations_guard();

create or replace function public.associations_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.association_members (association_id, user_id, role, status, joined_at)
  values (new.id, new.owner_id, 'owner', 'active', now()) on conflict do nothing;
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct r.user_id, 'association_verification_request', 'Association awaiting verification', new.name, '/associations/moderation'
  from public.user_roles r where r.role = 'admin' and r.user_id is distinct from new.owner_id;
  perform public.audit('association.registered', new.id::text, jsonb_build_object('name', new.name));
  return null;
end $$;
drop trigger if exists associations_after_insert on public.associations;
create trigger associations_after_insert after insert on public.associations
  for each row execute function public.associations_after_insert();

create or replace function public.events_guard()
returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.status := 'pending';
    new.created_at := now();
    new.featured := false; new.published_at := null;
    new.reviewed_by := null; new.reviewed_at := null; new.moderator_note := null;
    new.cancelled_at := null; new.cancel_reason := null;
    new.confirmed_count := 0; new.waitlist_count := 0; new.reminder_sent_at := null;
  else
    if old.status in ('cancelled', 'rejected') then
      raise exception 'This event is closed and can no longer be edited' using errcode = '42501';
    end if;
    new.id := old.id; new.association_id := old.association_id; new.created_by := old.created_by;
    new.status := old.status; new.featured := old.featured; new.published_at := old.published_at;
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.moderator_note := old.moderator_note;
    new.cancelled_at := old.cancelled_at; new.cancel_reason := old.cancel_reason;
    new.confirmed_count := old.confirmed_count; new.waitlist_count := old.waitlist_count; new.created_at := old.created_at;
    new.reminder_sent_at := case when new.starts_at is distinct from old.starts_at then null else old.reminder_sent_at end;
    if new.capacity is not null and new.capacity < old.confirmed_count then
      raise exception 'Capacity cannot be lower than the % confirmed registrations', old.confirmed_count using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists events_protect on public.events;
drop trigger if exists events_guard on public.events;
create trigger events_guard before insert or update on public.events
  for each row execute function public.events_guard();

create or replace function public.events_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, kind, title, body, link)
    select distinct r.user_id, 'event_moderation', 'Event awaiting approval', new.title, '/events/moderation'
    from public.user_roles r where r.role in ('moderator', 'admin') and r.user_id is distinct from new.created_by;
    perform public.audit('event.submitted', new.id::text, jsonb_build_object('association', new.association_id));
  elsif old.status = 'approved' and new.status = 'approved' and (
        new.starts_at is distinct from old.starts_at or new.end_at is distinct from old.end_at
        or new.venue is distinct from old.venue or new.maps_url is distinct from old.maps_url
        or new.district is distinct from old.district or new.registration_mode is distinct from old.registration_mode
        or new.external_url is distinct from old.external_url) then
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'event_updated', 'Event updated', new.title || ': the date, time or venue has changed.', '/events/' || new.id
    from public.event_rsvps r where r.event_id = new.id and r.status in ('confirmed', 'waitlisted');
    perform public.audit('event.updated', new.id::text, null);
  end if;
  return null;
end $$;
drop trigger if exists events_after_change on public.events;
create trigger events_after_change after insert or update on public.events
  for each row execute function public.events_after_change();

-- Denormalised counters (members, followers) maintained server-side.
create or replace function public.association_counts()
returns trigger language plpgsql security definer set search_path = public as $$
declare _aid uuid := coalesce(new.association_id, old.association_id);
begin
  if tg_table_name = 'association_members' then
    update public.associations set member_count = (select count(*) from public.association_members where association_id = _aid and status = 'active') where id = _aid;
  else
    update public.associations set follower_count = (select count(*) from public.association_followers where association_id = _aid) where id = _aid;
  end if;
  return null;
end $$;
drop trigger if exists association_members_count on public.association_members;
create trigger association_members_count after insert or update or delete on public.association_members
  for each row execute function public.association_counts();
drop trigger if exists association_followers_count on public.association_followers;
create trigger association_followers_count after insert or delete on public.association_followers
  for each row execute function public.association_counts();
update public.associations a set member_count = (select count(*) from public.association_members m where m.association_id = a.id and m.status = 'active');

-- ======================================================= association functions
create or replace function public.verify_association(_id uuid, _decision text, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a public.associations;
begin
  if not public.has_role('admin') then
    raise exception 'Only administrators can verify associations' using errcode = '42501';
  end if;
  select * into a from public.associations where id = _id for update;
  if not found then raise exception 'Association not found' using errcode = 'P0002'; end if;
  if a.owner_id = auth.uid() or public.association_role(_id) is not null then
    raise exception 'You cannot verify an association you belong to' using errcode = '42501';
  end if;
  if _decision = 'approve' then
    update public.associations set status = 'approved', verified = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(_note), '') where id = _id;
    perform public.notify_user(a.owner_id, 'association_verified', 'Association verified', a.name || ' is now a verified association on Kita Melayu.', '/associations/' || _id, null);
  elsif _decision = 'reject' then
    if char_length(coalesce(trim(_note), '')) < 5 then raise exception 'Please include a short note' using errcode = '23514'; end if;
    update public.associations set status = 'rejected', verified = false, reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(_note) where id = _id;
    perform public.notify_user(a.owner_id, 'association_rejected', 'Association not verified', a.name || ': ' || trim(_note), '/associations/' || _id, null);
  elsif _decision = 'revoke' then
    if char_length(coalesce(trim(_note), '')) < 5 then raise exception 'Please include a short note' using errcode = '23514'; end if;
    update public.associations set status = 'pending', verified = false, reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(_note) where id = _id;
    perform public.notify_user(a.owner_id, 'association_rejected', 'Verification suspended', a.name || ': ' || trim(_note), '/associations/' || _id, null);
  else
    raise exception 'Unknown decision %', _decision using errcode = '22023';
  end if;
  perform public.audit('association.' || _decision, _id::text, jsonb_build_object('note', _note));
end $$;

create or replace function public.request_join_association(_aid uuid)
returns text language plpgsql security definer set search_path = public as $$
declare m public.association_members; a public.associations;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into a from public.associations where id = _aid;
  if not found or a.status <> 'approved' then raise exception 'This association is not accepting members' using errcode = '55000'; end if;
  select * into m from public.association_members where association_id = _aid and user_id = auth.uid();
  if found then return m.status; end if;
  insert into public.association_members (association_id, user_id) values (_aid, auth.uid());
  insert into public.notifications (user_id, kind, title, body, link)
  select m2.user_id, 'association_join_request', 'New membership request', a.name, '/associations/' || _aid || '/manage'
  from public.association_members m2 where m2.association_id = _aid and m2.status = 'active' and m2.role in ('owner', 'president', 'secretary');
  return 'pending';
end $$;

create or replace function public.review_association_member(_aid uuid, _user uuid, _approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.association_members; a public.associations;
begin
  if not public.can_manage_association(_aid) then raise exception 'Only association managers can review membership' using errcode = '42501'; end if;
  if _user = auth.uid() then raise exception 'You cannot approve your own membership' using errcode = '42501'; end if;
  select * into m from public.association_members where association_id = _aid and user_id = _user for update;
  if not found or m.status <> 'pending' then raise exception 'No pending request' using errcode = '55000'; end if;
  select * into a from public.associations where id = _aid;
  if _approve then
    update public.association_members set status = 'active', joined_at = now() where association_id = _aid and user_id = _user;
    perform public.notify_user(_user, 'association_membership_approved', 'Membership approved', 'Welcome to ' || a.name || '.', '/associations/' || _aid, null);
  else
    delete from public.association_members where association_id = _aid and user_id = _user;
    perform public.notify_user(_user, 'association_membership_declined', 'Membership request declined', a.name, '/associations/' || _aid, null);
  end if;
  perform public.audit(case when _approve then 'association.member_approved' else 'association.member_declined' end, _aid::text, jsonb_build_object('user', _user));
end $$;

create or replace function public.set_association_member_role(_aid uuid, _user uuid, _role text)
returns void language plpgsql security definer set search_path = public as $$
declare
  mine text := public.association_role(_aid);
  m public.association_members;
  senior text[] := array['owner', 'president', 'secretary'];
begin
  if not public.can_manage_association(_aid) then raise exception 'Only association managers can change roles' using errcode = '42501'; end if;
  if _user = auth.uid() then raise exception 'You cannot change your own role' using errcode = '42501'; end if;
  if _role not in ('owner', 'president', 'secretary', 'committee', 'organizer', 'member') then raise exception 'Unknown role' using errcode = '22023'; end if;
  select * into m from public.association_members where association_id = _aid and user_id = _user for update;
  if not found or m.status <> 'active' then raise exception 'That person is not an active member' using errcode = '55000'; end if;
  if (_role = any (senior) or m.role = any (senior)) and mine <> 'owner' then
    raise exception 'Only the association owner can assign or change owner, president and secretary roles' using errcode = '42501';
  end if;
  update public.association_members set role = _role where association_id = _aid and user_id = _user;
  perform public.notify_user(_user, 'association_role', 'Your association role changed',
    (select name from public.associations where id = _aid) || ': ' || initcap(_role), '/associations/' || _aid, null);
  perform public.audit('association.role_changed', _aid::text, jsonb_build_object('user', _user, 'from', m.role, 'to', _role));
end $$;

create or replace function public.remove_association_member(_aid uuid, _user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.association_members; mine text := public.association_role(_aid);
begin
  select * into m from public.association_members where association_id = _aid and user_id = _user for update;
  if not found then raise exception 'Not a member' using errcode = 'P0002'; end if;
  if _user = auth.uid() then
    if m.role = 'owner' and (select count(*) from public.association_members where association_id = _aid and role = 'owner' and status = 'active') = 1 then
      raise exception 'Transfer ownership before leaving' using errcode = '55000';
    end if;
  else
    if not public.can_manage_association(_aid) then raise exception 'Only association managers can remove members' using errcode = '42501'; end if;
    if m.role in ('owner', 'president', 'secretary') and mine <> 'owner' then
      raise exception 'Only the owner can remove senior officers' using errcode = '42501';
    end if;
    if m.role = 'owner' then raise exception 'Owners cannot be removed by others' using errcode = '42501'; end if;
  end if;
  delete from public.association_members where association_id = _aid and user_id = _user;
  perform public.audit('association.member_removed', _aid::text, jsonb_build_object('user', _user, 'self', _user = auth.uid()));
end $$;

-- A member's own consent to appear on the public committee list.
create or replace function public.set_committee_listing(_aid uuid, _visible boolean, _title text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.association_members set show_on_profile = _visible, public_title = nullif(left(trim(coalesce(_title, '')), 80), '')
  where association_id = _aid and user_id = auth.uid() and status = 'active';
  if not found then raise exception 'You are not an active member of this association' using errcode = '42501'; end if;
end $$;

create or replace function public.association_committee(_aid uuid)
returns table (full_name text, role text, public_title text)
language sql stable security definer set search_path = public as $$
  select p.full_name, m.role, m.public_title
  from public.association_members m join public.profiles p on p.id = m.user_id
  where m.association_id = _aid and m.status = 'active' and m.show_on_profile and m.role <> 'member'
    and (public.association_is_public(_aid) or public.association_role(_aid) is not null or public.is_staff())
  order by array_position(array['owner', 'president', 'secretary', 'organizer', 'committee'], m.role), p.full_name
$$;

create or replace function public.association_member_list(_aid uuid)
returns table (user_id uuid, full_name text, role text, status text, show_on_profile boolean, public_title text, requested_at timestamptz, joined_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.can_manage_association(_aid) or public.has_role('admin')) then
    raise exception 'Only association managers can view the member list' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.full_name, m.role, m.status, m.show_on_profile, m.public_title, m.requested_at, m.joined_at
    from public.association_members m left join public.profiles p on p.id = m.user_id
    where m.association_id = _aid
    order by m.status desc, array_position(array['owner', 'president', 'secretary', 'organizer', 'committee', 'member'], m.role), p.full_name;
end $$;

-- ============================================================= event functions
create or replace function public.review_event(_id uuid, _decision text, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; a public.associations;
begin
  if not public.is_staff() then raise exception 'Only moderators can approve events' using errcode = '42501'; end if;
  select * into e from public.events where id = _id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if e.created_by = auth.uid() or public.can_organize_association(e.association_id) then
    raise exception 'You cannot review an event for an association you organise' using errcode = '42501';
  end if;
  if e.status <> 'pending' then raise exception 'This event is no longer pending' using errcode = '55000'; end if;
  select * into a from public.associations where id = e.association_id;
  if _decision = 'approve' then
    update public.events set status = 'approved', published_at = now(), reviewed_by = auth.uid(), reviewed_at = now(), moderator_note = nullif(trim(_note), '') where id = _id;
    perform public.notify_user(e.created_by, 'event_approved', 'Event published', e.title || ' is now live.', '/events/' || _id, null);
    insert into public.notifications (user_id, kind, title, body, link)
    select f.user_id, 'association_new_event', 'New event from ' || a.name, e.title, '/events/' || _id
    from public.association_followers f where f.association_id = e.association_id and f.user_id is distinct from e.created_by;
  elsif _decision = 'reject' then
    if char_length(coalesce(trim(_note), '')) < 5 then raise exception 'Please include a short note' using errcode = '23514'; end if;
    update public.events set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), moderator_note = trim(_note) where id = _id;
    perform public.notify_user(e.created_by, 'event_rejected', 'Event not approved', e.title || ': ' || trim(_note), '/events/' || _id, null);
  else
    raise exception 'Unknown decision %', _decision using errcode = '22023';
  end if;
  perform public.audit('event.' || _decision, _id::text, jsonb_build_object('note', _note));
end $$;

create or replace function public.set_event_featured(_id uuid, _featured boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only moderators can feature events' using errcode = '42501'; end if;
  update public.events set featured = _featured where id = _id and status = 'approved';
  if not found then raise exception 'Only published events can be featured' using errcode = '55000'; end if;
  perform public.audit('event.featured', _id::text, jsonb_build_object('featured', _featured));
end $$;

create or replace function public.cancel_event(_id uuid, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = _id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if not (public.can_organize_association(e.association_id) or public.is_staff()) then
    raise exception 'Only the organising association or a moderator can cancel this event' using errcode = '42501';
  end if;
  if e.status not in ('pending', 'approved') then raise exception 'This event is already closed' using errcode = '55000'; end if;
  if char_length(coalesce(trim(_reason), '')) < 5 then raise exception 'Please give a reason' using errcode = '23514'; end if;
  update public.events set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(_reason), featured = false where id = _id;
  insert into public.notifications (user_id, kind, title, body, link)
  select r.user_id, 'event_cancelled', 'Event cancelled', e.title || ': ' || trim(_reason), '/events/' || _id
  from public.event_rsvps r where r.event_id = _id and r.status in ('confirmed', 'waitlisted');
  perform public.audit('event.cancelled', _id::text, jsonb_build_object('reason', _reason));
end $$;

create or replace function public.register_for_event(_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare e public.events; r public.event_rsvps; _status text;
begin
  if auth.uid() is null then raise exception 'Please sign in to register' using errcode = '42501'; end if;
  -- Row lock serialises concurrent registrations for this event (no overbooking).
  select * into e from public.events where id = _id for update;
  if not found or not public.can_view_event(_id) or e.status <> 'approved' then
    raise exception 'This event is not open for registration' using errcode = '55000';
  end if;
  if e.registration_mode <> 'rsvp' then raise exception 'This event does not use Kita registration' using errcode = '55000'; end if;
  if now() > coalesce(e.registration_deadline, e.starts_at) then raise exception 'Registration has closed' using errcode = '55000'; end if;

  select * into r from public.event_rsvps where event_id = _id and user_id = auth.uid() for update;
  if found and r.status in ('confirmed', 'waitlisted') then return 'already_' || r.status; end if;

  _status := case when e.capacity is null or e.confirmed_count < e.capacity then 'confirmed' else 'waitlisted' end;
  insert into public.event_rsvps (event_id, user_id, status, ticket_code, registered_at, cancelled_at, checked_in_at, checked_in_by)
  values (_id, auth.uid(), _status, case when _status = 'confirmed' then public.new_ticket_code() end, now(), null, null, null)
  on conflict (event_id, user_id) do update set status = excluded.status, ticket_code = excluded.ticket_code,
    registered_at = excluded.registered_at, cancelled_at = null, checked_in_at = null, checked_in_by = null;

  if _status = 'confirmed' then
    update public.events set confirmed_count = confirmed_count + 1 where id = _id;
    perform public.notify_user(auth.uid(), 'event_registered', 'Registration confirmed', e.title || ' — your ticket is ready.', '/events/' || _id || '/ticket', null);
  else
    update public.events set waitlist_count = waitlist_count + 1 where id = _id;
    perform public.notify_user(auth.uid(), 'event_waitlisted', 'Added to the waiting list', e.title || ' is full. We will notify you if a place opens.', '/events/' || _id, null);
  end if;
  return _status;
end $$;

create or replace function public.cancel_event_registration(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; r public.event_rsvps; nxt public.event_rsvps;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into e from public.events where id = _id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  select * into r from public.event_rsvps where event_id = _id and user_id = auth.uid() for update;
  if not found or r.status not in ('confirmed', 'waitlisted') then raise exception 'You are not registered for this event' using errcode = '55000'; end if;
  if r.checked_in_at is not null then raise exception 'You have already checked in to this event' using errcode = '55000'; end if;

  update public.event_rsvps set status = 'cancelled', cancelled_at = now(), ticket_code = null where event_id = _id and user_id = auth.uid();
  perform public.notify_user(auth.uid(), 'event_registration_cancelled', 'Registration cancelled', e.title, '/events/' || _id, null);

  if r.status = 'waitlisted' then
    update public.events set waitlist_count = greatest(waitlist_count - 1, 0) where id = _id;
    return;
  end if;
  update public.events set confirmed_count = greatest(confirmed_count - 1, 0) where id = _id;

  -- Promote the earliest waiting-list registration into the freed place.
  if e.status = 'approved' and e.starts_at > now() then
    select * into nxt from public.event_rsvps where event_id = _id and status = 'waitlisted' order by registered_at limit 1 for update;
    if found then
      update public.event_rsvps set status = 'confirmed', ticket_code = public.new_ticket_code() where event_id = _id and user_id = nxt.user_id;
      update public.events set confirmed_count = confirmed_count + 1, waitlist_count = greatest(waitlist_count - 1, 0) where id = _id;
      perform public.notify_user(nxt.user_id, 'event_waitlist_promoted', 'A place has opened for you', e.title || ' — your registration is confirmed and your ticket is ready.', '/events/' || _id || '/ticket', null);
    end if;
  end if;
end $$;

create or replace function public.check_in_ticket(_event uuid, _code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.events; r public.event_rsvps; _norm text := upper(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  select * into e from public.events where id = _event;
  if not found or not public.can_organize_association(e.association_id) then
    raise exception 'Only organisers of this event can check in attendees' using errcode = '42501';
  end if;
  if e.status <> 'approved' then raise exception 'This event is not active' using errcode = '55000'; end if;
  select * into r from public.event_rsvps where event_id = _event and ticket_code = _norm for update;
  if not found then raise exception 'Ticket not valid for this event' using errcode = 'P0002'; end if;
  if r.user_id = auth.uid() then raise exception 'You cannot check yourself in' using errcode = '42501'; end if;
  if r.status <> 'confirmed' then raise exception 'This ticket is not confirmed' using errcode = '55000'; end if;
  if r.checked_in_at is not null then
    return jsonb_build_object('result', 'already_checked_in', 'checked_in_at', r.checked_in_at,
      'name', (select full_name from public.profiles where id = r.user_id));
  end if;
  update public.event_rsvps set checked_in_at = now(), checked_in_by = auth.uid() where event_id = _event and user_id = r.user_id;
  return jsonb_build_object('result', 'checked_in', 'checked_in_at', now(), 'name', (select full_name from public.profiles where id = r.user_id));
end $$;

create or replace function public.set_attendee_check_in(_event uuid, _user uuid, _checked_in boolean)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; r public.event_rsvps;
begin
  select * into e from public.events where id = _event;
  if not found or not public.can_organize_association(e.association_id) then
    raise exception 'Only organisers of this event can record attendance' using errcode = '42501';
  end if;
  if _user = auth.uid() then raise exception 'You cannot check yourself in' using errcode = '42501'; end if;
  select * into r from public.event_rsvps where event_id = _event and user_id = _user for update;
  if not found or r.status <> 'confirmed' then raise exception 'No confirmed registration for this attendee' using errcode = '55000'; end if;
  if _checked_in and r.checked_in_at is not null then raise exception 'Already checked in' using errcode = '55000'; end if;
  update public.event_rsvps set checked_in_at = case when _checked_in then now() end, checked_in_by = case when _checked_in then auth.uid() end
  where event_id = _event and user_id = _user;
  perform public.audit(case when _checked_in then 'event.manual_check_in' else 'event.check_in_undone' end, _event::text, jsonb_build_object('user', _user));
end $$;

create or replace function public.event_attendees(_event uuid)
returns table (user_id uuid, full_name text, status text, registered_at timestamptz, checked_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.can_organize_event(_event) or public.is_staff()) then
    raise exception 'Only organisers can view attendees' using errcode = '42501';
  end if;
  return query
    select r.user_id, coalesce(p.full_name, 'Member'), r.status, r.registered_at, r.checked_in_at
    from public.event_rsvps r left join public.profiles p on p.id = r.user_id
    where r.event_id = _event and r.status <> 'cancelled'
    order by r.status, r.registered_at;
end $$;

-- Reminders 24 hours before start. Idempotent: each event is reminded once.
create or replace function public.send_event_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; e record;
begin
  for e in
    select id, title, starts_at from public.events
    where status = 'approved' and reminder_sent_at is null and starts_at > now() and starts_at <= now() + interval '24 hours'
    for update skip locked
  loop
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'event_reminder', 'Event reminder', e.title || ' begins ' ||
      to_char(e.starts_at at time zone 'Asia/Colombo', 'Dy DD Mon, HH12:MI AM') || ' (Sri Lanka time).', '/events/' || e.id || '/ticket'
    from public.event_rsvps r where r.event_id = e.id and r.status = 'confirmed';
    update public.events set reminder_sent_at = now() where id = e.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ====================================================================== RLS
alter table public.association_members enable row level security;
alter table public.association_followers enable row level security;
alter table public.association_announcements enable row level security;
alter table public.association_gallery enable row level security;
alter table public.event_bookmarks enable row level security;
alter table public.event_gallery enable row level security;

drop policy if exists "associations public" on public.associations;
drop policy if exists "associations owner" on public.associations;
create policy "associations read" on public.associations for select
  using (status = 'approved' or owner_id = auth.uid() or public.association_role(id) is not null or public.has_role('admin'));
create policy "associations register" on public.associations for insert to authenticated
  with check (owner_id = auth.uid());
create policy "associations managers update" on public.associations for update to authenticated
  using (public.can_manage_association(id)) with check (public.can_manage_association(id));

create policy "association members self read" on public.association_members for select to authenticated
  using (user_id = auth.uid() or public.can_manage_association(association_id));

create policy "followers own" on public.association_followers for select to authenticated using (user_id = auth.uid());
create policy "followers follow" on public.association_followers for insert to authenticated
  with check (user_id = auth.uid() and public.association_is_public(association_id));
create policy "followers unfollow" on public.association_followers for delete to authenticated using (user_id = auth.uid());

create policy "announcements read" on public.association_announcements for select using (
  (public.association_is_public(association_id) and not members_only)
  or public.association_role(association_id) is not null
);
create policy "announcements post" on public.association_announcements for insert to authenticated
  with check (author_id = auth.uid() and public.can_manage_association(association_id) and public.association_is_public(association_id));
create policy "announcements delete" on public.association_announcements for delete to authenticated
  using (public.can_manage_association(association_id));

create policy "association gallery read" on public.association_gallery for select
  using (public.association_is_public(association_id) or public.can_manage_association(association_id));
create policy "association gallery add" on public.association_gallery for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_manage_association(association_id));
create policy "association gallery delete" on public.association_gallery for delete to authenticated
  using (public.can_manage_association(association_id));

drop policy if exists "events public" on public.events;
drop policy if exists "events verified orgs create" on public.events;
create policy "events read" on public.events for select using (
  ((status = 'approved' or (status = 'cancelled' and published_at is not null)) and (visibility = 'public' or auth.uid() is not null))
  or public.can_organize_association(association_id)
  or public.is_staff()
);
create policy "events organisers create" on public.events for insert to authenticated
  with check (created_by = auth.uid() and public.can_organize_association(association_id) and public.association_is_public(association_id));
create policy "events organisers update" on public.events for update to authenticated
  using (public.can_organize_association(association_id)) with check (public.can_organize_association(association_id));

-- Registrations: read own or as organiser; all writes go through functions.
drop policy if exists "rsvp own" on public.event_rsvps;
create policy "registrations read" on public.event_rsvps for select to authenticated
  using (user_id = auth.uid() or public.can_organize_event(event_id) or public.is_staff());

create policy "bookmarks own read" on public.event_bookmarks for select to authenticated using (user_id = auth.uid());
create policy "bookmarks add" on public.event_bookmarks for insert to authenticated
  with check (user_id = auth.uid() and public.can_view_event(event_id));
create policy "bookmarks remove" on public.event_bookmarks for delete to authenticated using (user_id = auth.uid());

create policy "event gallery read" on public.event_gallery for select using (public.can_view_event(event_id));
create policy "event gallery add" on public.event_gallery for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_organize_event(event_id));
create policy "event gallery delete" on public.event_gallery for delete to authenticated using (public.can_organize_event(event_id));

-- =================================================================== grants
revoke all on public.association_members, public.association_followers, public.association_announcements,
  public.association_gallery, public.event_bookmarks, public.event_gallery, public.event_rsvps from anon, authenticated;
grant select, insert, update on public.associations to authenticated;
revoke delete on public.associations, public.events from authenticated;
grant select on public.associations, public.events to anon;
grant select, insert, update on public.events to authenticated;
grant select on public.event_rsvps, public.association_members to authenticated;
grant select, insert, delete on public.association_followers, public.event_bookmarks to authenticated;
grant select, insert, delete on public.association_announcements, public.association_gallery, public.event_gallery to authenticated;
grant select on public.association_announcements, public.association_gallery, public.event_gallery to anon;

-- Internal helpers.
revoke all on function public.audit(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.new_ticket_code() from public, anon, authenticated;
-- Member-facing functions (each checks authorisation itself).
do $$
declare f text;
begin
  foreach f in array array[
    'public.verify_association(uuid, text, text)', 'public.request_join_association(uuid)',
    'public.review_association_member(uuid, uuid, boolean)', 'public.set_association_member_role(uuid, uuid, text)',
    'public.remove_association_member(uuid, uuid)', 'public.set_committee_listing(uuid, boolean, text)',
    'public.association_member_list(uuid)', 'public.review_event(uuid, text, text)', 'public.set_event_featured(uuid, boolean)',
    'public.cancel_event(uuid, text)', 'public.register_for_event(uuid)', 'public.cancel_event_registration(uuid)',
    'public.check_in_ticket(uuid, text)', 'public.set_attendee_check_in(uuid, uuid, boolean)', 'public.event_attendees(uuid)',
    'public.send_event_reminders()']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.association_committee(uuid) to anon, authenticated;

-- ================================================================== storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-media', 'community-media', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false;

-- Paths: associations/<association-id>/<file> and events/<event-id>/<file>.
create policy "community media upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'community-media' and (
    ((storage.foldername(name))[1] = 'associations' and public.can_manage_association(public.try_uuid((storage.foldername(name))[2])))
    or ((storage.foldername(name))[1] = 'events' and public.can_organize_event(public.try_uuid((storage.foldername(name))[2])))
  )
);
create policy "community media delete" on storage.objects for delete to authenticated using (
  bucket_id = 'community-media' and (
    ((storage.foldername(name))[1] = 'associations' and public.can_manage_association(public.try_uuid((storage.foldername(name))[2])))
    or ((storage.foldername(name))[1] = 'events' and public.can_organize_event(public.try_uuid((storage.foldername(name))[2])))
  )
);
create policy "community media read" on storage.objects for select using (
  bucket_id = 'community-media' and (
    ((storage.foldername(name))[1] = 'associations' and (
      public.association_is_public(public.try_uuid((storage.foldername(name))[2]))
      or public.can_manage_association(public.try_uuid((storage.foldername(name))[2]))
      or public.has_role('admin')))
    or ((storage.foldername(name))[1] = 'events' and public.can_view_event(public.try_uuid((storage.foldername(name))[2])))
  )
);

-- ============================================================ reminder schedule
-- Uses pg_cron when it is enabled (Dashboard → Database → Extensions → pg_cron).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kita-event-reminders', '*/15 * * * *', 'select public.send_event_reminders()');
  end if;
end $$;

notify pgrst, 'reload schema';
