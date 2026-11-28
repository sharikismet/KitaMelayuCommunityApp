-- Kita Melayu — Phase 2: Kita Janazah
-- Incremental migration. Apply after 0001 and 0002. Does not modify earlier files.
--
-- Security model
--   * Guests and members read only APPROVED announcements (RLS).
--   * Family contact details live in a separate private table (never readable by guests).
--   * Photographs live in a private bucket; downloadable only once a moderator approves them.
--   * Review, correction and cancellation happen only through SECURITY DEFINER functions
--     that check roles, forbid self-approval, notify people and write an audit trail.

-- ============================================================ announcements
alter table public.janazah_announcements
  add column if not exists age int,
  add column if not exists residential_area text,
  add column if not exists family_details text,
  add column if not exists prayer_date date,
  add column if not exists prayer_note text,
  add column if not exists prayer_status text not null default 'tba',
  add column if not exists mosque_location text,
  add column if not exists burial_date date,
  add column if not exists burial_note text,
  add column if not exists burial_status text not null default 'tba',
  add column if not exists cemetery_location text,
  add column if not exists additional_info text,
  add column if not exists family_consent boolean not null default false,
  add column if not exists photo_consent boolean not null default false,
  add column if not exists changes_requested boolean not null default false,
  add column if not exists moderator_note text,
  add column if not exists verified_role public.app_role,
  add column if not exists published_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.janazah_announcements
  add constraint janazah_age_range check (age is null or age between 0 and 130) not valid,
  add constraint janazah_name_len check (char_length(deceased_name) between 2 and 150) not valid,
  add constraint janazah_area_len check (residential_area is null or char_length(residential_area) <= 120) not valid,
  add constraint janazah_family_len check (family_details is null or char_length(family_details) <= 1500) not valid,
  add constraint janazah_info_len check (additional_info is null or char_length(additional_info) <= 2000) not valid,
  add constraint janazah_notes_len check (coalesce(char_length(prayer_note), 0) <= 200 and coalesce(char_length(burial_note), 0) <= 200) not valid,
  add constraint janazah_locations_len check (coalesce(char_length(mosque_location), 0) <= 300 and coalesce(char_length(cemetery_location), 0) <= 300) not valid,
  add constraint janazah_prayer_status check (prayer_status in ('confirmed', 'tentative', 'tba')) not valid,
  add constraint janazah_burial_status check (burial_status in ('confirmed', 'tentative', 'tba')) not valid;

create index if not exists janazah_public_feed_idx on public.janazah_announcements (date_of_death desc) where status = 'approved';
create index if not exists janazah_name_idx on public.janazah_announcements (lower(deceased_name));
create index if not exists janazah_submitter_idx on public.janazah_announcements (submitted_by, created_at desc);

-- ============================================== private family contact details
create table if not exists public.janazah_contacts (
  announcement_id uuid primary key references public.janazah_announcements (id) on delete cascade,
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+?[0-9 ()-]{7,20}$'),
  visibility text not null default 'members' check (visibility in ('members', 'staff'))
);

-- Move any existing contact values out of the public table, then drop the column.
insert into public.janazah_contacts (announcement_id, contact_name, contact_phone, visibility)
select id,
       case when family_contact ~ '^\+?[0-9 ()-]{7,20}$' then null else left(family_contact, 120) end,
       case when family_contact ~ '^\+?[0-9 ()-]{7,20}$' then family_contact else null end,
       'staff'
from public.janazah_announcements
where coalesce(trim(family_contact), '') <> ''
on conflict (announcement_id) do nothing;
alter table public.janazah_announcements drop column if exists family_contact;

