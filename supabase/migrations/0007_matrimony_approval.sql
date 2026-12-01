-- Kita Melayu — Phase 4.1: matrimonial profile approval, mandatory identity & adult verification,
-- server-tracked document cleanup, restriction management and matchmaking privacy.
-- Apply after 0006_matrimony.sql. Do not edit 0001–0006. Existing records are preserved.
--
-- Eligibility for live matchmaking (discovery, interests) now requires ALL of:
--   review_status = 'approved'  (a platform moderator/admin approved the profile, never the member)
--   identity_status = 'verified' and adult_verified_at is set (separate records, reviewer-confirmed)
--   status = 'active' (the member explicitly activated) and, for discovery, is_visible (explicit consent)
--   not suspended, consent recorded.
-- Approval never changes activation or visibility; verification is never implied by approval.

-- ============================================================ 1. profile review
alter table public.matrimony_profiles
  add column if not exists review_status text not null default 'draft',
  add column if not exists review_note text,
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users (id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists adult_verified_at timestamptz,
  add column if not exists adult_verified_by uuid references auth.users (id) on delete set null,
  add column if not exists identity_method text,
  add column if not exists identity_verified_by uuid references auth.users (id) on delete set null;
alter table public.matrimony_profiles
  add constraint matrimony_review_status_check check (review_status in ('draft', 'pending', 'changes_requested', 'rejected', 'approved')),
  add constraint matrimony_identity_method_check check (identity_method is null or identity_method in ('document', 'in_person')),
  add constraint matrimony_approved_has_time check (review_status <> 'approved' or approved_at is not null) not valid;

-- Verification records: document review or an authorised in-person check (no document stored).
alter table public.matrimony_verification_requests
  add column if not exists method text not null default 'document',
  add column if not exists identity_confirmed boolean,
  add column if not exists adult_confirmed boolean;
alter table public.matrimony_verification_requests alter column document_type drop not null;
alter table public.matrimony_verification_requests
  add constraint matrimony_verification_method_check check (method in ('document', 'in_person')),
  add constraint matrimony_verification_document_type check (method = 'in_person' or document_type is not null);

-- Restrictions keep a reviewable, audited history; only moderators can lift them.
alter table public.matrimony_restrictions
  add column if not exists reason text,
  add column if not exists lifted_at timestamptz,
  add column if not exists lifted_by uuid references auth.users (id) on delete set null,
  add column if not exists lift_note text;

-- Identity documents awaiting confirmed deletion from Storage. A row is only marked deleted after
-- the database confirms the storage object no longer exists — never on the client's word alone.
create table public.matrimony_document_cleanup (
  path text primary key,
  user_id uuid references auth.users (id) on delete set null,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  last_attempt_at timestamptz,
  confirmed_at timestamptz
);

-- Platform configuration. Document uploads are OFF until reliable server-side deletion is
-- configured; verification then happens in person through an authorised reviewer.
create table public.matrimony_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
insert into public.matrimony_config (key, value) values ('document_uploads', 'false'::jsonb) on conflict do nothing;

alter table public.matrimony_document_cleanup enable row level security;
alter table public.matrimony_config enable row level security;
revoke all on public.matrimony_document_cleanup, public.matrimony_config from anon, authenticated;

-- ============================================================ 2. helpers
/** Identity AND adult age were each confirmed by an authorised reviewer. Email confirmation never counts. */
create or replace function public.matrimony_verified(_p public.matrimony_profiles)
returns boolean language sql stable as $$
  select _p.identity_status = 'verified' and _p.adult_verified_at is not null
$$;

/** Live matchmaking: approved, verified, activated, visible, consented, adult, not suspended. */
create or replace function public.matrimony_is_open(_p public.matrimony_profiles)
returns boolean language sql stable set search_path = public as $$
  select _p.status = 'active' and _p.is_visible and _p.suspended_at is null and _p.consent_at is not null
    and _p.review_status = 'approved' and public.matrimony_verified(_p)
    and _p.gender is not null and public.matrimony_age(_p.date_of_birth) >= 18
$$;

/**
 * May this member send private messages? Verified, consented, not suspended, and approved — or
 * previously approved and currently re-reviewed after their own edits (introductions continue).
 */
create or replace function public.matrimony_can_message(_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.matrimony_profiles p where p.user_id = _uid
    and p.consent_at is not null and p.suspended_at is null and public.matrimony_verified(p)
    and (p.review_status = 'approved' or (p.review_status = 'pending' and p.approved_at is not null)))
$$;

create or replace function public.matrimony_documents_enabled()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true'::jsonb from public.matrimony_config where key = 'document_uploads'), false)
$$;

/**
 * Compatibility explanations may only name topics from questionnaire sections the other member
 * chose to share. Otherwise only category-level scores are shown, so combining an explanation with
 * one's own answer cannot reveal the other member's private answer.
 */
create or replace function public.matrimony_explain(_c jsonb, _sections text[])
returns jsonb language sql stable set search_path = public as $$
  select _c || jsonb_build_object(
    'shared', coalesce((select jsonb_agg(k) from jsonb_array_elements_text(_c -> 'shared') k join public.matrimony_questions q on q.key = k where q.section = any(_sections)), '[]'::jsonb),
    'goals', coalesce((select jsonb_agg(k) from jsonb_array_elements_text(_c -> 'goals') k join public.matrimony_questions q on q.key = k where q.section = any(_sections)), '[]'::jsonb),
    'differences', coalesce((select jsonb_agg(k) from jsonb_array_elements_text(_c -> 'differences') k join public.matrimony_questions q on q.key = k where q.section = any(_sections)), '[]'::jsonb),
    'interests', case when 'interests' = any(_sections) then _c -> 'interests' else '[]'::jsonb end,
    'explanations_limited', not (_sections @> array['intentions', 'values', 'faith', 'family', 'career', 'lifestyle', 'communication', 'interests']))
$$;

-- ============================================================ 3. member level checks
create or replace function public.matrimony_me(_level text)
returns public.matrimony_profiles language plpgsql stable security definer set search_path = public as $$
declare p public.matrimony_profiles;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into p from public.matrimony_profiles where user_id = auth.uid();
  if not found then raise exception 'Create your matrimonial profile first' using errcode = 'P0002'; end if;
  if _level = 'any' then return p; end if;
  if p.suspended_at is not null then
    raise exception 'Your matrimonial profile is suspended. Your community account is not affected.' using errcode = '55000';
  end if;
  if p.consent_at is null then raise exception 'Please confirm your consent to Kita Matrimony first' using errcode = '55000'; end if;
  if _level = 'member' then return p; end if;
  if p.review_status <> 'approved' then
    raise exception 'Your matrimonial profile must be approved by a Kita moderator before you can take part in introductions' using errcode = '55000';
  end if;
  if not public.matrimony_verified(p) then
    raise exception 'Identity and adult age verification by an authorised Kita reviewer is required first' using errcode = '55000';
  end if;
  if p.status <> 'active' then raise exception 'Activate or resume your matrimonial profile first' using errcode = '55000'; end if;
  if _level = 'open' and not p.is_visible then
    raise exception 'Turn on “Appear in introductions” to see and contact suggestions' using errcode = '55000';
  end if;
  return p;
end $$;

-- Settings mirror the authoritative profile; "visible" only when genuinely discoverable.
create or replace function public.user_settings_matrimony_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles;
begin
  select * into p from public.matrimony_profiles where user_id = new.user_id;
  new.matrimony_visible := coalesce(public.matrimony_is_open(p), false);
  new.ancestor_check := coalesce(p.allow_ancestor_check, false);
  new.family_access := exists (select 1 from public.matrimony_family_reps f where f.member_id = new.user_id and f.status = 'accepted');
  new.hide_photos := true;
  return new;
end $$;

-- ============================================================ 4. review lifecycle (member)
/** draft / changes_requested / rejected → pending. Members can never approve themselves. */
create or replace function public.matrimony_submit_for_review()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('member');
begin
  if p.review_status = 'pending' then raise exception 'Your application is already awaiting review' using errcode = '55000'; end if;
  if p.review_status = 'approved' then raise exception 'Your profile is already approved' using errcode = '55000'; end if;
  if p.gender is null or p.country is null or p.marital_status is null then
    raise exception 'Please complete your profile basics (gender, country and marital status)' using errcode = '22023';
  end if;
  if not p.preferences ? 'gender' or not (p.preferences ? 'age_min' and p.preferences ? 'age_max') then
    raise exception 'Please set the partner you are looking for and an age range' using errcode = '22023';
  end if;
  if public.matrimony_age(p.date_of_birth) < 18 then raise exception 'Kita Matrimony is only for adults aged 18 and above' using errcode = '22023'; end if;
  perform public.matrimony_throttle('submit_review', 5, interval '1 day');
  update public.matrimony_profiles set review_status = 'pending', submitted_at = now(), updated_at = now() where user_id = p.user_id;
end $$;

/** Activation needs moderator approval AND verified identity and age. Visibility stays off until the member turns it on. */
create or replace function public.matrimony_activate()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('member');
begin
  if p.review_status <> 'approved' then
    raise exception 'Your matrimonial profile must be approved by a Kita moderator before it can be activated' using errcode = '55000';
  end if;
  if not public.matrimony_verified(p) then
    raise exception 'Identity and adult age verification by an authorised Kita reviewer is required first' using errcode = '55000';
  end if;
  if public.matrimony_age(p.date_of_birth) < 18 then raise exception 'Kita Matrimony is only for adults aged 18 and above' using errcode = '22023'; end if;
  update public.matrimony_profiles set status = 'active', activated_at = coalesce(activated_at, now()), deactivated_at = null, updated_at = now()
  where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

create or replace function public.matrimony_resume()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('member');
begin
  if p.status <> 'paused' then raise exception 'Only a paused profile can be resumed' using errcode = '55000'; end if;
  if p.review_status <> 'approved' or not public.matrimony_verified(p) then
    raise exception 'Your profile needs approval and verified identity and age before it can be resumed' using errcode = '55000';
  end if;
  update public.matrimony_profiles set status = 'active', deactivated_at = null, updated_at = now() where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

/**
 * Profile edits. Changing the date of birth invalidates identity and age verification. Material
 * changes to an approved profile send it back for review (discovery pauses; introductions continue).
 * Questionnaire answers and preferences never require re-approval.
 */
alter function public.matrimony_save_profile(jsonb) rename to matrimony_save_profile_v1;
create or replace function public.matrimony_save_profile(_p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.matrimony_profiles := public.matrimony_me('any'); a public.matrimony_profiles; d date;
begin
  if jsonb_typeof(_p) = 'object' and _p ? 'date_of_birth' then
    d := (_p ->> 'date_of_birth')::date;
    if d is distinct from b.date_of_birth then
      if b.identity_status = 'pending' then
        raise exception 'Your date of birth cannot be changed while identity verification is in review' using errcode = '55000';
      end if;
      if d is null or public.matrimony_age(d) < 18 then raise exception 'Kita Matrimony is only for adults aged 18 and above' using errcode = '22023'; end if;
      -- Verified records are tied to the previous date of birth; reset them first so the v1 lock does not apply.
      update public.matrimony_profiles set identity_status = 'unverified', identity_verified_at = null, identity_verified_by = null,
        identity_method = null, adult_verified_at = null, adult_verified_by = null where user_id = b.user_id and identity_status <> 'unverified';
      if found then perform public.audit('matrimony.verification_invalidated', b.user_id::text, jsonb_build_object('reason', 'date_of_birth_changed')); end if;
    end if;
  end if;
  perform public.matrimony_save_profile_v1(_p);
  select * into a from public.matrimony_profiles where user_id = b.user_id;
  if b.review_status = 'approved' and (
      a.first_name is distinct from b.first_name or a.date_of_birth is distinct from b.date_of_birth or a.gender is distinct from b.gender
      or a.marital_status is distinct from b.marital_status or a.country is distinct from b.country or a.education is distinct from b.education
      or a.occupation is distinct from b.occupation or a.about is distinct from b.about or a.intentions is distinct from b.intentions) then
    update public.matrimony_profiles set review_status = 'pending', submitted_at = now(), review_note = null where user_id = b.user_id;
    perform public.audit('matrimony.profile_resubmitted_after_change', b.user_id::text, null);
    perform public.matrimony_sync(b.user_id);
  end if;
end $$;

/** Preference changes are rate limited to make probing other members' private answers impractical. */
alter function public.matrimony_save_preferences(jsonb) rename to matrimony_save_preferences_v1;
create or replace function public.matrimony_save_preferences(_prefs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_me('any');
  perform public.matrimony_throttle('preferences', 12, interval '1 day');
  return public.matrimony_save_preferences_v1(_prefs);
end $$;

/** Discovery: stricter limits overall and for filtered searches (anti-scraping and anti-inference). */
alter function public.matrimony_discover(jsonb, int, int) rename to matrimony_discover_v1;
create or replace function public.matrimony_discover(_filters jsonb default '{}'::jsonb, _limit int default 12, _offset int default 0)
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_me('open');
  perform public.matrimony_throttle('discover_page', 60, interval '1 hour');
  if coalesce(_filters, '{}'::jsonb) <> '{}'::jsonb then perform public.matrimony_throttle('discover_filtered', 30, interval '1 hour'); end if;
  return query select * from public.matrimony_discover_v1(_filters, _limit, _offset);
end $$;

create or replace function public.matrimony_summary(_t public.matrimony_profiles)
returns jsonb language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'public_id', _t.public_id,
    'first_name', _t.first_name,
    'age', public.matrimony_age(_t.date_of_birth),
    'age_basis', case when _t.adult_verified_at is not null then 'verified' else 'self_declared' end,
    'age_verified', _t.adult_verified_at is not null,
    'gender', _t.gender,
    'country', _t.country,
    'district', case when _t.country = 'Sri Lanka' then _t.district end,
    'height_cm', _t.height_cm,
    'marital_status', _t.marital_status,
    'education', _t.education,
    'occupation', _t.occupation,
    'languages', to_jsonb(_t.languages),
    'about', _t.about,
    'intentions', _t.intentions,
    'identity_verified', _t.identity_status = 'verified',
    'email_confirmed', coalesce((select u.email_confirmed_at is not null from auth.users u where u.id = _t.user_id), false),
    'family_involved', exists (select 1 from public.matrimony_family_reps f where f.member_id = _t.user_id and f.status = 'accepted'),
    'photo_count', (select count(*) from public.matrimony_photos ph where ph.user_id = _t.user_id),
    'status', _t.status,
    'shared_sections', to_jsonb(_t.shared_sections))
$$;

create or replace function public.matrimony_card(_me public.matrimony_profiles, _t public.matrimony_profiles)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.matrimony_summary(_t) || jsonb_build_object(
    'compatibility', public.matrimony_explain(public.matrimony_compat(_me.answers, _t.answers), _t.shared_sections),
    'preference_fit', (select jsonb_build_object('met', met, 'total', total) from public.matrimony_pref_check(_me.preferences, _t)),
    'relationship', public.matrimony_pair_state(_me.user_id, _t.user_id))
$$;

/** Accepting also requires the sender to be approved and verified now. */
alter function public.matrimony_respond_interest(uuid, boolean) rename to matrimony_respond_interest_v1;
create or replace function public.matrimony_respond_interest(_id uuid, _accept boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me(case when _accept then 'active' else 'member' end); s public.matrimony_profiles;
begin
  if _accept then
    select p.* into s from public.match_interests i join public.matrimony_profiles p on p.user_id = i.from_user where i.id = _id and i.to_user = me.user_id;
    if found and (s.review_status <> 'approved' or not public.matrimony_verified(s)) then
      raise exception 'This member is not currently available for introductions' using errcode = '55000';
    end if;
  end if;
  return public.matrimony_respond_interest_v1(_id, _accept);
end $$;

-- ============================================================ 5. messaging
create or replace function public.matrimony_conversation_check(_cid uuid, _for_send boolean)
returns public.matrimony_introductions language plpgsql stable security definer set search_path = public as $$
declare c public.conversations; x public.matrimony_introductions; other uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into c from public.conversations where id = _cid and kind = 'matrimony';
  if not found or not exists (select 1 from public.conversation_members where conversation_id = _cid and user_id = auth.uid()) then
    raise exception 'Conversation not found' using errcode = 'P0002';
  end if;
  select * into x from public.matrimony_introductions where id = c.introduction_id;
  other := case when x.user_a = auth.uid() then x.user_b else x.user_a end;
  if public.matrimony_blocked(auth.uid(), other) then raise exception 'Conversation not found' using errcode = 'P0002'; end if;
  if _for_send then
    if x.status <> 'active' or c.closed_at is not null then raise exception 'This introduction has ended' using errcode = '55000'; end if;
    if not public.matrimony_can_message(auth.uid()) then
      raise exception 'Messaging opens once your matrimonial profile is approved and your identity and age are verified' using errcode = '55000';
    end if;
    if not public.matrimony_can_message(other) then raise exception 'This member is currently unavailable' using errcode = '55000'; end if;
  end if;
  return x;
end $$;

/** Conversation header, including why sending is unavailable (without revealing the other member's review details). */
create or replace function public.matrimony_conversation(_cid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.matrimony_introductions := public.matrimony_conversation_check(_cid, false); other uuid; t public.matrimony_profiles; c public.conversations; reason text;
begin
  other := case when x.user_a = auth.uid() then x.user_b else x.user_a end;
  select * into t from public.matrimony_profiles where user_id = other;
  select * into c from public.conversations where id = _cid;
  reason := case
    when x.status <> 'active' or c.closed_at is not null then 'ended'
    when not public.matrimony_can_message(auth.uid()) then 'you_not_eligible'
    when not public.matrimony_can_message(other) then 'other_unavailable' end;
  return jsonb_build_object('id', _cid, 'introduction_id', x.id, 'status', x.status, 'started_at', x.created_at,
    'closed', x.status <> 'active' or c.closed_at is not null,
    'can_send', reason is null, 'blocked_reason', reason,
    'profile', public.matrimony_summary(t),
    'i_share_photos', exists (select 1 from public.matrimony_photo_grants where owner_id = auth.uid() and viewer_id = other),
    'they_share_photos', exists (select 1 from public.matrimony_photo_grants where owner_id = other and viewer_id = auth.uid()),
    'their_last_read_at', case when coalesce((select read_receipts from public.user_settings where user_id = auth.uid()), false)
        and coalesce((select read_receipts from public.user_settings where user_id = other), false)
      then (select last_read_at from public.conversation_members where conversation_id = _cid and user_id = other) end);
end $$;

-- ============================================================ 6. photographs
create or replace function public.matrimony_photo_visible(_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.matrimony_photos ph
    join public.matrimony_profiles o on o.user_id = ph.user_id
    where ph.path = _path and (
      ph.user_id = auth.uid()
      or (o.suspended_at is null
          and exists (select 1 from public.matrimony_photo_grants g where g.owner_id = ph.user_id and g.viewer_id = auth.uid())
          and public.matrimony_active_intro(ph.user_id, auth.uid()) is not null
          and not public.matrimony_blocked(ph.user_id, auth.uid())
          and public.matrimony_can_message(ph.user_id) and public.matrimony_can_message(auth.uid()))))
$$;

alter function public.matrimony_share_photos(uuid, boolean) rename to matrimony_share_photos_v1;
create or replace function public.matrimony_share_photos(_intro uuid, _share boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if _share and not public.matrimony_can_message(auth.uid()) then
    raise exception 'Photographs can be shared once your profile is approved and your identity and age are verified' using errcode = '55000';
  end if;
  perform public.matrimony_share_photos_v1(_intro, _share);
end $$;

-- ============================================================ 7. verification
/** Document uploads are accepted only while an administrator has enabled them (see section 1). */
alter function public.matrimony_request_verification(text, text) rename to matrimony_request_verification_v1;
create or replace function public.matrimony_request_verification(_type text, _path text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.matrimony_documents_enabled() then
    raise exception 'Document upload is not available. Please request in-person verification instead.' using errcode = '55000';
  end if;
  return public.matrimony_request_verification_v1(_type, _path);
end $$;

/** In-person identity and age check by an authorised reviewer. Nothing is uploaded or stored. */
create or replace function public.matrimony_request_in_person_verification()
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); rid uuid;
begin
  if public.matrimony_verified(me) then raise exception 'Your identity and age are already verified' using errcode = '55000'; end if;
  if exists (select 1 from public.matrimony_verification_requests where user_id = me.user_id and status = 'pending') then
    raise exception 'You already have a verification request awaiting review' using errcode = '55000';
  end if;
  perform public.matrimony_throttle('verification', 3, interval '30 days');
  insert into public.matrimony_verification_requests (user_id, method) values (me.user_id, 'in_person') returning id into rid;
  update public.matrimony_profiles set identity_status = 'pending', updated_at = now() where user_id = me.user_id and identity_status <> 'verified';
  return rid;
end $$;

/** Withdraw a pending request. Any document is queued for confirmed deletion; its path is returned for the app to delete. */
create or replace function public.matrimony_cancel_verification()
returns text language plpgsql security definer set search_path = public as $$
declare p text;
begin
  delete from public.matrimony_verification_requests where user_id = auth.uid() and status = 'pending' returning document_path into p;
  if p is not null then insert into public.matrimony_document_cleanup (path, user_id) values (p, auth.uid()) on conflict do nothing; end if;
  update public.matrimony_profiles set identity_status = 'unverified', updated_at = now() where user_id = auth.uid() and identity_status = 'pending';
  return p;
end $$;

create or replace function public.matrimony_my_verification()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'status', status, 'method', method, 'document_type', document_type, 'note', note,
    'submitted_at', submitted_at, 'reviewed_at', reviewed_at, 'has_document', document_path is not null,
    'identity_confirmed', identity_confirmed, 'adult_confirmed', adult_confirmed,
    'documents_enabled', public.matrimony_documents_enabled())
  from public.matrimony_verification_requests where user_id = auth.uid() order by submitted_at desc limit 1
$$;

/**
 * Confirms that a queued document is gone from Storage. Only marks it deleted when the storage
 * object no longer exists; otherwise records a failed attempt so it can be retried.
 */
create or replace function public.matrimony_document_cleanup_confirm(_path text)
returns boolean language plpgsql security definer set search_path = public, storage as $$
declare q public.matrimony_document_cleanup; gone boolean;
begin
  select * into q from public.matrimony_document_cleanup where path = _path for update;
  if not found then raise exception 'Not queued for deletion' using errcode = 'P0002'; end if;
  if not (public.is_staff() or q.user_id = auth.uid()) then raise exception 'Not queued for deletion' using errcode = 'P0002'; end if;
  gone := not exists (select 1 from storage.objects where bucket_id = 'matrimony-verification' and name = _path);
  update public.matrimony_document_cleanup set attempts = attempts + 1, last_attempt_at = now(),
    confirmed_at = case when gone then now() else null end where path = _path;
  if gone then perform public.audit('matrimony.document_deleted', coalesce(q.user_id::text, _path), null); end if;
  return gone;
end $$;

-- ============================================================ 8. moderation
/** Application details needed to review a profile. Never questionnaire answers, photographs or messages. */
create or replace function public.matrimony_mod_profiles(_review_status text default 'pending')
returns setof jsonb language plpgsql security definer set search_path = public, auth as $$
begin
  perform public.matrimony_require_moderator();
  if _review_status not in ('draft', 'pending', 'changes_requested', 'rejected', 'approved') then raise exception 'Unknown status' using errcode = '22023'; end if;
  return query
  select jsonb_build_object('public_id', t.public_id, 'first_name', t.first_name, 'age', public.matrimony_age(t.date_of_birth),
    'gender', t.gender, 'country', t.country, 'district', t.district, 'marital_status', t.marital_status, 'education', t.education,
    'occupation', t.occupation, 'height_cm', t.height_cm, 'languages', to_jsonb(t.languages), 'about', t.about, 'intentions', t.intentions,
    'review_status', t.review_status, 'review_note', t.review_note, 'submitted_at', t.submitted_at, 'reviewed_at', t.reviewed_at,
    'approved_at', t.approved_at, 'identity_status', t.identity_status, 'identity_method', t.identity_method,
    'age_verified', t.adult_verified_at is not null,
    'email_confirmed', coalesce((select u.email_confirmed_at is not null from auth.users u where u.id = t.user_id), false),
    'account_name', (select full_name from public.profiles where id = t.user_id),
    'status', t.status, 'suspended', t.suspended_at is not null,
    'photo_count', (select count(*) from public.matrimony_photos ph where ph.user_id = t.user_id),
    'questionnaire_answered', (select count(*) from jsonb_object_keys(t.answers)),
    'open_reports', (select count(*) from public.matrimony_reports r where r.reported_id = t.user_id and r.status = 'pending'),
    'pending_verification', exists (select 1 from public.matrimony_verification_requests v where v.user_id = t.user_id and v.status = 'pending'))
  from public.matrimony_profiles t
  where t.review_status = _review_status and t.user_id <> auth.uid()
  order by coalesce(t.submitted_at, t.updated_at) limit 200;
end $$;

/**
 * approve (pending → approved) | request_changes | reject (pending or approved). A reason is
 * required except for approval. Approval never activates the profile or makes it visible.
 */
create or replace function public.matrimony_mod_review_profile(_pid uuid, _decision text, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.matrimony_profiles := public.matrimony_by_public_id(_pid); n text := nullif(btrim(coalesce(_note, '')), '');
begin
  perform public.matrimony_require_moderator();
  if t.user_id = auth.uid() then raise exception 'Another moderator must review your own application' using errcode = '42501'; end if;
  if _decision not in ('approve', 'request_changes', 'reject') then raise exception 'Unknown decision' using errcode = '22023'; end if;
  if _decision = 'approve' then
    if t.review_status <> 'pending' then raise exception 'Only applications awaiting review can be approved' using errcode = '55000'; end if;
    if t.consent_at is null then raise exception 'The member has not given consent' using errcode = '55000'; end if;
    update public.matrimony_profiles set review_status = 'approved', approved_at = now(), reviewed_at = now(), reviewed_by = auth.uid(),
      review_note = n, updated_at = now() where user_id = t.user_id;
    perform public.notify_user(t.user_id, 'matrimony_review', 'Matrimonial profile approved',
      case when public.matrimony_verified(t) then 'Your profile has been approved. You can now activate it when you are ready.'
        else 'Your profile has been approved. Identity and age verification is still required before you can take part.' end,
      '/matches', null);
  else
    if t.review_status not in ('pending', 'approved') then raise exception 'This application is not awaiting review' using errcode = '55000'; end if;
    if char_length(coalesce(n, '')) < 5 then raise exception 'Please include a short reason for the member' using errcode = '22023'; end if;
    update public.matrimony_profiles set review_status = case when _decision = 'reject' then 'rejected' else 'changes_requested' end,
      approved_at = null, reviewed_at = now(), reviewed_by = auth.uid(), review_note = n,
      status = case when status in ('active', 'paused') then 'draft' else status end, is_visible = false, updated_at = now()
    where user_id = t.user_id;
    perform public.notify_user(t.user_id, 'matrimony_review',
      case when _decision = 'reject' then 'Matrimonial application not approved' else 'Changes requested to your matrimonial profile' end,
      'A Kita moderator has reviewed your application. Open Kita Matrimony to read their note.', '/matches', null);
  end if;
  perform public.matrimony_sync(t.user_id);
  perform public.audit('matrimony.profile_' || case _decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'changes_requested' end,
    t.user_id::text, jsonb_build_object('note', n, 'previous', t.review_status));
end $$;

create or replace function public.matrimony_mod_verifications()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('id', r.id, 'method', r.method, 'document_type', r.document_type, 'document_path', r.document_path,
    'submitted_at', r.submitted_at, 'public_id', t.public_id, 'first_name', t.first_name, 'date_of_birth', t.date_of_birth,
    'age', public.matrimony_age(t.date_of_birth), 'account_name', (select full_name from public.profiles where id = t.user_id),
    'gender', t.gender, 'country', t.country, 'review_status', t.review_status)
  from public.matrimony_verification_requests r join public.matrimony_profiles t on t.user_id = r.user_id
  where r.status = 'pending' and r.user_id <> auth.uid() order by r.submitted_at limit 100;
end $$;

/**
 * Records a reviewer's verification decision. Identity and adult age are confirmed separately.
 * Any document is detached and queued for confirmed deletion. In-person checks require a note
 * describing how the check was made (no identity numbers).
 */
create or replace function public.matrimony_mod_decide_verification(_id uuid, _identity boolean, _adult boolean, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.matrimony_verification_requests; n text := nullif(btrim(coalesce(_note, '')), ''); ok boolean := coalesce(_identity, false) and coalesce(_adult, false);
begin
  perform public.matrimony_require_moderator();
  select * into r from public.matrimony_verification_requests where id = _id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if r.user_id = auth.uid() then raise exception 'Another moderator must review your own request' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been reviewed' using errcode = '55000'; end if;
  if not ok and char_length(coalesce(n, '')) < 5 then raise exception 'Please include a short note for the member' using errcode = '22023'; end if;
  if ok and r.method = 'in_person' and char_length(coalesce(n, '')) < 10 then
    raise exception 'Describe how the in-person check was carried out (do not record identity numbers)' using errcode = '22023';
  end if;
  if r.document_path is not null then
    insert into public.matrimony_document_cleanup (path, user_id) values (r.document_path, r.user_id) on conflict do nothing;
  end if;
  update public.matrimony_verification_requests set status = case when ok then 'approved' else 'rejected' end,
    identity_confirmed = coalesce(_identity, false), adult_confirmed = coalesce(_adult, false),
    note = n, reviewed_by = auth.uid(), reviewed_at = now(), document_path = null where id = _id;
  update public.matrimony_profiles set
    identity_status = case when coalesce(_identity, false) then 'verified' else 'rejected' end,
    identity_verified_at = case when coalesce(_identity, false) then now() end,
    identity_verified_by = case when coalesce(_identity, false) then auth.uid() end,
    identity_method = case when coalesce(_identity, false) then r.method end,
    adult_verified_at = case when coalesce(_adult, false) then now() end,
    adult_verified_by = case when coalesce(_adult, false) then auth.uid() end,
    updated_at = now()
  where user_id = r.user_id;
  perform public.matrimony_sync(r.user_id);
  perform public.audit(case when ok then 'matrimony.verification_approved' else 'matrimony.verification_rejected' end, r.user_id::text,
    jsonb_build_object('method', r.method, 'identity', coalesce(_identity, false), 'adult', coalesce(_adult, false), 'note', n));
  perform public.notify_user(r.user_id, 'matrimony_verification',
    case when ok then 'Identity and age verified' else 'Verification not completed' end,
    case when ok then 'An authorised Kita reviewer has verified your identity and age.' else 'Your verification could not be completed. Open Kita Matrimony to read the note and try again.' end,
    '/matches/verification', null);
end $$;

-- Phase 4 signature kept for compatibility: approve = identity and age both confirmed.
create or replace function public.matrimony_mod_review_verification(_id uuid, _approve boolean, _note text)
returns void language sql security definer set search_path = public as $$
  select public.matrimony_mod_decide_verification(_id, _approve, _approve, _note)
$$;

/** Records an in-person check for a member without a pending request (creates an audited record). */
create or replace function public.matrimony_mod_record_in_person(_pid uuid, _identity boolean, _adult boolean, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.matrimony_profiles := public.matrimony_by_public_id(_pid); rid uuid;
begin
  perform public.matrimony_require_moderator();
  if t.user_id = auth.uid() then raise exception 'Another moderator must verify you' using errcode = '42501'; end if;
  select id into rid from public.matrimony_verification_requests where user_id = t.user_id and status = 'pending';
  if rid is null then
    insert into public.matrimony_verification_requests (user_id, method) values (t.user_id, 'in_person') returning id into rid;
  end if;
  perform public.matrimony_mod_decide_verification(rid, _identity, _adult, _note);
end $$;

create or replace function public.matrimony_mod_restrictions()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('user_id', r.user_id, 'account_name', (select full_name from public.profiles where id = r.user_id),
    'created_at', r.created_at, 'reason', r.reason, 'lifted_at', r.lifted_at, 'lift_note', r.lift_note)
  from public.matrimony_restrictions r where r.user_id <> auth.uid() order by (r.lifted_at is null) desc, r.created_at desc limit 200;
end $$;

create or replace function public.matrimony_mod_lift_restriction(_uid uuid, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(_note, ''));
begin
  perform public.matrimony_require_moderator();
  if _uid = auth.uid() then raise exception 'Another moderator must review your own restriction' using errcode = '42501'; end if;
  if char_length(n) < 5 then raise exception 'Please include a short note' using errcode = '22023'; end if;
  update public.matrimony_restrictions set lifted_at = now(), lifted_by = auth.uid(), lift_note = n where user_id = _uid and lifted_at is null;
  if not found then raise exception 'No active restriction' using errcode = 'P0002'; end if;
  perform public.audit('matrimony.restriction_lifted', _uid::text, jsonb_build_object('note', n));
  perform public.notify_user(_uid, 'matrimony_moderation', 'Kita Matrimony access restored', 'You may create a new matrimonial profile if you wish.', '/matches', null);
end $$;

/** Matrimony audit history with reviewer names. */
create or replace function public.matrimony_mod_audit(_limit int default 100)
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('action', a.action, 'created_at', a.created_at, 'meta', a.meta,
    'actor', (select full_name from public.profiles where id = a.actor_id),
    'member', (select first_name from public.matrimony_profiles where user_id::text = a.target))
  from public.audit_logs a where a.action like 'matrimony.%' order by a.created_at desc limit least(greatest(coalesce(_limit, 100), 1), 300);
end $$;

create or replace function public.matrimony_mod_cleanup_list()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('path', c.path, 'queued_at', c.queued_at, 'attempts', c.attempts, 'last_attempt_at', c.last_attempt_at)
  from public.matrimony_document_cleanup c where c.confirmed_at is null order by c.queued_at;
end $$;

create or replace function public.matrimony_mod_counts()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return jsonb_build_object(
    'pending', (select count(*) from public.matrimony_profiles where review_status = 'pending' and user_id <> auth.uid()),
    'verifications', (select count(*) from public.matrimony_verification_requests where status = 'pending' and user_id <> auth.uid()),
    'reports', (select count(*) from public.matrimony_reports where status = 'pending'),
    'cleanup', (select count(*) from public.matrimony_document_cleanup where confirmed_at is null),
    'restrictions', (select count(*) from public.matrimony_restrictions where lifted_at is null),
    'documents_enabled', public.matrimony_documents_enabled());
end $$;

/** Administrators only. Enable document uploads only once reliable server-side deletion is in place. */
create or replace function public.matrimony_set_document_uploads(_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Only administrators can change this setting' using errcode = '42501'; end if;
  update public.matrimony_config set value = to_jsonb(coalesce(_enabled, false)), updated_at = now(), updated_by = auth.uid() where key = 'document_uploads';
  perform public.audit('matrimony.document_uploads_' || case when _enabled then 'enabled' else 'disabled' end, null, null);
end $$;

-- ============================================================ 9. lifecycle
create or replace function public.matrimony_start(_first_name text, _dob date, _consent boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.matrimony_profiles; name text := btrim(coalesce(_first_name, ''));
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not coalesce(_consent, false) then raise exception 'Please confirm your consent to take part in Kita Matrimony' using errcode = '22023'; end if;
  if exists (select 1 from public.matrimony_restrictions where user_id = uid and lifted_at is null) then
    raise exception 'Your access to Kita Matrimony is restricted. Please contact support.' using errcode = '55000';
  end if;
  if _dob is null or _dob > current_date then raise exception 'Please enter your date of birth' using errcode = '22023'; end if;
  if public.matrimony_age(_dob) < 18 then raise exception 'Kita Matrimony is only for adults aged 18 and above' using errcode = '22023'; end if;
  if public.matrimony_age(_dob) > 100 then raise exception 'Please check your date of birth' using errcode = '22023'; end if;
  if char_length(name) not between 2 and 40 or name ~ '[0-9@/\\:<>]' then
    raise exception 'Please enter a first name of 2–40 letters' using errcode = '22023';
  end if;
  select * into p from public.matrimony_profiles where user_id = uid for update;
  if found then
    if p.date_of_birth <> _dob then
      perform public.matrimony_save_profile(jsonb_build_object('date_of_birth', _dob));
    end if;
    update public.matrimony_profiles set first_name = name, consent_at = coalesce(consent_at, now()), updated_at = now()
      where user_id = uid returning * into p;
  else
    insert into public.matrimony_profiles (user_id, date_of_birth, first_name, consent_at, status, review_status)
      values (uid, _dob, name, now(), 'draft', 'draft') returning * into p;
  end if;
  perform public.matrimony_sync(uid);
  return p.public_id;
end $$;

create or replace function public.matrimony_delete_profile()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any');
begin
  if p.suspended_at is not null then
    insert into public.matrimony_restrictions (user_id, reason) values (p.user_id, 'Deleted while suspended: ' || coalesce(p.suspension_reason, 'no note'))
    on conflict (user_id) do update set created_at = now(), reason = excluded.reason, lifted_at = null, lifted_by = null, lift_note = null;
  end if;
  perform public.matrimony_purge(p.user_id, false);
  perform public.audit('matrimony.profile_deleted', null, null);
end $$;

/** Documents of removed requests are queued (not forgotten) so reviewers can confirm deletion. */
alter function public.matrimony_purge(uuid, boolean) rename to matrimony_purge_v1;
create or replace function public.matrimony_purge(_uid uuid, _account boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.matrimony_document_cleanup (path, user_id)
    select document_path, case when _account then null else _uid end from public.matrimony_verification_requests
    where user_id = _uid and document_path is not null on conflict do nothing;
  perform public.matrimony_purge_v1(_uid, _account);
end $$;

-- ============================================================ 10. privileges
do $$
declare f text;
begin
  foreach f in array array[
    'matrimony_verified(public.matrimony_profiles)', 'matrimony_is_open(public.matrimony_profiles)', 'matrimony_can_message(uuid)',
    'matrimony_explain(jsonb, text[])', 'matrimony_me(text)', 'user_settings_matrimony_sync()', 'matrimony_summary(public.matrimony_profiles)',
    'matrimony_card(public.matrimony_profiles, public.matrimony_profiles)', 'matrimony_conversation_check(uuid, boolean)',
    'matrimony_save_profile_v1(jsonb)', 'matrimony_save_preferences_v1(jsonb)', 'matrimony_discover_v1(jsonb, int, int)',
    'matrimony_respond_interest_v1(uuid, boolean)', 'matrimony_share_photos_v1(uuid, boolean)', 'matrimony_request_verification_v1(text, text)',
    'matrimony_purge_v1(uuid, boolean)', 'matrimony_purge(uuid, boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'matrimony_submit_for_review()', 'matrimony_activate()', 'matrimony_resume()', 'matrimony_save_profile(jsonb)',
    'matrimony_save_preferences(jsonb)', 'matrimony_discover(jsonb, int, int)', 'matrimony_respond_interest(uuid, boolean)',
    'matrimony_conversation(uuid)', 'matrimony_photo_visible(text)', 'matrimony_share_photos(uuid, boolean)',
    'matrimony_request_verification(text, text)', 'matrimony_request_in_person_verification()', 'matrimony_cancel_verification()',
    'matrimony_my_verification()', 'matrimony_document_cleanup_confirm(text)', 'matrimony_documents_enabled()',
    'matrimony_mod_profiles(text)', 'matrimony_mod_review_profile(uuid, text, text)', 'matrimony_mod_verifications()',
    'matrimony_mod_decide_verification(uuid, boolean, boolean, text)', 'matrimony_mod_review_verification(uuid, boolean, text)',
    'matrimony_mod_record_in_person(uuid, boolean, boolean, text)', 'matrimony_mod_restrictions()', 'matrimony_mod_lift_restriction(uuid, text)',
    'matrimony_mod_audit(int)', 'matrimony_mod_cleanup_list()', 'matrimony_mod_counts()', 'matrimony_set_document_uploads(boolean)',
    'matrimony_start(text, date, boolean)', 'matrimony_delete_profile()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ============================================================ 11. storage
-- Uploads only while document collection is enabled; reviewers may delete documents that are
-- pending review or queued for deletion (never read them once a decision is recorded).
create or replace function public.matrimony_document_deletable(_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.matrimony_document_reviewable(_path) or (public.can_moderate_matrimony()
    and exists (select 1 from public.matrimony_document_cleanup c where c.path = _path and c.confirmed_at is null))
$$;
revoke all on function public.matrimony_document_deletable(text) from public, anon;
grant execute on function public.matrimony_document_deletable(text) to authenticated;
drop policy if exists "matrimony documents owner insert" on storage.objects;
create policy "matrimony documents owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'matrimony-verification' and public.matrimony_documents_enabled()
    and (storage.foldername(name))[1] = public.matrimony_my_public_id()::text);
-- Deleting through the Storage API (and RLS) also requires SELECT visibility, so reviewers may see a
-- document only while it is pending review or queued for deletion, and never after deletion is confirmed.
drop policy if exists "matrimony documents read" on storage.objects;
create policy "matrimony documents read" on storage.objects for select to authenticated
  using (bucket_id = 'matrimony-verification' and ((storage.foldername(name))[1] = public.matrimony_my_public_id()::text or public.matrimony_document_deletable(name)));
drop policy if exists "matrimony documents delete" on storage.objects;
create policy "matrimony documents delete" on storage.objects for delete to authenticated
  using (bucket_id = 'matrimony-verification' and ((storage.foldername(name))[1] = public.matrimony_my_public_id()::text or public.matrimony_document_deletable(name)));

-- ============================================================ 12. existing data
-- No profile has genuine moderator approval yet: every consented profile that had been activated,
-- or that was otherwise complete, becomes "pending review" and non-discoverable. Nothing is deleted.
update public.matrimony_profiles set
  review_status = case when consent_at is not null and (activated_at is not null or (gender is not null and country is not null and marital_status is not null and preferences ? 'gender')) then 'pending' else 'draft' end,
  submitted_at = case when consent_at is not null and (activated_at is not null or (gender is not null and country is not null and marital_status is not null and preferences ? 'gender')) then now() end,
  status = case when status in ('active', 'paused') then 'draft' else status end,
  is_visible = false;

-- Phase 4 document reviews instructed moderators to confirm name, date of birth and 18+, so those
-- genuine decisions are preserved as identity AND adult verification by document.
update public.matrimony_profiles p set adult_verified_at = p.identity_verified_at, identity_method = 'document',
  identity_verified_by = v.reviewed_by, adult_verified_by = v.reviewed_by
from (select distinct on (user_id) user_id, reviewed_by from public.matrimony_verification_requests where status = 'approved' order by user_id, reviewed_at desc) v
where p.user_id = v.user_id and p.identity_status = 'verified';
update public.matrimony_verification_requests set identity_confirmed = true, adult_confirmed = true where status = 'approved';

-- Explain the change to everyone affected.
insert into public.notifications (user_id, kind, title, body, link)
select user_id, 'matrimony_review', 'Kita Matrimony now reviews every profile',
  'To protect our community, every matrimonial profile is reviewed by a Kita moderator and identity and age are verified before introductions. Your profile, answers and conversations are kept.',
  '/matches'
from public.matrimony_profiles where consent_at is not null;

update public.user_settings set updated_at = now();
notify pgrst, 'reload schema';
