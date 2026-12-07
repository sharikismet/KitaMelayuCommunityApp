-- Phase 9.1: preserve Janazah contact privacy and prevent check-in and transfer actions outside permitted states.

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
    values (_id, nullif(_c ->> 'contact_name', ''), nullif(_c ->> 'contact_phone', ''), coalesce(_c ->> 'contact_visibility', 'staff'))
    on conflict (announcement_id) do update set
      contact_name = case when _c ? 'contact_name' then excluded.contact_name else k.contact_name end,
      contact_phone = case when _c ? 'contact_phone' then excluded.contact_phone else k.contact_phone end,
      visibility = case when _c ? 'contact_visibility' then excluded.visibility else k.visibility end;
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
  perform public.platform_require_active_account();
  if e.status <> 'approved' or not public.association_is_public(e.association_id) then raise exception 'This event is not active' using errcode = '55000'; end if;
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
  perform public.platform_require_active_account();
  if e.status <> 'approved' or not public.association_is_public(e.association_id) then raise exception 'This event is not active' using errcode = '55000'; end if;
  if _user = auth.uid() then raise exception 'You cannot check yourself in' using errcode = '42501'; end if;
  select * into r from public.event_rsvps where event_id = _event and user_id = _user for update;
  if not found or r.status <> 'confirmed' then raise exception 'No confirmed registration for this attendee' using errcode = '55000'; end if;
  if _checked_in and r.checked_in_at is not null then raise exception 'Already checked in' using errcode = '55000'; end if;
  update public.event_rsvps set checked_in_at = case when _checked_in then now() end, checked_in_by = case when _checked_in then auth.uid() end
  where event_id = _event and user_id = _user;
  perform public.audit(case when _checked_in then 'event.manual_check_in' else 'event.check_in_undone' end, _event::text, jsonb_build_object('user', _user));
end $$;

create or replace function public.offer_ownership_transfer(_aid uuid, _to uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.associations;
begin
  if not public.is_association_owner(_aid) then raise exception 'Only the owner can transfer ownership' using errcode = '42501'; end if;
  perform public.platform_require_active_account();
  if public.platform_account_status(_to) <> 'active' then raise exception 'Ownership requires an active platform account' using errcode='55000'; end if;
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

create or replace function public.accept_ownership_transfer(_aid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.association_ownership_transfers; a public.associations;
begin
  perform public.platform_require_active_account();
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