-- ===================================================== corrections & revisions
create table if not exists public.janazah_corrections (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.janazah_announcements (id) on delete cascade,
  requested_by uuid references auth.users (id) on delete set null,
  kind text not null default 'correction' check (kind in ('correction', 'cancellation')),
  changes jsonb not null default '{}'::jsonb,
  reason text not null check (char_length(reason) between 5 and 1000),
  status public.review_status not null default 'pending',
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create index if not exists janazah_corrections_pending_idx on public.janazah_corrections (status, created_at);

create table if not exists public.janazah_revisions (
  id bigint generated always as identity primary key,
  announcement_id uuid not null references public.janazah_announcements (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  note text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists janazah_revisions_idx on public.janazah_revisions (announcement_id, created_at);

-- ====================================================== condolences and duas
create table if not exists public.janazah_condolences (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.janazah_announcements (id) on delete cascade,
  author_id uuid references auth.users (id) on delete cascade,
  author_name text not null default 'Member',
  kind text not null default 'condolence' check (kind in ('condolence', 'dua')),
  message text check (message is null or char_length(message) between 1 and 1000),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  check (kind = 'dua' or message is not null)
);
create index if not exists janazah_condolences_idx on public.janazah_condolences (announcement_id, created_at desc);
create unique index if not exists janazah_one_dua_per_member on public.janazah_condolences (announcement_id, author_id) where kind = 'dua';

-- ================================================ alerts and in-app notifications
create table if not exists public.janazah_alerts (
  user_id uuid not null references auth.users (id) on delete cascade,
  district text not null check (district in (
    'ALL', 'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
    'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
    'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya')),
  created_at timestamptz not null default now(),
  primary key (user_id, district)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  announcement_id uuid references public.janazah_announcements (id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- ================================================================== helpers
create or replace function public.can_moderate_janazah()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() or public.has_role('verified_rep')
$$;

create or replace function public.top_role()
returns public.app_role language sql stable security definer set search_path = public as $$
  select case
    when public.has_role('admin') then 'admin'::public.app_role
    when public.has_role('moderator') then 'moderator'::public.app_role
    when public.has_role('verified_rep') then 'verified_rep'::public.app_role
    else 'member'::public.app_role end
$$;

create or replace function public.notify_user(_user uuid, _kind text, _title text, _body text, _link text, _announcement uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, link, announcement_id)
  select _user, _kind, _title, _body, _link, _announcement where _user is not null
$$;

create or replace function public.notify_janazah_moderators(_announcement uuid, _title text, _body text, _except uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, link, announcement_id)
  select distinct r.user_id, 'janazah_moderation', _title, _body, '/janazah/moderation', _announcement
  from public.user_roles r
  where r.role in ('verified_rep', 'moderator', 'admin') and r.user_id is distinct from _except
$$;

create or replace function public.janazah_log(_id uuid, _action text, _note text, _before jsonb, _after jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.janazah_revisions (announcement_id, actor_id, action, note, before, after)
  values (_id, auth.uid(), _action, _note, _before, _after);
  insert into public.audit_logs (actor_id, action, target, meta)
  values (auth.uid(), 'janazah.' || _action, _id::text, jsonb_build_object('note', _note));
end $$;

-- ============================================================ write guards
-- Direct writes by members (role "authenticated") are limited to their own
-- pending submissions. Trusted functions run as the table owner and bypass this.
create or replace function public.janazah_guard()
returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.submitted_by := auth.uid();
    new.status := 'pending';
    new.created_at := now();
  else
    if old.status <> 'pending' then
      raise exception 'Published announcements can only be changed through a correction request' using errcode = '42501';
    end if;
    new.id := old.id;
    new.submitted_by := old.submitted_by;
    new.status := old.status;
    new.created_at := old.created_at;
  end if;
  new.reviewed_by := case when tg_op = 'UPDATE' then old.reviewed_by end;
  new.reviewed_at := case when tg_op = 'UPDATE' then old.reviewed_at end;
  new.moderator_note := case when tg_op = 'UPDATE' then old.moderator_note end;
  new.photo_approved := false;
  new.verified_role := null;
  new.published_at := null;
  new.cancelled_at := null;
  new.cancel_reason := null;
  new.changes_requested := false; -- an edit is a resubmission
  if not new.family_consent then
    raise exception 'Confirmation of family consent is required' using errcode = '23514';
  end if;
  if new.date_of_death > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'The date of death cannot be in the future' using errcode = '23514';
  end if;
  if new.photo_path is not null and not new.photo_consent then
    raise exception 'A photograph requires confirmation of family approval' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- The generic status guard from 0002 is superseded by janazah_guard for this table.
drop trigger if exists janazah_protect on public.janazah_announcements;
drop trigger if exists janazah_guard on public.janazah_announcements;
create trigger janazah_guard before insert or update on public.janazah_announcements
  for each row execute function public.janazah_guard();

-- Audit + notifications for member-originated changes.
create or replace function public.janazah_after_member_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.janazah_log(new.id, 'submitted', null, null, to_jsonb(new));
    perform public.notify_janazah_moderators(new.id, 'New Janazah submission', new.deceased_name || ' · ' || new.district, new.submitted_by);
  elsif auth.uid() = new.submitted_by and old.status = 'pending' and new.status = 'pending'
        and new.reviewed_at is not distinct from old.reviewed_at and not new.changes_requested then
    perform public.janazah_log(new.id, 'edited', null, to_jsonb(old), to_jsonb(new));
    if old.changes_requested then
      perform public.notify_janazah_moderators(new.id, 'Janazah submission resubmitted', new.deceased_name || ' · ' || new.district, new.submitted_by);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists janazah_after_member_change on public.janazah_announcements;
create trigger janazah_after_member_change after insert or update on public.janazah_announcements
  for each row execute function public.janazah_after_member_change();

-- Condolences: author is always the caller; display name snapshotted from the profile.
create or replace function public.janazah_condolence_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.author_name := coalesce((select full_name from public.profiles where id = auth.uid()), 'Member');
    new.hidden := false;
    new.created_at := now();
  else
    if not public.can_moderate_janazah() then
      raise exception 'Only moderators can change condolences' using errcode = '42501';
    end if;
    new.message := old.message;
    new.author_id := old.author_id;
    new.author_name := old.author_name;
    new.kind := old.kind;
  end if;
  return new;
end $$;
drop trigger if exists janazah_condolence_guard on public.janazah_condolences;
create trigger janazah_condolence_guard before insert or update on public.janazah_condolences
  for each row execute function public.janazah_condolence_guard();

create or replace function public.janazah_condolence_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if new.kind = 'condolence' then
    select id, submitted_by, deceased_name into a from public.janazah_announcements where id = new.announcement_id;
    if a.submitted_by is distinct from new.author_id then
      perform public.notify_user(a.submitted_by, 'janazah_condolence', 'New condolence for ' || a.deceased_name,
        new.author_name || ': ' || left(new.message, 140), '/janazah/' || a.id, a.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists janazah_condolence_notify on public.janazah_condolences;
create trigger janazah_condolence_notify after insert on public.janazah_condolences
  for each row execute function public.janazah_condolence_notify();

-- ======================================================== trusted functions
create or replace function public.janazah_apply_changes(_id uuid, _c jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r public.janazah_announcements;
begin
  r := jsonb_populate_record(null::public.janazah_announcements, _c);
  update public.janazah_announcements a set
    deceased_name     = case when _c ? 'deceased_name' then r.deceased_name else a.deceased_name end,
    age               = case when _c ? 'age' then r.age else a.age end,
    residential_area  = case when _c ? 'residential_area' then r.residential_area else a.residential_area end,
    district          = case when _c ? 'district' then r.district else a.district end,
    date_of_death     = case when _c ? 'date_of_death' then r.date_of_death else a.date_of_death end,
    family_details    = case when _c ? 'family_details' then r.family_details else a.family_details end,
    prayer_date       = case when _c ? 'prayer_date' then r.prayer_date else a.prayer_date end,
    prayer_time       = case when _c ? 'prayer_time' then r.prayer_time else a.prayer_time end,
    prayer_note       = case when _c ? 'prayer_note' then r.prayer_note else a.prayer_note end,
    prayer_status     = case when _c ? 'prayer_status' then r.prayer_status else a.prayer_status end,
    mosque            = case when _c ? 'mosque' then r.mosque else a.mosque end,
    mosque_location   = case when _c ? 'mosque_location' then r.mosque_location else a.mosque_location end,
    burial_date       = case when _c ? 'burial_date' then r.burial_date else a.burial_date end,
    burial_time       = case when _c ? 'burial_time' then r.burial_time else a.burial_time end,
    burial_note       = case when _c ? 'burial_note' then r.burial_note else a.burial_note end,
    burial_status     = case when _c ? 'burial_status' then r.burial_status else a.burial_status end,
    cemetery          = case when _c ? 'cemetery' then r.cemetery else a.cemetery end,
    cemetery_location = case when _c ? 'cemetery_location' then r.cemetery_location else a.cemetery_location end,
    additional_info   = case when _c ? 'additional_info' then r.additional_info else a.additional_info end,
    photo_path        = case when _c ? 'photo_path' then r.photo_path else a.photo_path end,
    photo_consent     = case when _c ? 'photo_path' then r.photo_path is not null else a.photo_consent end,
    -- A photograph submitted through a correction is approved by the reviewer applying it.
    photo_approved    = case when _c ? 'photo_path' then r.photo_path is not null else a.photo_approved end
  where a.id = _id;
  if _c ? 'contact_name' or _c ? 'contact_phone' or _c ? 'contact_visibility' then
    insert into public.janazah_contacts as k (announcement_id, contact_name, contact_phone, visibility)
    values (_id, nullif(_c ->> 'contact_name', ''), nullif(_c ->> 'contact_phone', ''), coalesce(_c ->> 'contact_visibility', 'members'))
    on conflict (announcement_id) do update set
      contact_name = case when _c ? 'contact_name' then excluded.contact_name else k.contact_name end,
      contact_phone = case when _c ? 'contact_phone' then excluded.contact_phone else k.contact_phone end,
      visibility = case when _c ? 'contact_visibility' then excluded.visibility else k.visibility end;
  end if;
end $$;

create or replace function public.review_janazah(_id uuid, _decision text, _note text default null, _approve_photo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare a public.janazah_announcements;
begin
  if not public.can_moderate_janazah() then
    raise exception 'Only moderators and verified representatives can review announcements' using errcode = '42501';
  end if;
  select * into a from public.janazah_announcements where id = _id for update;
  if not found then raise exception 'Announcement not found' using errcode = 'P0002'; end if;
  if a.submitted_by = auth.uid() then
    raise exception 'You cannot review your own submission' using errcode = '42501';
  end if;
  if a.status <> 'pending' then raise exception 'This announcement is no longer pending' using errcode = '55000'; end if;
  if _decision in ('reject', 'request_changes') and char_length(coalesce(trim(_note), '')) < 5 then
    raise exception 'Please include a short note for the family' using errcode = '23514';
  end if;

  if _decision = 'approve' then
    update public.janazah_announcements set
      status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), published_at = now(),
      verified_role = public.top_role(), changes_requested = false, moderator_note = nullif(trim(_note), ''),
      photo_approved = (_approve_photo and photo_path is not null and photo_consent)
    where id = _id;
    perform public.janazah_log(_id, 'approved', _note, null, jsonb_build_object('photo_approved', _approve_photo and a.photo_path is not null));
    perform public.notify_user(a.submitted_by, 'janazah_approved', 'Announcement published',
      'Your announcement for ' || a.deceased_name || ' has been verified and published.', '/janazah/' || _id, _id);
    insert into public.notifications (user_id, kind, title, body, link, announcement_id)
    select distinct s.user_id, 'janazah_published', 'Janazah · ' || a.deceased_name,
           concat_ws(' · ', a.district, a.mosque), '/janazah/' || _id, _id
    from public.janazah_alerts s
    where (s.district = a.district or s.district = 'ALL') and s.user_id is distinct from a.submitted_by;
  elsif _decision = 'reject' then
    update public.janazah_announcements set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      moderator_note = trim(_note), changes_requested = false where id = _id;
    perform public.janazah_log(_id, 'rejected', _note, null, null);
    perform public.notify_user(a.submitted_by, 'janazah_rejected', 'Announcement not published',
      'Your announcement for ' || a.deceased_name || ' was not approved: ' || trim(_note), '/janazah/mine', _id);
  elsif _decision = 'request_changes' then
    update public.janazah_announcements set changes_requested = true, reviewed_by = auth.uid(), reviewed_at = now(),
      moderator_note = trim(_note) where id = _id;
    perform public.janazah_log(_id, 'changes_requested', _note, null, null);
    perform public.notify_user(a.submitted_by, 'janazah_changes', 'Corrections requested',
      'Please review your announcement for ' || a.deceased_name || ': ' || trim(_note), '/janazah/' || _id || '/edit', _id);
  else
    raise exception 'Unknown decision %', _decision using errcode = '22023';
  end if;
end $$;

create or replace function public.request_janazah_correction(_id uuid, _changes jsonb, _reason text)
returns text language plpgsql security definer set search_path = public as $$
declare
  a public.janazah_announcements;
  allowed text[] := array['deceased_name', 'age', 'residential_area', 'district', 'date_of_death', 'family_details',
    'prayer_date', 'prayer_time', 'prayer_note', 'prayer_status', 'mosque', 'mosque_location', 'burial_date', 'burial_time',
    'burial_note', 'burial_status', 'cemetery', 'cemetery_location', 'additional_info', 'photo_path',
    'contact_name', 'contact_phone', 'contact_visibility'];
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if _changes is null or jsonb_typeof(_changes) <> 'object' or _changes = '{}'::jsonb then
    raise exception 'No changes were provided' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(_changes) k where k <> all (allowed)) then
    raise exception 'One or more fields cannot be corrected' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(_reason), '')) < 5 then
    raise exception 'Please describe the correction' using errcode = '23514';
  end if;
  if _changes ? 'photo_path' and _changes ->> 'photo_path' is not null
     and split_part(_changes ->> 'photo_path', '/', 1) <> auth.uid()::text then
    raise exception 'Photographs must be uploaded by the person requesting the correction' using errcode = '42501';
  end if;
  select * into a from public.janazah_announcements where id = _id for update;
  if not found or a.status <> 'approved' then
    raise exception 'Only published announcements can be corrected' using errcode = '55000';
  end if;

  -- Moderators correcting someone else's announcement apply immediately (audited).
  if public.can_moderate_janazah() and a.submitted_by is distinct from auth.uid() then
    perform public.janazah_apply_changes(_id, _changes);
    insert into public.janazah_corrections (announcement_id, requested_by, changes, reason, status, reviewed_by, reviewed_at)
    values (_id, auth.uid(), _changes, trim(_reason), 'approved', auth.uid(), now());
    perform public.janazah_log(_id, 'corrected', _reason, to_jsonb(a), _changes);
    perform public.notify_user(a.submitted_by, 'janazah_corrected', 'Announcement updated',
      'A moderator corrected the announcement for ' || a.deceased_name || ': ' || trim(_reason), '/janazah/' || _id, _id);
    return 'applied';
  end if;
  if a.submitted_by is distinct from auth.uid() then
    raise exception 'Only the submitting family member or a moderator can correct this announcement' using errcode = '42501';
  end if;
  insert into public.janazah_corrections (announcement_id, requested_by, changes, reason)
  values (_id, auth.uid(), _changes, trim(_reason));
  perform public.janazah_log(_id, 'correction_requested', _reason, null, _changes);
  perform public.notify_janazah_moderators(_id, 'Correction requested', a.deceased_name || ': ' || left(trim(_reason), 120), auth.uid());
  return 'requested';
end $$;

create or replace function public.cancel_janazah(_id uuid, _reason text)
returns text language plpgsql security definer set search_path = public as $$
declare a public.janazah_announcements;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if char_length(coalesce(trim(_reason), '')) < 5 then
    raise exception 'Please give a reason' using errcode = '23514';
  end if;
  select * into a from public.janazah_announcements where id = _id for update;
  if not found then raise exception 'Announcement not found' using errcode = 'P0002'; end if;
  if a.status in ('cancelled', 'rejected') then raise exception 'This announcement is already closed' using errcode = '55000'; end if;

  if a.status = 'pending' and a.submitted_by = auth.uid() then
    update public.janazah_announcements set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(_reason) where id = _id;
    perform public.janazah_log(_id, 'withdrawn', _reason, null, null);
    return 'cancelled';
  end if;
  if public.can_moderate_janazah() then
    update public.janazah_announcements set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(_reason) where id = _id;
    perform public.janazah_log(_id, 'cancelled', _reason, null, null);
    if a.submitted_by is distinct from auth.uid() then
      perform public.notify_user(a.submitted_by, 'janazah_cancelled', 'Announcement withdrawn',
        'The announcement for ' || a.deceased_name || ' was withdrawn: ' || trim(_reason), '/janazah/mine', _id);
    end if;
    return 'cancelled';
  end if;
  if a.status = 'approved' and a.submitted_by = auth.uid() then
    insert into public.janazah_corrections (announcement_id, requested_by, kind, reason) values (_id, auth.uid(), 'cancellation', trim(_reason));
    perform public.janazah_log(_id, 'cancellation_requested', _reason, null, null);
    perform public.notify_janazah_moderators(_id, 'Cancellation requested', a.deceased_name || ': ' || left(trim(_reason), 120), auth.uid());
    return 'requested';
  end if;
  raise exception 'You are not authorised to cancel this announcement' using errcode = '42501';
end $$;

create or replace function public.review_janazah_correction(_correction uuid, _approve boolean, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.janazah_corrections;
  a public.janazah_announcements;
begin
  if not public.can_moderate_janazah() then
    raise exception 'Only moderators and verified representatives can review corrections' using errcode = '42501';
  end if;
  select * into c from public.janazah_corrections where id = _correction for update;
  if not found or c.status <> 'pending' then raise exception 'This request is no longer pending' using errcode = '55000'; end if;
  if c.requested_by = auth.uid() then raise exception 'You cannot review your own request' using errcode = '42501'; end if;
  select * into a from public.janazah_announcements where id = c.announcement_id for update;
  if not _approve and char_length(coalesce(trim(_note), '')) < 5 then
    raise exception 'Please include a short note explaining the decision' using errcode = '23514';
  end if;

  update public.janazah_corrections set status = case when _approve then 'approved'::public.review_status else 'rejected'::public.review_status end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(_note), '') where id = _correction;

  if _approve and c.kind = 'cancellation' then
    if a.status <> 'cancelled' then
      update public.janazah_announcements set status = 'cancelled', cancelled_at = now(), cancel_reason = c.reason where id = a.id;
    end if;
    perform public.janazah_log(a.id, 'cancelled', c.reason, null, null);
  elsif _approve then
    if a.status <> 'approved' then raise exception 'The announcement is no longer published' using errcode = '55000'; end if;
    perform public.janazah_apply_changes(a.id, c.changes);
    perform public.janazah_log(a.id, 'correction_approved', coalesce(_note, c.reason), to_jsonb(a), c.changes);
  else
    perform public.janazah_log(a.id, case when c.kind = 'cancellation' then 'cancellation_rejected' else 'correction_rejected' end, _note, null, c.changes);
  end if;

  perform public.notify_user(c.requested_by,
    case when _approve then 'janazah_correction_approved' else 'janazah_correction_rejected' end,
    case when c.kind = 'cancellation' then (case when _approve then 'Announcement withdrawn' else 'Cancellation not approved' end)
         else (case when _approve then 'Correction published' else 'Correction not approved' end) end,
    concat_ws(': ', a.deceased_name, nullif(trim(_note), '')), '/janazah/' || a.id, a.id);
end $$;

create or replace function public.mark_notifications_read(_ids uuid[] default null)
returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (_ids is null or id = any (_ids))
$$;

-- ===================================================================== RLS
alter table public.janazah_contacts enable row level security;
alter table public.janazah_corrections enable row level security;
alter table public.janazah_revisions enable row level security;
alter table public.janazah_condolences enable row level security;
alter table public.janazah_alerts enable row level security;
alter table public.notifications enable row level security;

-- Announcements: replace the 0001 policies with Janazah-specific ones.
drop policy if exists "janazah published public" on public.janazah_announcements;
drop policy if exists "janazah submit" on public.janazah_announcements;
drop policy if exists "janazah staff review" on public.janazah_announcements;
create policy "janazah read" on public.janazah_announcements for select
  using (status = 'approved' or submitted_by = auth.uid() or public.can_moderate_janazah());
create policy "janazah member submit" on public.janazah_announcements for insert to authenticated
  with check (submitted_by = auth.uid() and status = 'pending' and family_consent);
create policy "janazah member edit pending" on public.janazah_announcements for update to authenticated
  using (submitted_by = auth.uid() and status = 'pending')
  with check (submitted_by = auth.uid() and status = 'pending');

-- Contacts: never guests. Members see contacts the family chose to share on published notices.
create policy "janazah contacts read" on public.janazah_contacts for select to authenticated using (
  public.can_moderate_janazah()
  or exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.submitted_by = auth.uid())
  or (visibility = 'members' and exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.status = 'approved'))
);
create policy "janazah contacts submitter insert" on public.janazah_contacts for insert to authenticated with check (
  exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.submitted_by = auth.uid() and a.status = 'pending')
);
create policy "janazah contacts submitter update" on public.janazah_contacts for update to authenticated using (
  exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.submitted_by = auth.uid() and a.status = 'pending')
);
create policy "janazah contacts submitter delete" on public.janazah_contacts for delete to authenticated using (
  exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.submitted_by = auth.uid() and a.status = 'pending')
);

