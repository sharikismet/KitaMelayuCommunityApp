-- Kita Melayu — Phase 3.2: Organisation governance, role security and independent event management
-- Incremental migration. Apply after 0001–0004. Earlier migrations are not modified.
--
-- Governance model
--   Platform (user_roles)     admin: verify / reject / suspend / reinstate / revoke organisations;
--                             admin + moderator: audited safety removal of published events.
--                             Platform roles grant NO routine organisation or event management.
--   Organisation (association_members, one association only)
--     owner      — sole governance authority: membership, roles, profile, announcements, ownership transfer;
--                  also full event management.
--     president, organizer — event management: drafts, publishing, registrations, check-in, galleries.
--     secretary, treasurer, committee — official positions without administrative permissions.
--     member     — participates and registers for events.
--   Exactly one owner per organisation (associations.owner_id is authoritative).
--   founder_id records the original registrant for attribution only.
--   Events are published by the organisation's own officers once the organisation is verified;
--   'pending' events are now internal drafts.

-- ================================================================ roles & ownership
alter table public.association_members drop constraint if exists association_members_role_check;
alter table public.association_members add constraint association_members_role_check
  check (role in ('owner', 'president', 'secretary', 'treasurer', 'committee', 'organizer', 'member'));

alter table public.associations add column if not exists founder_id uuid references auth.users (id) on delete set null;
update public.associations set founder_id = owner_id where founder_id is null and owner_id is not null;

-- Normalise to exactly one owner per organisation without deleting anyone.
update public.association_members m set role = 'owner', status = 'active', joined_at = coalesce(m.joined_at, now())
from public.associations a
where a.id = m.association_id and m.user_id = a.owner_id and (m.role <> 'owner' or m.status <> 'active');
insert into public.association_members (association_id, user_id, role, status, joined_at)
select id, owner_id, 'owner', 'active', now() from public.associations where owner_id is not null
on conflict do nothing;
update public.associations a set owner_id = (
  select m.user_id from public.association_members m
  where m.association_id = a.id and m.role = 'owner' and m.status = 'active'
  order by m.joined_at nulls last, m.requested_at limit 1)
where a.owner_id is null;
insert into public.audit_logs (actor_id, action, target, meta)
select null, 'association.extra_owner_demoted', m.association_id::text, jsonb_build_object('user', m.user_id)
from public.association_members m join public.associations a on a.id = m.association_id
where m.role = 'owner' and m.user_id is distinct from a.owner_id;
update public.association_members m set role = 'president'
from public.associations a
where a.id = m.association_id and m.role = 'owner' and m.user_id is distinct from a.owner_id;
create unique index if not exists association_one_owner on public.association_members (association_id) where role = 'owner';

-- Self-typed public titles are retired; the official role is always displayed.
update public.association_members set public_title = null where public_title is not null;
alter table public.association_members drop constraint if exists association_members_no_public_title;
alter table public.association_members add constraint association_members_no_public_title check (public_title is null);

create table if not exists public.association_ownership_transfers (
  association_id uuid primary key references public.associations (id) on delete cascade,
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days'
);
create index if not exists ownership_transfers_to_idx on public.association_ownership_transfers (to_user);

-- ================================================================ permission helpers
create or replace function public.is_association_owner(_aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.associations where id = _aid and owner_id = auth.uid())
     and coalesce(public.association_role(_aid) = 'owner', false)
