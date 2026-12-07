-- Optional confirmed venue coordinates. Existing address and moderation are preserved.
create or replace function public.janazah_valid_coordinates(_lat numeric,_lng numeric)
returns boolean language sql immutable set search_path=public as $$
  select (_lat is null and _lng is null) or (_lat is not null and _lng is not null and _lat between -90 and 90 and _lng between -180 and 180)
$$;
alter table public.janazah_announcements
  add column mosque_latitude numeric,
  add column mosque_longitude numeric,
  add column cemetery_latitude numeric,
  add column cemetery_longitude numeric,
  add constraint janazah_mosque_coordinates check(public.janazah_valid_coordinates(mosque_latitude,mosque_longitude)),
  add constraint janazah_cemetery_coordinates check(public.janazah_valid_coordinates(cemetery_latitude,cemetery_longitude));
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
    mosque_latitude = case when _c ? 'mosque_latitude' then r.mosque_latitude else a.mosque_latitude end,
    mosque_longitude = case when _c ? 'mosque_longitude' then r.mosque_longitude else a.mosque_longitude end,
    mosque_location   = case when _c ? 'mosque_location' then r.mosque_location else a.mosque_location end,
    burial_date       = case when _c ? 'burial_date' then r.burial_date else a.burial_date end,
    burial_time       = case when _c ? 'burial_time' then r.burial_time else a.burial_time end,
    burial_note       = case when _c ? 'burial_note' then r.burial_note else a.burial_note end,
    burial_status     = case when _c ? 'burial_status' then r.burial_status else a.burial_status end,
    cemetery          = case when _c ? 'cemetery' then r.cemetery else a.cemetery end,
    cemetery_latitude = case when _c ? 'cemetery_latitude' then r.cemetery_latitude else a.cemetery_latitude end,
    cemetery_longitude = case when _c ? 'cemetery_longitude' then r.cemetery_longitude else a.cemetery_longitude end,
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
create or replace function public.request_janazah_correction(_id uuid, _changes jsonb, _reason text)
returns text language plpgsql security definer set search_path = public as $$
declare
  a public.janazah_announcements;
  allowed text[] := array['deceased_name', 'age', 'residential_area', 'district', 'date_of_death', 'family_details',
    'prayer_date', 'prayer_time', 'prayer_note', 'prayer_status', 'mosque', 'mosque_location', 'mosque_latitude', 'mosque_longitude', 'burial_date', 'burial_time',
    'burial_note', 'burial_status', 'cemetery', 'cemetery_location', 'cemetery_latitude', 'cemetery_longitude', 'additional_info', 'photo_path',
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

  -- Require complete coordinate pairs, including explicit nulls for removal.
  if (_changes ? 'mosque_latitude' or _changes ? 'mosque_longitude') and (
      not (_changes ? 'mosque_latitude' and _changes ? 'mosque_longitude')
      or not public.janazah_valid_coordinates((_changes->>'mosque_latitude')::numeric,(_changes->>'mosque_longitude')::numeric)) then
    raise exception 'Invalid prayer venue coordinate pair' using errcode='22023';
  end if;
  if (_changes ? 'cemetery_latitude' or _changes ? 'cemetery_longitude') and (
      not (_changes ? 'cemetery_latitude' and _changes ? 'cemetery_longitude')
      or not public.janazah_valid_coordinates((_changes->>'cemetery_latitude')::numeric,(_changes->>'cemetery_longitude')::numeric)) then
    raise exception 'Invalid burial venue coordinate pair' using errcode='22023';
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