create policy "janazah corrections read" on public.janazah_corrections for select to authenticated
  using (requested_by = auth.uid() or public.can_moderate_janazah());

create policy "janazah revisions read" on public.janazah_revisions for select to authenticated using (
  public.can_moderate_janazah()
  or exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.submitted_by = auth.uid())
);

create policy "condolences read" on public.janazah_condolences for select using (
  (not hidden and exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.status = 'approved'))
  or author_id = auth.uid() or public.can_moderate_janazah()
);
create policy "condolences write" on public.janazah_condolences for insert to authenticated with check (
  author_id = auth.uid()
  and exists (select 1 from public.janazah_announcements a where a.id = announcement_id and a.status = 'approved')
);
create policy "condolences moderate" on public.janazah_condolences for update to authenticated using (public.can_moderate_janazah());
create policy "condolences delete" on public.janazah_condolences for delete to authenticated
  using (author_id = auth.uid() or public.can_moderate_janazah());

create policy "alerts owner" on public.janazah_alerts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "notifications owner read" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notifications owner delete" on public.notifications for delete to authenticated using (user_id = auth.uid());

-- ================================================================== grants
-- Supabase grants ALL on new tables to anon/authenticated by default; reset, then grant precisely.
revoke all on public.janazah_contacts, public.janazah_corrections, public.janazah_revisions,
  public.janazah_condolences, public.janazah_alerts, public.notifications from anon, authenticated;