$$;
-- Governance (membership, roles, profile, announcements) is owner-only.
create or replace function public.can_manage_association(_aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_association_owner(_aid)
$$;
-- Event management: owner, president and event organiser.
create or replace function public.can_organize_association(_aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.association_role(_aid) in ('owner', 'president', 'organizer'), false)
$$;
create or replace function public.association_status(_aid uuid)
returns public.review_status language sql stable security definer set search_path = public as $$
  select status from public.associations where id = _aid
$$;
create or replace function public.event_association(_eid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select association_id from public.events where id = _eid
$$;

-- Published events are visible only while their organisation is verified; registrants keep access.
create or replace function public.can_view_event(_eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.events e where e.id = _eid and (
      ((e.status = 'approved' or (e.status = 'cancelled' and e.published_at is not null))
        and public.association_is_public(e.association_id)
        and (e.visibility = 'public' or auth.uid() is not null))
      or public.can_organize_association(e.association_id)
      or exists (select 1 from public.event_rsvps r where r.event_id = e.id and r.user_id = auth.uid() and r.status <> 'cancelled')))
$$;

-- ================================================================ events: columns & guards
alter table public.events add column if not exists published_by uuid references auth.users (id) on delete set null;
alter table public.events add column if not exists removed_by_platform boolean not null default false;
alter table public.event_rsvps add column if not exists reminder_sent_at timestamptz;

-- Attendees already reminded under the old per-event reminder are not reminded twice.
update public.event_rsvps r set reminder_sent_at = e.reminder_sent_at
from public.events e
where e.id = r.event_id and e.reminder_sent_at is not null and r.status = 'confirmed'
  and r.reminder_sent_at is null and r.registered_at <= e.reminder_sent_at;

-- Reconcile counters with the actual registrations (repairs any earlier drift).
update public.events e set
  confirmed_count = (select count(*) from public.event_rsvps r where r.event_id = e.id and r.status = 'confirmed'),
  waitlist_count = (select count(*) from public.event_rsvps r where r.event_id = e.id and r.status = 'waitlisted');

create or replace function public.associations_guard()
returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    new.founder_id := auth.uid();
    new.status := 'pending';
    new.verified := false;
    new.created_at := now();
    new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    new.member_count := 0; new.follower_count := 0;
  else
    if old.status in ('rejected', 'cancelled') then
      raise exception 'This organisation is not verified and cannot be edited' using errcode = '42501';
    end if;
    new.id := old.id; new.owner_id := old.owner_id; new.founder_id := old.founder_id;
    new.status := old.status; new.verified := old.verified;
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.review_note := old.review_note;
    new.member_count := old.member_count; new.follower_count := old.follower_count; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.events_guard()
returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.status := 'pending';             -- drafts; publish with publish_event()
    new.created_at := now();
    new.featured := false; new.published_at := null; new.published_by := null; new.removed_by_platform := false;
    new.reviewed_by := null; new.reviewed_at := null; new.moderator_note := null;
    new.cancelled_at := null; new.cancel_reason := null;
    new.confirmed_count := 0; new.waitlist_count := 0; new.reminder_sent_at := null;
  else
    if old.status in ('cancelled', 'rejected') then
      raise exception 'This event is closed and can no longer be edited' using errcode = '42501';
    end if;
    new.id := old.id; new.association_id := old.association_id; new.created_by := old.created_by;
    new.status := old.status; new.featured := old.featured;
    new.published_at := old.published_at; new.published_by := old.published_by; new.removed_by_platform := old.removed_by_platform;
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

-- Promote waiting-list registrations, in registration order, into free places.
create or replace function public.promote_waitlist(_eid uuid)
returns int language plpgsql security definer set search_path = public as $$
declare e public.events; r record; n int := 0;
begin
  select * into e from public.events where id = _eid for update;
  if not found or e.status <> 'approved' or e.starts_at <= now() or not public.association_is_public(e.association_id) then
    return 0;
  end if;
  for r in
    select user_id from public.event_rsvps
    where event_id = _eid and status = 'waitlisted'
    order by registered_at
    limit case when e.capacity is null then null else greatest(e.capacity - e.confirmed_count, 0) end
    for update
  loop
    update public.event_rsvps set status = 'confirmed', ticket_code = public.new_ticket_code(), reminder_sent_at = null
    where event_id = _eid and user_id = r.user_id;
    perform public.notify_user(r.user_id, 'event_waitlist_promoted', 'A place has opened for you',
      e.title || ' — your registration is confirmed and your ticket is ready.', '/events/' || _eid || '/ticket', null);
    n := n + 1;
  end loop;
  if n > 0 then
    update public.events set confirmed_count = confirmed_count + n, waitlist_count = greatest(waitlist_count - n, 0) where id = _eid;
  end if;
  return n;
end $$;

create or replace function public.events_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit('event.draft_created', new.id::text, jsonb_build_object('association', new.association_id));
    return null;
  end if;
  if new.starts_at is distinct from old.starts_at then
    update public.event_rsvps set reminder_sent_at = null where event_id = new.id;
  end if;
  if old.status = 'approved' and new.status = 'approved' and (
        new.starts_at is distinct from old.starts_at or new.end_at is distinct from old.end_at
        or new.venue is distinct from old.venue or new.maps_url is distinct from old.maps_url
        or new.district is distinct from old.district or new.registration_mode is distinct from old.registration_mode
        or new.external_url is distinct from old.external_url) then
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'event_updated', 'Event updated', new.title || ': the date, time or venue has changed.', '/events/' || new.id
    from public.event_rsvps r where r.event_id = new.id and r.status in ('confirmed', 'waitlisted');
    perform public.audit('event.updated', new.id::text, null);
  end if;
  -- Capacity raised (or removed): promote from the waiting list.
  if new.status = 'approved' and new.capacity is distinct from old.capacity
     and (new.capacity is null or (old.capacity is not null and new.capacity > old.capacity)) then
    perform public.promote_waitlist(new.id);
  end if;
  return null;
end $$;

-- Keep counters and the waiting list consistent when registrations disappear
-- (e.g. account deletion cascades).
create or replace function public.event_rsvps_after_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'confirmed' then
    update public.events set confirmed_count = greatest(confirmed_count - 1, 0) where id = old.event_id;
    perform public.promote_waitlist(old.event_id);
  elsif old.status = 'waitlisted' then
    update public.events set waitlist_count = greatest(waitlist_count - 1, 0) where id = old.event_id;
  end if;
  return null;
end $$;
drop trigger if exists event_rsvps_after_delete on public.event_rsvps;
create trigger event_rsvps_after_delete after delete on public.event_rsvps
  for each row execute function public.event_rsvps_after_delete();

-- ================================================================ organisation functions
create or replace function public.verify_association(_id uuid, _decision text, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a public.associations;
begin
  if not public.has_role('admin') then
    raise exception 'Only administrators can verify organisations' using errcode = '42501';
  end if;
  select * into a from public.associations where id = _id for update;
  if not found then raise exception 'Organisation not found' using errcode = 'P0002'; end if;
  if a.owner_id = auth.uid() or public.association_role(_id) is not null then
    raise exception 'You cannot verify an organisation you belong to' using errcode = '42501';
  end if;
  if _decision in ('reject', 'suspend', 'revoke') and char_length(coalesce(trim(_note), '')) < 5 then
    raise exception 'Please include a short note' using errcode = '23514';
  end if;

  if _decision = 'approve' then
    if a.status <> 'pending' then raise exception 'Only pending organisations can be verified' using errcode = '55000'; end if;
    update public.associations set status = 'approved', verified = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(_note), '') where id = _id;
    perform public.notify_user(a.owner_id, 'association_verified', 'Organisation verified', a.name || ' is now verified. Your officers can publish events.', '/associations/' || _id, null);
  elsif _decision = 'reject' then
    if a.status <> 'pending' then raise exception 'Only pending organisations can be rejected' using errcode = '55000'; end if;
    update public.associations set status = 'rejected', verified = false, reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(_note) where id = _id;
    perform public.notify_user(a.owner_id, 'association_rejected', 'Organisation not verified', a.name || ': ' || trim(_note), '/associations/' || _id, null);
  elsif _decision in ('suspend', 'revoke') then
    if a.status <> 'approved' then raise exception 'Only verified organisations can be suspended or revoked' using errcode = '55000'; end if;
    update public.associations set status = case when _decision = 'suspend' then 'cancelled'::public.review_status else 'pending'::public.review_status end,
      verified = false, reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(_note) where id = _id;
    perform public.notify_user(a.owner_id, 'association_suspended',
      case when _decision = 'suspend' then 'Organisation suspended' else 'Verification revoked' end, a.name || ': ' || trim(_note), '/associations/' || _id, null);
    insert into public.notifications (user_id, kind, title, body, link)
    select distinct r.user_id, 'event_unavailable', 'Event unavailable',
      e.title || ' is unavailable while its organisation''s verification is under review. Your registration is kept.', '/events/' || e.id
    from public.events e join public.event_rsvps r on r.event_id = e.id
    where e.association_id = _id and e.status = 'approved' and e.starts_at > now() and r.status in ('confirmed', 'waitlisted');
  elsif _decision = 'reinstate' then
    if a.status <> 'cancelled' then raise exception 'Only suspended organisations can be reinstated' using errcode = '55000'; end if;
    update public.associations set status = 'approved', verified = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(_note), '') where id = _id;
    perform public.notify_user(a.owner_id, 'association_verified', 'Organisation reinstated', a.name || ' is verified again.', '/associations/' || _id, null);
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
  if not found or a.status <> 'approved' then raise exception 'This organisation is not accepting members' using errcode = '55000'; end if;
  select * into m from public.association_members where association_id = _aid and user_id = auth.uid();
  if found then return m.status; end if;
  insert into public.association_members (association_id, user_id) values (_aid, auth.uid());
  perform public.notify_user(a.owner_id, 'association_join_request', 'New membership request', a.name, '/associations/' || _aid || '/manage', null);
  return 'pending';
end $$;

create or replace function public.review_association_member(_aid uuid, _user uuid, _approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.association_members; a public.associations;
begin
  if not public.is_association_owner(_aid) then raise exception 'Only the organisation owner can review membership' using errcode = '42501'; end if;
  if _user = auth.uid() then raise exception 'You cannot approve your own membership' using errcode = '42501'; end if;
  select * into m from public.association_members where association_id = _aid and user_id = _user for update;
  if not found or m.status <> 'pending' then raise exception 'No pending request' using errcode = '55000'; end if;
  select * into a from public.associations where id = _aid;
  if _approve then
    update public.association_members set status = 'active', role = 'member', joined_at = now() where association_id = _aid and user_id = _user;
    perform public.notify_user(_user, 'association_membership_approved', 'Membership approved', 'Welcome to ' || a.name || '.', '/associations/' || _aid, null);
  else
    delete from public.association_members where association_id = _aid and user_id = _user;
    perform public.notify_user(_user, 'association_membership_declined', 'Membership request declined', a.name, '/associations/' || _aid, null);
  end if;
  perform public.audit(case when _approve then 'association.member_approved' else 'association.member_declined' end, _aid::text, jsonb_build_object('user', _user));
end $$;

-- Owner-only appointment of official positions. 'owner' cannot be assigned here.
create or replace function public.set_association_member_role(_aid uuid, _user uuid, _role text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.association_members;
begin
  if not public.is_association_owner(_aid) then raise exception 'Only the organisation owner can assign roles' using errcode = '42501'; end if;
  if _user = auth.uid() then raise exception 'You cannot change your own role' using errcode = '42501'; end if;
  if _role = 'owner' then raise exception 'Ownership can only change through an ownership transfer' using errcode = '42501'; end if;
  if _role not in ('president', 'secretary', 'treasurer', 'committee', 'organizer', 'member') then raise exception 'Unknown role' using errcode = '22023'; end if;
  select * into m from public.association_members where association_id = _aid and user_id = _user for update;
  if not found or m.status <> 'active' then raise exception 'That person is not an active member' using errcode = '55000'; end if;
  if m.role = 'owner' then raise exception 'The owner''s role cannot be changed here' using errcode = '42501'; end if;
  if m.role = _role then return; end if;
  update public.association_members set role = _role where association_id = _aid and user_id = _user;
  perform public.notify_user(_user, 'association_role', 'Your organisation role changed',
    (select name from public.associations where id = _aid) || ': ' || initcap(replace(_role, 'organizer', 'event organiser')), '/associations/' || _aid, null);
  perform public.audit('association.role_changed', _aid::text, jsonb_build_object('user', _user, 'from', m.role, 'to', _role));
end $$;

create or replace function public.remove_association_member(_aid uuid, _user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.association_members;
begin
  select * into m from public.association_members where association_id = _aid and user_id = _user for update;
  if not found then raise exception 'Not a member' using errcode = 'P0002'; end if;
  if m.role = 'owner' then
    raise exception 'The owner cannot leave or be removed. Transfer ownership first.' using errcode = '55000';
  end if;
  if _user <> auth.uid() and not public.is_association_owner(_aid) then
    raise exception 'Only the organisation owner can remove members' using errcode = '42501';
  end if;
  delete from public.association_members where association_id = _aid and user_id = _user;
  delete from public.association_ownership_transfers where association_id = _aid and to_user = _user;
  perform public.audit('association.member_removed', _aid::text, jsonb_build_object('user', _user, 'self', _user = auth.uid()));
end $$;

-- Consent only: members choose visibility; the displayed role is always the official one.
-- The legacy _title argument is accepted for compatibility and ignored.
create or replace function public.set_committee_listing(_aid uuid, _visible boolean, _title text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.association_members set show_on_profile = coalesce(_visible, false), public_title = null
  where association_id = _aid and user_id = auth.uid() and status = 'active';
  if not found then raise exception 'You are not an active member of this organisation' using errcode = '42501'; end if;
end $$;

drop function if exists public.association_committee(uuid);
create function public.association_committee(_aid uuid)
returns table (full_name text, role text, is_founder boolean)
language sql stable security definer set search_path = public as $$
  select p.full_name, m.role, (m.user_id = a.founder_id)
  from public.association_members m
  join public.profiles p on p.id = m.user_id
  join public.associations a on a.id = m.association_id
  where m.association_id = _aid and m.status = 'active' and m.show_on_profile and m.role <> 'member'
    and (public.association_is_public(_aid) or public.association_role(_aid) is not null)
  order by array_position(array['owner', 'president', 'secretary', 'treasurer', 'organizer', 'committee'], m.role), p.full_name
$$;

create or replace function public.association_member_list(_aid uuid)
returns table (user_id uuid, full_name text, role text, status text, show_on_profile boolean, public_title text, requested_at timestamptz, joined_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_association_owner(_aid) then
    raise exception 'Only the organisation owner can view the member list' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.full_name, m.role, m.status, m.show_on_profile, null::text, m.requested_at, m.joined_at
    from public.association_members m left join public.profiles p on p.id = m.user_id
    where m.association_id = _aid
    order by m.status desc, array_position(array['owner', 'president', 'secretary', 'treasurer', 'organizer', 'committee', 'member'], m.role), p.full_name;
end $$;

-- ----------------------------------------------------------- ownership transfer
create or replace function public.offer_ownership_transfer(_aid uuid, _to uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.associations;
begin
  if not public.is_association_owner(_aid) then raise exception 'Only the owner can transfer ownership' using errcode = '42501'; end if;
  if _to = auth.uid() then raise exception 'You already own this organisation' using errcode = '22023'; end if;
  if not exists (select 1 from public.association_members where association_id = _aid and user_id = _to and status = 'active') then
    raise exception 'Ownership can only be offered to an active member' using errcode = '55000';
  end if;
  select * into a from public.associations where id = _aid;
  insert into public.association_ownership_transfers (association_id, from_user, to_user)
  values (_aid, auth.uid(), _to)
  on conflict (association_id) do update set from_user = excluded.from_user, to_user = excluded.to_user, created_at = now(), expires_at = now() + interval '14 days';
  perform public.notify_user(_to, 'association_ownership_offer', 'Ownership offered to you',
    'You have been invited to become the owner of ' || a.name || '. Review and accept on the organisation page.', '/associations/' || _aid, null);
  perform public.audit('association.ownership_offered', _aid::text, jsonb_build_object('to', _to));
end $$;

create or replace function public.cancel_ownership_transfer(_aid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.association_ownership_transfers
  where association_id = _aid and (from_user = auth.uid() or to_user = auth.uid());
  if not found then raise exception 'No ownership transfer to cancel' using errcode = 'P0002'; end if;
  perform public.audit('association.ownership_offer_closed', _aid::text, null);
end $$;

-- Atomic acceptance: new owner takes over, previous owner becomes president.
create or replace function public.accept_ownership_transfer(_aid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.association_ownership_transfers; a public.associations;
begin
  select * into t from public.association_ownership_transfers where association_id = _aid for update;
  if not found or t.to_user <> auth.uid() then raise exception 'There is no ownership offer for you' using errcode = '42501'; end if;
  if t.expires_at < now() then
    delete from public.association_ownership_transfers where association_id = _aid;
    raise exception 'This ownership offer has expired' using errcode = '55000';
  end if;
  select * into a from public.associations where id = _aid for update;
  if a.owner_id is distinct from t.from_user then
    delete from public.association_ownership_transfers where association_id = _aid;
    raise exception 'This offer is no longer valid' using errcode = '55000';
  end if;
  if not exists (select 1 from public.association_members where association_id = _aid and user_id = auth.uid() and status = 'active') then
    raise exception 'You must be an active member to accept ownership' using errcode = '55000';
  end if;
  update public.association_members set role = 'president' where association_id = _aid and user_id = t.from_user;
  update public.association_members set role = 'owner' where association_id = _aid and user_id = auth.uid();
  update public.associations set owner_id = auth.uid() where id = _aid;
  delete from public.association_ownership_transfers where association_id = _aid;
  perform public.notify_user(t.from_user, 'association_ownership_transferred', 'Ownership transferred',
    a.name || ' now has a new owner. You remain an officer as President.', '/associations/' || _aid, null);
  perform public.audit('association.ownership_transferred', _aid::text, jsonb_build_object('from', t.from_user, 'to', auth.uid()));
end $$;

-- ================================================================ event functions
drop function if exists public.review_event(uuid, text, text);

create or replace function public.publish_event(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; a public.associations;
begin
  select * into e from public.events where id = _id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if not public.can_organize_association(e.association_id) then
    raise exception 'Only the owner, president or an event organiser of this organisation can publish events' using errcode = '42501';
  end if;
  select * into a from public.associations where id = e.association_id;
  if a.status <> 'approved' then raise exception 'Your organisation must be verified before publishing events' using errcode = '42501'; end if;
  if e.status <> 'pending' then raise exception 'Only drafts can be published' using errcode = '55000'; end if;
  if e.starts_at <= now() then raise exception 'The event start time has passed — update it before publishing' using errcode = '23514'; end if;
  if char_length(coalesce(trim(e.title), '')) < 3 then raise exception 'Add a title before publishing' using errcode = '23514'; end if;
  if e.category not in ('cultural', 'sports', 'religious', 'charity', 'youth', 'social', 'education', 'meeting') then
    raise exception 'Choose a valid category' using errcode = '23514';
  end if;
  if e.end_at is not null and e.end_at < e.starts_at then raise exception 'The event cannot end before it starts' using errcode = '23514'; end if;
  if e.registration_mode = 'external' and coalesce(e.external_url, '') !~* '^https://' then
    raise exception 'Add a secure external registration link' using errcode = '23514';
  end if;
  if e.registration_deadline is not null and e.registration_deadline > coalesce(e.end_at, e.starts_at) then
    raise exception 'Registration must close before the event ends' using errcode = '23514';
  end if;

  update public.events set status = 'approved', published_at = now(), published_by = auth.uid(), moderator_note = null where id = _id;
  insert into public.notifications (user_id, kind, title, body, link)
  select u.user_id, 'association_new_event', 'New event from ' || a.name, e.title, '/events/' || _id
  from (
    select user_id from public.association_followers where association_id = e.association_id
    union
    select user_id from public.association_members where association_id = e.association_id and status = 'active'
  ) u
  where u.user_id is distinct from auth.uid();
  perform public.audit('event.published', _id::text, jsonb_build_object('association', e.association_id));
end $$;

create or replace function public.delete_event_draft(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = _id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if not public.can_organize_association(e.association_id) then raise exception 'Only organisation officers can delete drafts' using errcode = '42501'; end if;
  if e.status <> 'pending' or e.published_at is not null then raise exception 'Only unpublished drafts can be deleted' using errcode = '55000'; end if;
  if exists (select 1 from public.event_rsvps where event_id = _id) then raise exception 'This draft has registrations and cannot be deleted' using errcode = '55000'; end if;
  delete from public.events where id = _id;
  perform public.audit('event.draft_deleted', _id::text, jsonb_build_object('association', e.association_id, 'title', e.title));
end $$;

-- Routine cancellation belongs to the organisation's own officers.
create or replace function public.cancel_event(_id uuid, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = _id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if not public.can_organize_association(e.association_id) then
    raise exception 'Only the owner, president or an event organiser of this organisation can cancel this event' using errcode = '42501';
  end if;
  if e.status not in ('pending', 'approved') then raise exception 'This event is already closed' using errcode = '55000'; end if;
  if char_length(coalesce(trim(_reason), '')) < 5 then raise exception 'Please give a reason' using errcode = '23514'; end if;
  update public.events set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(_reason), featured = false where id = _id;
  insert into public.notifications (user_id, kind, title, body, link)
  select r.user_id, 'event_cancelled', 'Event cancelled', e.title || ': ' || trim(_reason), '/events/' || _id
  from public.event_rsvps r where r.event_id = _id and r.status in ('confirmed', 'waitlisted');
  perform public.audit('event.cancelled', _id::text, jsonb_build_object('reason', _reason));
end $$;

-- Separate, audited platform safety action (abuse, policy enforcement).
create or replace function public.platform_remove_event(_id uuid, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  if not public.is_staff() then raise exception 'Only Kita Melayu moderators can remove events for safety reasons' using errcode = '42501'; end if;
  if char_length(coalesce(trim(_reason), '')) < 10 then raise exception 'Please record the safety or policy reason' using errcode = '23514'; end if;
  select * into e from public.events where id = _id for update;
  if not found or e.status <> 'approved' then raise exception 'Only published events can be removed' using errcode = '55000'; end if;
  update public.events set status = 'cancelled', cancelled_at = now(), featured = false, removed_by_platform = true,
    cancel_reason = 'Removed by Kita Melayu moderators: ' || trim(_reason) where id = _id;
  insert into public.notifications (user_id, kind, title, body, link)
  select r.user_id, 'event_cancelled', 'Event removed', e.title || ' was removed by Kita Melayu moderators.', '/events/' || _id
  from public.event_rsvps r where r.event_id = _id and r.status in ('confirmed', 'waitlisted');
  perform public.notify_user(e.created_by, 'event_removed', 'Event removed by moderators', e.title || ': ' || trim(_reason), '/events/' || _id, null);
  perform public.notify_user((select owner_id from public.associations where id = e.association_id), 'event_removed', 'Event removed by moderators', e.title || ': ' || trim(_reason), '/events/' || _id, null);
  perform public.audit('platform.event_removed', _id::text, jsonb_build_object('reason', _reason, 'association', e.association_id));
end $$;

create or replace function public.register_for_event(_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare e public.events; r public.event_rsvps; _status text;
begin
  if auth.uid() is null then raise exception 'Please sign in to register' using errcode = '42501'; end if;
  -- Row lock serialises concurrent registrations for this event (no overbooking).
  select * into e from public.events where id = _id for update;
  if not found or e.status <> 'approved' or not public.association_is_public(e.association_id)
     or not (e.visibility = 'public' or auth.uid() is not null) then
    raise exception 'This event is not open for registration' using errcode = '55000';
  end if;
  if e.registration_mode <> 'rsvp' then raise exception 'This event does not use Kita registration' using errcode = '55000'; end if;
  if now() > coalesce(e.registration_deadline, e.starts_at) then raise exception 'Registration has closed' using errcode = '55000'; end if;

  select * into r from public.event_rsvps where event_id = _id and user_id = auth.uid() for update;
  if found and r.status in ('confirmed', 'waitlisted') then return 'already_' || r.status; end if;

  _status := case when e.capacity is null or e.confirmed_count < e.capacity then 'confirmed' else 'waitlisted' end;
  insert into public.event_rsvps (event_id, user_id, status, ticket_code, registered_at, cancelled_at, checked_in_at, checked_in_by, reminder_sent_at)
  values (_id, auth.uid(), _status, case when _status = 'confirmed' then public.new_ticket_code() end, now(), null, null, null, null)
  on conflict (event_id, user_id) do update set status = excluded.status, ticket_code = excluded.ticket_code,
    registered_at = excluded.registered_at, cancelled_at = null, checked_in_at = null, checked_in_by = null, reminder_sent_at = null;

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
declare e public.events; r public.event_rsvps;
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
  else
    update public.events set confirmed_count = greatest(confirmed_count - 1, 0) where id = _id;
    perform public.promote_waitlist(_id);
  end if;
end $$;

create or replace function public.event_attendees(_event uuid)
returns table (user_id uuid, full_name text, status text, registered_at timestamptz, checked_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_organize_event(_event) then
    raise exception 'Only this organisation''s event officers can view attendees' using errcode = '42501';
  end if;
  return query
    select r.user_id, coalesce(p.full_name, 'Member'), r.status, r.registered_at, r.checked_in_at
    from public.event_rsvps r left join public.profiles p on p.id = r.user_id
    where r.event_id = _event and r.status <> 'cancelled'
    order by r.status, r.registered_at;
end $$;

-- Per-attendee reminders: late registrants and promoted attendees are reminded too, never twice.
create or replace function public.send_event_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; k int; e record;
begin
  for e in
    select id, title, starts_at from public.events
    where status = 'approved' and starts_at > now() and starts_at <= now() + interval '24 hours'
      and public.association_is_public(association_id)
    for update skip locked
  loop
    with due as (
      update public.event_rsvps set reminder_sent_at = now()
      where event_id = e.id and status = 'confirmed' and reminder_sent_at is null
      returning user_id
    )
    insert into public.notifications (user_id, kind, title, body, link)
    select user_id, 'event_reminder', 'Event reminder', e.title || ' begins ' ||
      to_char(e.starts_at at time zone 'Asia/Colombo', 'Dy DD Mon, HH12:MI AM') || ' (Sri Lanka time).', '/events/' || e.id || '/ticket'
    from due;
    get diagnostics k = row_count;
    n := n + k;
    update public.events set reminder_sent_at = coalesce(reminder_sent_at, now()) where id = e.id;
  end loop;
  return n;
end $$;

-- ================================================================ account deletion
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if exists (
    select 1 from public.associations a where a.owner_id = uid and (
      exists (select 1 from public.association_members m where m.association_id = a.id and m.user_id <> uid and m.status = 'active')
      or exists (select 1 from public.events e where e.association_id = a.id and e.status in ('pending', 'approved')))
  ) then
    raise exception 'You own an organisation with members or active events. Transfer ownership before deleting your account.' using errcode = '55000';
  end if;
  insert into public.audit_logs (actor_id, action, target) values (null, 'account.deleted', uid::text);
  -- Organisations with no other members and no active events are removed with their owner.
  delete from public.associations where owner_id = uid;
  delete from auth.users where id = uid;
end $$;

-- ================================================================ RLS updates
-- Evaluated on the row itself (a lookup function could not see rows being inserted).
create or replace function public.has_event_registration(_eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.event_rsvps where event_id = _eid and user_id = auth.uid() and status <> 'cancelled')
$$;
drop policy if exists "events read" on public.events;
create policy "events read" on public.events for select using (
  ((status = 'approved' or (status = 'cancelled' and published_at is not null))
    and public.association_is_public(association_id)
    and (visibility = 'public' or auth.uid() is not null))
  or public.can_organize_association(association_id)
  or public.has_event_registration(id)
);

drop policy if exists "registrations read" on public.event_rsvps;
create policy "registrations read" on public.event_rsvps for select to authenticated
  using (user_id = auth.uid() or public.can_organize_event(event_id));

drop policy if exists "association gallery read" on public.association_gallery;
drop policy if exists "association gallery add" on public.association_gallery;
drop policy if exists "association gallery delete" on public.association_gallery;
create policy "association gallery read" on public.association_gallery for select
  using (public.association_is_public(association_id) or public.can_organize_association(association_id));
create policy "association gallery add" on public.association_gallery for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_organize_association(association_id) and public.association_is_public(association_id));
create policy "association gallery delete" on public.association_gallery for delete to authenticated
  using (public.can_organize_association(association_id));

drop policy if exists "event gallery add" on public.event_gallery;
create policy "event gallery add" on public.event_gallery for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_organize_event(event_id) and public.association_is_public(public.event_association(event_id)));

alter table public.association_ownership_transfers enable row level security;
create policy "ownership transfers parties" on public.association_ownership_transfers for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
revoke all on public.association_ownership_transfers from anon, authenticated;
grant select on public.association_ownership_transfers to authenticated;

-- ================================================================ storage
-- associations/<id>/…          profile media: owner only (not while rejected/suspended)
-- associations/<id>/gallery/…  organisation gallery: event officers, verified organisations only
-- events/<id>/…                event media: event officers, verified organisations only
drop policy if exists "community media upload" on storage.objects;
drop policy if exists "community media delete" on storage.objects;
create policy "community media upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'community-media' and (
    ((storage.foldername(name))[1] = 'associations' and (
      (public.is_association_owner(public.try_uuid((storage.foldername(name))[2]))
        and public.association_status(public.try_uuid((storage.foldername(name))[2])) in ('pending', 'approved'))
      or ((storage.foldername(name))[3] = 'gallery'
        and public.can_organize_association(public.try_uuid((storage.foldername(name))[2]))
        and public.association_is_public(public.try_uuid((storage.foldername(name))[2])))))
    or ((storage.foldername(name))[1] = 'events'
      and public.can_organize_event(public.try_uuid((storage.foldername(name))[2]))
      and public.association_is_public(public.event_association(public.try_uuid((storage.foldername(name))[2]))))
  )
);
create policy "community media delete" on storage.objects for delete to authenticated using (
  bucket_id = 'community-media' and (
    ((storage.foldername(name))[1] = 'associations' and (
      public.is_association_owner(public.try_uuid((storage.foldername(name))[2]))
      or ((storage.foldername(name))[3] = 'gallery' and public.can_organize_association(public.try_uuid((storage.foldername(name))[2])))))
    or ((storage.foldername(name))[1] = 'events' and public.can_organize_event(public.try_uuid((storage.foldername(name))[2])))
  )
);

-- ================================================================ function grants
revoke all on function public.promote_waitlist(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.publish_event(uuid)', 'public.delete_event_draft(uuid)', 'public.platform_remove_event(uuid, text)',
    'public.offer_ownership_transfer(uuid, uuid)', 'public.cancel_ownership_transfer(uuid)', 'public.accept_ownership_transfer(uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.association_committee(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