grant select, insert, update on public.janazah_announcements to authenticated;
grant select on public.janazah_announcements to anon;
grant select, insert, update, delete on public.janazah_contacts to authenticated;
grant select on public.janazah_corrections, public.janazah_revisions to authenticated;
grant select, insert, delete on public.janazah_condolences to authenticated;
grant update (hidden) on public.janazah_condolences to authenticated;
grant select on public.janazah_condolences to anon;
grant select, insert, delete on public.janazah_alerts to authenticated;
grant select, delete on public.notifications to authenticated;

-- Internal helpers are callable only from other trusted functions.
revoke all on function public.notify_user(uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_janazah_moderators(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.janazah_log(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.janazah_apply_changes(uuid, jsonb) from public, anon, authenticated;
-- Member-facing functions: signed-in users only (each checks authorisation itself).
revoke all on function public.review_janazah(uuid, text, text, boolean) from public, anon;
revoke all on function public.request_janazah_correction(uuid, jsonb, text) from public, anon;
revoke all on function public.cancel_janazah(uuid, text) from public, anon;
revoke all on function public.review_janazah_correction(uuid, boolean, text) from public, anon;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.review_janazah(uuid, text, text, boolean) to authenticated;
grant execute on function public.request_janazah_correction(uuid, jsonb, text) to authenticated;
grant execute on function public.cancel_janazah(uuid, text) to authenticated;
grant execute on function public.review_janazah_correction(uuid, boolean, text) to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
grant execute on function public.can_moderate_janazah() to anon, authenticated;

-- ================================================================= storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('janazah-photos', 'janazah-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false;

-- Files live at janazah-photos/<uploader-id>/<file>.
create policy "janazah photos uploader insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'janazah-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "janazah photos uploader delete" on storage.objects for delete to authenticated
  using (bucket_id = 'janazah-photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Readable by: the uploader, reviewers, and everyone once the photo is approved on a published notice.
create policy "janazah photos read" on storage.objects for select using (
  bucket_id = 'janazah-photos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.can_moderate_janazah()
    or exists (select 1 from public.janazah_announcements a where a.photo_path = name and a.status = 'approved' and a.photo_approved)
  )
);

-- =============================================================== realtime
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;

notify pgrst, 'reload schema';
