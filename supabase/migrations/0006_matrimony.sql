-- Kita Melayu — Phase 4: Kita Matrimony and intelligent compatibility matching
-- Apply after 0005_organisation_governance.sql. Do not edit 0001–0005.
--
-- Design
--   * Matrimony is a separate, private, opt-in space. Community profiles, organisation
--     roles and event registrations are untouched by anything in this file.
--   * Other members' matrimonial rows are NEVER readable directly. Discovery, profile views,
--     interests, introductions, messages, photographs and family access all go through
--     SECURITY DEFINER functions that return only authorised summaries.
--   * Compatibility is calculated here (public.matrimony_compat) from answers both members
--     chose to give; the questionnaire specification mirrors src/lib/compatibility.ts.
--   * Platform moderators/admins (user_roles) moderate matrimony. Organisation roles grant nothing.
--   * matrimony_profiles is the single source of truth for matrimonial privacy; the legacy
--     user_settings columns are kept in sync by a trigger and cannot contradict it.
--
-- Fixes to 0001 policies: "matrimony discoverable" exposed date of birth and every answer to
-- any active participant; "guardian view" exposed the whole row; "interests respond" allowed a
-- sender to accept their own interest; "messages send" allowed direct inserts.

-- ============================================================ 1. profiles
alter table public.matrimony_profiles
  add column if not exists public_id uuid not null default gen_random_uuid(),
  add column if not exists status text not null default 'draft',
  add column if not exists consent_at timestamptz,
  add column if not exists gender text,
  add column if not exists country text,
  add column if not exists district text,
  add column if not exists height_cm int,
  add column if not exists marital_status text,
  add column if not exists education text,
  add column if not exists occupation text,
  add column if not exists languages text[] not null default '{}',
  add column if not exists intentions text,
  add column if not exists shared_sections text[] not null default '{interests}',
  add column if not exists identity_status text not null default 'unverified',
  add column if not exists identity_verified_at timestamptz,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text,
  add column if not exists activated_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table public.matrimony_profiles
  add constraint matrimony_profiles_public_id_key unique (public_id),
  add constraint matrimony_status_check check (status in ('draft', 'active', 'paused')),
  add constraint matrimony_gender_check check (gender is null or gender in ('female', 'male')),
  add constraint matrimony_identity_check check (identity_status in ('unverified', 'pending', 'verified', 'rejected')),
  add constraint matrimony_height_check check (height_cm is null or height_cm between 120 and 230),
  add constraint matrimony_marital_check check (marital_status is null or marital_status in ('never_married', 'divorced', 'widowed')),
  add constraint matrimony_education_check check (education is null or education in ('secondary', 'vocational', 'diploma', 'bachelors', 'masters', 'doctorate', 'other')),
  add constraint matrimony_text_lengths check (char_length(coalesce(about, '')) <= 1000 and char_length(coalesce(intentions, '')) <= 500 and char_length(coalesce(occupation, '')) <= 80);
create index if not exists matrimony_discovery_idx on public.matrimony_profiles (status, gender) where suspended_at is null and is_visible;

-- Members who deleted a profile while suspended cannot start a fresh one to evade moderation.
create table public.matrimony_restrictions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ======================================================= 1b. new tables
-- Interest lifecycle: pending → accepted | declined | withdrawn; accepted → ended.
alter table public.match_interests drop constraint if exists match_interests_status_check;
alter table public.match_interests
  add constraint match_interests_status_check check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'ended')),
  add column if not exists attempts int not null default 1,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists match_interests_from_idx on public.match_interests (from_user, status);

-- An accepted introduction is the record of mutual consent between two members.
create table public.matrimony_introductions (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users (id) on delete cascade,
  user_b uuid not null references auth.users (id) on delete cascade,
  interest_id uuid references public.match_interests (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'ended')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id) on delete set null,
  check (user_a < user_b)
);
create unique index matrimony_one_active_intro on public.matrimony_introductions (user_a, user_b) where status = 'active';
create index on public.matrimony_introductions (user_b);

alter table public.conversations
  add column if not exists introduction_id uuid unique references public.matrimony_introductions (id) on delete cascade,
  add column if not exists closed_at timestamptz;
alter table public.conversation_members add column if not exists last_read_at timestamptz;
create index if not exists conversation_members_user_idx on public.conversation_members (user_id);

-- Realtime signal for new messages. Carries no content and no sender identity.
create table public.message_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.message_events (user_id, created_at desc);

create table public.matrimony_saved (
  user_id uuid not null references auth.users (id) on delete cascade,
  target_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, target_id),
  check (user_id <> target_id)
);
create table public.matrimony_dismissed (
  user_id uuid not null references auth.users (id) on delete cascade,
  target_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, target_id),
  check (user_id <> target_id)
);

create table public.matrimony_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  path text not null unique,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.matrimony_photos (user_id);
-- Each member separately authorises each introduced member to see their photographs.
create table public.matrimony_photo_grants (
  owner_id uuid not null references auth.users (id) on delete cascade,
  viewer_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, viewer_id),
  check (owner_id <> viewer_id)
);

-- Moderator-reviewed identity verification. The document is deleted once a decision is made.
create table public.matrimony_verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  document_type text not null check (document_type in ('nic', 'passport', 'driving_licence')),
  document_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);
create unique index matrimony_one_pending_verification on public.matrimony_verification_requests (user_id) where status = 'pending';

-- Reports hold only what the reporter submitted (and the single reported message, if any).
create table public.matrimony_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('profile', 'message', 'impersonation', 'safety', 'other')),
  reason text not null check (char_length(reason) between 5 and 1000),
  message_id uuid references public.messages (id) on delete set null,
  message_excerpt text,
  status text not null default 'pending' check (status in ('pending', 'actioned', 'dismissed')),
  resolution_note text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.matrimony_reports (status, created_at);

-- Optional family representatives. Invitations are addressed by email; the representative
-- must sign in with a confirmed account using that email and explicitly accept.
create table public.matrimony_family_reps (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references auth.users (id) on delete cascade,
  rep_id uuid references auth.users (id) on delete cascade,
  rep_email text not null check (char_length(rep_email) between 5 and 254),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked')),
  share_profile boolean not null default true,
  share_introductions boolean not null default false,
  share_interests boolean not null default false,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index matrimony_one_live_rep_invite on public.matrimony_family_reps (member_id, lower(rep_email)) where status in ('pending', 'accepted');
create index on public.matrimony_family_reps (lower(rep_email));
create index on public.matrimony_family_reps (rep_id);

-- Per-member rate limiting for scraping-sensitive actions.
create table public.matrimony_rate_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);
create index on public.matrimony_rate_events (user_id, action, created_at);

-- ============================================== 2. questionnaire specification
-- Mirrors QUESTIONS in src/lib/compatibility.ts (verified by supabase/tests/matrimony.test.mjs).
create table public.matrimony_questions (
  key text primary key,
  position int not null unique,
  section text not null,
  category text not null check (category in ('goals', 'values', 'family', 'lifestyle', 'interests')),
  kind text not null check (kind in ('scale', 'ordinal', 'exact', 'multi')),
  options text[] not null default '{}',
  sensitive boolean not null default false
);
insert into public.matrimony_questions (key, position, section, category, kind, options, sensitive) values
  ('reasons', 1, 'intentions', 'goals', 'multi', array['companionship', 'faith', 'family', 'partnership', 'children', 'stability']::text[], false),
  ('timeline', 2, 'intentions', 'goals', 'ordinal', array['within_6m', '6_12m', '1_2y', '2y_plus']::text[], false),
  ('expectations', 3, 'intentions', 'goals', 'multi', array['lifelong_commitment', 'equal_partnership', 'shared_growth', 'defined_roles', 'shared_faith']::text[], false),
  ('v_honesty', 4, 'values', 'values', 'scale', array[]::text[], false),
  ('v_trust', 5, 'values', 'values', 'scale', array[]::text[], false),
  ('v_respect', 6, 'values', 'values', 'scale', array[]::text[], false),
  ('v_independence', 7, 'values', 'values', 'scale', array[]::text[], false),
  ('v_community', 8, 'values', 'values', 'scale', array[]::text[], false),
  ('v_traditions', 9, 'values', 'values', 'scale', array[]::text[], false),
  ('faith_importance', 10, 'faith', 'values', 'scale', array[]::text[], true),
  ('faith_practice', 11, 'faith', 'values', 'exact', array['similar_practice', 'respect_differences', 'private_matter']::text[], true),
  ('faith_shared', 12, 'faith', 'values', 'scale', array[]::text[], true),
  ('family_involvement', 13, 'family', 'family', 'ordinal', array['high', 'moderate', 'low']::text[], false),
  ('living', 14, 'family', 'family', 'exact', array['with_family', 'near_family', 'independent', 'flexible']::text[], false),
  ('extended_family', 15, 'family', 'family', 'ordinal', array['very_close', 'close', 'some_distance']::text[], false),
  ('children', 16, 'family', 'family', 'ordinal', array['want', 'open', 'not_want']::text[], false),
  ('education_importance', 17, 'career', 'lifestyle', 'scale', array[]::text[], false),
  ('career_ambition', 18, 'career', 'lifestyle', 'ordinal', array['highly_ambitious', 'balanced', 'family_first']::text[], false),
  ('work_life', 19, 'career', 'lifestyle', 'ordinal', array['career_focused', 'balanced', 'family_focused']::text[], false),
  ('finances', 20, 'career', 'lifestyle', 'exact', array['shared_planning', 'one_provider', 'independent', 'flexible']::text[], false),
  ('smoking', 21, 'lifestyle', 'lifestyle', 'exact', array['non_smoker', 'occasional', 'smoker']::text[], false),
  ('social', 22, 'lifestyle', 'lifestyle', 'ordinal', array['quiet', 'balanced', 'very_social']::text[], false),
  ('travel', 23, 'lifestyle', 'lifestyle', 'ordinal', array['love_travel', 'occasional', 'rarely']::text[], false),
  ('routine', 24, 'lifestyle', 'lifestyle', 'ordinal', array['early_riser', 'flexible', 'night_owl']::text[], false),
  ('relocation', 25, 'lifestyle', 'lifestyle', 'ordinal', array['open_abroad', 'open_in_country', 'prefer_stay']::text[], false),
  ('comm_frequency', 26, 'communication', 'values', 'ordinal', array['constant', 'daily', 'relaxed']::text[], false),
  ('conflict', 27, 'communication', 'values', 'exact', array['talk_soon', 'cool_off', 'seek_counsel', 'flexible']::text[], false),
  ('support', 28, 'communication', 'values', 'multi', array['listening', 'practical_help', 'encouragement', 'quality_time', 'space']::text[], false),
  ('boundaries', 29, 'communication', 'values', 'scale', array[]::text[], false),
  ('hobbies', 30, 'interests', 'interests', 'multi', array['reading', 'cooking', 'music', 'art', 'gardening', 'photography', 'writing', 'film', 'technology', 'fitness', 'outdoors', 'crafts']::text[], false),
  ('sports', 31, 'interests', 'interests', 'multi', array['cricket', 'football', 'badminton', 'swimming', 'running', 'hiking', 'rugby', 'volleyball', 'martial_arts']::text[], false),
  ('cultural', 32, 'interests', 'interests', 'multi', array['malay_heritage', 'language', 'cuisine', 'music_dance', 'history', 'festivals']::text[], false),
  ('community', 33, 'interests', 'interests', 'multi', array['volunteering', 'mosque_activities', 'associations', 'youth_work', 'charity', 'sports_clubs']::text[], false);

-- ================================================================ 3. helpers
create or replace function public.matrimony_age(_dob date)
returns int language sql stable as $$ select extract(year from age(current_date, _dob))::int $$;

create or replace function public.matrimony_education_rank(_e text)
returns int language sql immutable as $$
  select case _e when 'secondary' then 1 when 'vocational' then 2 when 'diploma' then 2
    when 'bachelors' then 3 when 'masters' then 4 when 'doctorate' then 5 end
$$;

create or replace function public.matrimony_districts()
returns text[] language sql immutable as $$
  select array['Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
    'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
    'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya']
$$;

/** Distinct, trimmed strings from a JSON array, optionally limited to an allow-list. */
create or replace function public.matrimony_text_list(_v jsonb, _allowed text[], _max int, _maxlen int)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) from (
    select x, min(ord) as ord from (
      select btrim(e) as x, n as ord
      from jsonb_array_elements_text(case when jsonb_typeof(_v) = 'array' then _v else '[]'::jsonb end) with ordinality as t(e, n)
    ) s
    where char_length(x) between 1 and _maxlen and (_allowed is null or x = any(_allowed))
    group by x order by min(ord) limit _max
  ) d
$$;

/** Keeps only valid answers: known questions, allowed values, scale 1–5. Invalid or empty answers are dropped. */
create or replace function public.matrimony_clean_answers(_a jsonb)
returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(q.key, v.val), '{}'::jsonb)
  from public.matrimony_questions q
  cross join lateral (select case
    when jsonb_typeof(_a -> q.key) is null then null
    when q.kind = 'scale' then case when jsonb_typeof(_a -> q.key) = 'number' and (_a ->> q.key)::numeric in (1, 2, 3, 4, 5) then to_jsonb((_a ->> q.key)::numeric::int) end
    when q.kind in ('ordinal', 'exact') then case when jsonb_typeof(_a -> q.key) = 'string' and (_a ->> q.key) = any(q.options) then _a -> q.key end
    else case when jsonb_typeof(_a -> q.key) = 'array' then (
      select case when count(*) > 0 then jsonb_agg(x order by array_position(q.options, x)) end
      from (select distinct x from jsonb_array_elements_text(_a -> q.key) as e(x) where x = any(q.options)) d) end
  end as val) v
  where jsonb_typeof(_a) = 'object' and v.val is not null
$$;

/** Partner preferences in canonical form. `essential` lists the keys that are mandatory. */
create or replace function public.matrimony_clean_preferences(_p jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  r jsonb := '{}'::jsonb; k text; amin int; amax int; t int; arr jsonb; ess jsonb;
  ess_keys text[] := array['age', 'location', 'marital', 'education', 'timeline', 'smoking', 'children', 'relocation', 'family_involvement', 'work_life', 'verified_only'];
begin
  if _p is null or jsonb_typeof(_p) <> 'object' then return r; end if;
  if _p ->> 'gender' in ('female', 'male') then r := r || jsonb_build_object('gender', _p ->> 'gender'); end if;
  if jsonb_typeof(_p -> 'age_min') = 'number' then amin := greatest(18, least(80, round((_p ->> 'age_min')::numeric)::int)); end if;
  if jsonb_typeof(_p -> 'age_max') = 'number' then amax := greatest(18, least(80, round((_p ->> 'age_max')::numeric)::int)); end if;
  if amin is not null and amax is not null and amin > amax then t := amin; amin := amax; amax := t; end if;
  if amin is not null then r := r || jsonb_build_object('age_min', amin); end if;
  if amax is not null then r := r || jsonb_build_object('age_max', amax); end if;
  arr := public.matrimony_text_list(_p -> 'countries', null, 20, 56);
  if jsonb_array_length(arr) > 0 then r := r || jsonb_build_object('countries', arr); end if;
  arr := public.matrimony_text_list(_p -> 'districts', public.matrimony_districts(), 25, 40);
  if jsonb_array_length(arr) > 0 then r := r || jsonb_build_object('districts', arr); end if;
  arr := public.matrimony_text_list(_p -> 'marital', array['never_married', 'divorced', 'widowed'], 3, 20);
  if jsonb_array_length(arr) > 0 then r := r || jsonb_build_object('marital', arr); end if;
  if _p ->> 'education_min' in ('secondary', 'vocational', 'diploma', 'bachelors', 'masters', 'doctorate') then
    r := r || jsonb_build_object('education_min', _p ->> 'education_min');
  end if;
  foreach k in array array['timeline', 'smoking', 'children', 'relocation', 'family_involvement', 'work_life'] loop
    arr := public.matrimony_text_list(_p -> k, (select options from public.matrimony_questions where key = k), 10, 40);
    if jsonb_array_length(arr) > 0 then r := r || jsonb_build_object(k, arr); end if;
  end loop;
  if jsonb_typeof(_p -> 'verified_only') = 'boolean' and (_p ->> 'verified_only')::boolean then r := r || jsonb_build_object('verified_only', true); end if;
  -- An essential flag only counts for a preference that is actually set.
  select coalesce(jsonb_agg(e), '[]'::jsonb) into ess
  from (select distinct e from jsonb_array_elements_text(case when jsonb_typeof(_p -> 'essential') = 'array' then _p -> 'essential' else '[]'::jsonb end) as x(e)) d
  where e = any(ess_keys) and case e
    when 'age' then r ? 'age_min' or r ? 'age_max'
    when 'location' then r ? 'countries' or r ? 'districts'
    when 'education' then r ? 'education_min'
    else r ? e end;
  return r || jsonb_build_object('essential', ess);
end $$;

/**
 * Does candidate _c satisfy preferences _p? Essential preferences must ALL be met (information the
 * candidate has not provided cannot satisfy an essential requirement). Flexible ones are counted.
 */
create or replace function public.matrimony_pref_check(_p jsonb, _c public.matrimony_profiles)
returns table (essential_ok boolean, met int, total int)
language plpgsql stable set search_path = public as $$
declare
  ess jsonb := coalesce(_p -> 'essential', '[]'::jsonb);
  k text; ok boolean; is_set boolean; c_age int := public.matrimony_age(_c.date_of_birth);
begin
  essential_ok := true; met := 0; total := 0;
  foreach k in array array['age', 'location', 'marital', 'education', 'timeline', 'smoking', 'children', 'relocation', 'family_involvement', 'work_life', 'verified_only'] loop
    is_set := false; ok := false;
    if k = 'age' then
      if _p ? 'age_min' or _p ? 'age_max' then
        is_set := true; ok := c_age between coalesce((_p ->> 'age_min')::int, 18) and coalesce((_p ->> 'age_max')::int, 120);
      end if;
    elsif k = 'location' then
      if _p ? 'countries' or _p ? 'districts' then
        is_set := true;
        -- Districts apply to members living in Sri Lanka; countries apply to everyone.
        ok := (not _p ? 'countries' or coalesce(_p -> 'countries' ? _c.country, false))
          and (coalesce(_c.country, '') <> 'Sri Lanka' or not _p ? 'districts' or coalesce(_p -> 'districts' ? _c.district, false));
      end if;
    elsif k = 'marital' then
      if _p ? 'marital' then is_set := true; ok := coalesce(_p -> 'marital' ? _c.marital_status, false); end if;
    elsif k = 'education' then
      if _p ? 'education_min' then
        is_set := true; ok := coalesce(public.matrimony_education_rank(_c.education) >= public.matrimony_education_rank(_p ->> 'education_min'), false);
      end if;
    elsif k = 'verified_only' then
      if coalesce((_p ->> 'verified_only')::boolean, false) then is_set := true; ok := _c.identity_status = 'verified'; end if;
    else
      if _p ? k then is_set := true; ok := coalesce(_p -> k ? (_c.answers ->> k), false); end if;
    end if;
    if is_set then
      if ess ? k then
        if not ok then essential_ok := false; end if;
      else
        total := total + 1;
        if ok then met := met + 1; end if;
      end if;
    end if;
  end loop;
  return next;
end $$;

create or replace function public.matrimony_blocked(_a uuid, _b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker = _a and blocked = _b) or (blocker = _b and blocked = _a))
$$;

/** Open for discovery: consented, active, visible, not suspended, adult. */
create or replace function public.matrimony_is_open(_p public.matrimony_profiles)
returns boolean language sql stable set search_path = public as $$
  select _p.status = 'active' and _p.is_visible and _p.suspended_at is null and _p.consent_at is not null
    and _p.gender is not null and public.matrimony_age(_p.date_of_birth) >= 18
$$;

/** Mutual eligibility: both open, not blocked, two-way gender preference and every essential requirement both ways. */
create or replace function public.matrimony_pair_eligible(_viewer uuid, _target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.matrimony_profiles a, public.matrimony_profiles b
    where a.user_id = _viewer and b.user_id = _target and a.user_id <> b.user_id
      and public.matrimony_is_open(a) and public.matrimony_is_open(b)
      and not public.matrimony_blocked(a.user_id, b.user_id)
      and b.gender = a.preferences ->> 'gender' and a.gender = b.preferences ->> 'gender'
      and (select essential_ok from public.matrimony_pref_check(a.preferences, b))
      and (select essential_ok from public.matrimony_pref_check(b.preferences, a))
  )
$$;

create or replace function public.matrimony_active_intro(_a uuid, _b uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.matrimony_introductions
  where status = 'active' and user_a = least(_a, _b) and user_b = greatest(_a, _b)
$$;

/** Can _viewer see _target's matrimonial summary? Mutual eligibility, or an existing pending/accepted interest or active introduction. */
create or replace function public.matrimony_can_view(_viewer uuid, _target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.matrimony_profiles v, public.matrimony_profiles t
    where v.user_id = _viewer and t.user_id = _target and v.user_id <> t.user_id
      and v.consent_at is not null and v.suspended_at is null and v.status in ('active', 'paused')
      and t.consent_at is not null and t.suspended_at is null
      and not public.matrimony_blocked(v.user_id, t.user_id)
      and (
        (t.status = 'active' and public.matrimony_pair_eligible(_viewer, _target))
        or (t.status = 'active' and exists (select 1 from public.match_interests i
              where i.status in ('pending', 'accepted')
                and ((i.from_user = _viewer and i.to_user = _target) or (i.from_user = _target and i.to_user = _viewer))))
        or (t.status in ('active', 'paused') and public.matrimony_active_intro(_viewer, _target) is not null)
      )
  )
$$;

-- ===================================================== 4. compatibility engine
/**
 * Transparent weighted compatibility. Identical rules to computeCompatibility() in
 * src/lib/compatibility.ts — see that file for the full description. Returns score (0–100 or
 * null when information is insufficient), coverage, category scores and explanation keys.
 * Explanations name topics only; they never reveal the other member's answer except where
 * both chose the same interest.
 */
create or replace function public.matrimony_compat(_a jsonb, _b jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  q record; s float8; va jsonb; vb jsonb; i int;
  cats text[] := array['goals', 'values', 'family', 'lifestyle', 'interests'];
  w float8[] := array[0.3, 0.25, 0.2, 0.15, 0.1];
  sums float8[] := array[0, 0, 0, 0, 0]; shared int[] := array[0, 0, 0, 0, 0]; totals int[] := array[0, 0, 0, 0, 0];
  n int := 0; nq int := 0; total float8 := 0; weight float8 := 0; used int := 0;
  sh text[] := '{}'; go text[] := '{}'; df text[] := '{}'; it text[] := '{}';
  cat_json jsonb := '[]'::jsonb; cov int; ok boolean;
begin
  for q in select * from public.matrimony_questions order by position loop
    i := array_position(cats, q.category);
    nq := nq + 1;
    totals[i] := totals[i] + 1;
    va := _a -> q.key; vb := _b -> q.key;
    continue when va is null or vb is null or jsonb_typeof(va) = 'null' or jsonb_typeof(vb) = 'null'
      or va in ('""'::jsonb, '[]'::jsonb) or vb in ('""'::jsonb, '[]'::jsonb);
    s := case q.kind
      when 'scale' then 1 - abs((va #>> '{}')::float8 - (vb #>> '{}')::float8) / 4
      when 'ordinal' then 1 - abs(array_position(q.options, va #>> '{}') - array_position(q.options, vb #>> '{}'))::float8
        / greatest(array_length(q.options, 1) - 1, 1)
      when 'exact' then case when va = vb then 1 when va #>> '{}' = 'flexible' or vb #>> '{}' = 'flexible' then 0.75 else 0 end
      else (select count(*) from jsonb_array_elements_text(va) as e(x) where vb ? x)::float8
        / least(jsonb_array_length(va), jsonb_array_length(vb)) end;
    continue when s is null;
    sums[i] := sums[i] + s; shared[i] := shared[i] + 1; n := n + 1;
    if q.category = 'interests' then
      it := it || array(select x from jsonb_array_elements_text(va) as e(x) where vb ? x);
    elsif s >= 0.75 then
      if q.category = 'goals' then go := go || q.key; else sh := sh || q.key; end if;
    elsif s <= 0.34 then
      df := df || q.key;
    end if;
  end loop;
  for i in 1..5 loop
    if shared[i] > 0 then
      total := total + (sums[i] / shared[i]) * w[i];
      weight := weight + w[i];
      used := used + 1;
      cat_json := cat_json || jsonb_build_object('key', cats[i], 'score', floor(sums[i] / shared[i] * 100 + 0.5)::int, 'shared', shared[i], 'total', totals[i]);
    else
      cat_json := cat_json || jsonb_build_object('key', cats[i], 'score', null, 'shared', 0, 'total', totals[i]);
    end if;
  end loop;
  cov := floor(n::float8 / greatest(nq, 1) * 100 + 0.5)::int;
  ok := cov >= 30 and shared[1] > 0 and used >= 3;
  return jsonb_build_object(
    'score', case when ok then least(100, greatest(0, floor(total / weight * 100 + 0.5)))::int end,
    'status', case when ok then 'ok' else 'insufficient' end,
    'coverage', cov,
    'categories', cat_json,
    'shared', to_jsonb(sh), 'goals', to_jsonb(go), 'differences', to_jsonb(df),
    'interests', to_jsonb(coalesce(it[1:12], '{}'::text[])));
end $$;

-- ======================================================= 5. shared builders
/** What other eligible members may see. No date of birth, contact details, documents or raw answers. */
create or replace function public.matrimony_summary(_t public.matrimony_profiles)
returns jsonb language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'public_id', _t.public_id,
    'first_name', _t.first_name,
    'age', public.matrimony_age(_t.date_of_birth),
    'age_basis', case when _t.identity_status = 'verified' then 'verified' else 'self_declared' end,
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
    'status', _t.status)
$$;

/** Answers from the sections the member chose to show on their profile. */
create or replace function public.matrimony_shared_answers(_t public.matrimony_profiles)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(q.key, _t.answers -> q.key), '{}'::jsonb)
  from public.matrimony_questions q
  where q.section = any(_t.shared_sections) and _t.answers ? q.key
$$;

/** Relationship between the caller and a member (saved, interests, introduction, photo sharing). */
create or replace function public.matrimony_pair_state(_me uuid, _t uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with i as (
    select id, case when from_user = _me then 'sent' else 'received' end as direction, status, updated_at, attempts, from_user
    from public.match_interests
    where (from_user = _me and to_user = _t) or (from_user = _t and to_user = _me)
  ), intro as (select public.matrimony_active_intro(_me, _t) as id)
  select jsonb_build_object(
    'saved', exists (select 1 from public.matrimony_saved where user_id = _me and target_id = _t),
    'dismissed', exists (select 1 from public.matrimony_dismissed where user_id = _me and target_id = _t),
    'interest', (select jsonb_build_object('id', id, 'direction', direction, 'status', status, 'updated_at', updated_at)
                 from i order by (status in ('pending', 'accepted')) desc, updated_at desc limit 1),
    'introduction_id', (select id from intro),
    'can_send', (select id from intro) is null
      and not exists (select 1 from i where direction = 'received' and status in ('pending', 'accepted'))
      and not exists (select 1 from i where direction = 'sent' and (status in ('pending', 'accepted', 'declined')
        or attempts >= 3 or (status in ('withdrawn', 'ended') and updated_at > now() - interval '30 days'))),
    'photos_shared_with_me', exists (select 1 from public.matrimony_photo_grants where owner_id = _t and viewer_id = _me),
    'i_share_photos', exists (select 1 from public.matrimony_photo_grants where owner_id = _me and viewer_id = _t))
$$;

/** A discovery card: summary, compatibility, flexible-preference fit and relationship state. */
create or replace function public.matrimony_card(_me public.matrimony_profiles, _t public.matrimony_profiles)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.matrimony_summary(_t) || jsonb_build_object(
    'compatibility', public.matrimony_compat(_me.answers, _t.answers),
    'preference_fit', (select jsonb_build_object('met', met, 'total', total) from public.matrimony_pref_check(_me.preferences, _t)),
    'relationship', public.matrimony_pair_state(_me.user_id, _t.user_id))
$$;

/**
 * The caller's matrimonial profile, checked for the required level:
 *   any    — a profile exists
 *   member — consented and not suspended (active or paused)
 *   active — additionally active
 *   open   — additionally visible in introductions
 */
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
  if p.status <> 'active' then raise exception 'Activate or resume your matrimonial profile first' using errcode = '55000'; end if;
  if _level = 'open' and not p.is_visible then
    raise exception 'Turn on “Appear in introductions” to see and contact suggestions' using errcode = '55000';
  end if;
  return p;
end $$;

create or replace function public.matrimony_by_public_id(_pid uuid)
returns public.matrimony_profiles language plpgsql stable security definer set search_path = public as $$
declare p public.matrimony_profiles;
begin
  select * into p from public.matrimony_profiles where public_id = _pid;
  if not found then raise exception 'This profile is not available' using errcode = 'P0002'; end if;
  return p;
end $$;

create or replace function public.matrimony_throttle(_action text, _max int, _window interval)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.matrimony_rate_events where user_id = auth.uid() and created_at < now() - interval '31 days';
  if (select count(*) from public.matrimony_rate_events where user_id = auth.uid() and action = _action and created_at > now() - _window) >= _max then
    raise exception 'Too many requests. Please wait a little and try again.' using errcode = '54000';
  end if;
  insert into public.matrimony_rate_events (user_id, action) values (auth.uid(), _action);
end $$;

/** Rejects contact details in free text shown to other members. */
create or replace function public.matrimony_check_text(_v text)
returns text language plpgsql immutable as $$
begin
  if _v ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
     or exists (select 1 from regexp_matches(_v, '[0-9][0-9 ()-]{7,}[0-9]', 'g') m where char_length(regexp_replace(m[1], '[^0-9]', '', 'g')) >= 9) then
    raise exception 'For your safety, please do not include phone numbers or email addresses in your profile' using errcode = '22023';
  end if;
  return nullif(btrim(_v), '');
end $$;

-- Single source of truth: user_settings' matrimony columns always reflect matrimony_profiles.
create or replace function public.user_settings_matrimony_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles;
begin
  select * into p from public.matrimony_profiles where user_id = new.user_id;
  new.matrimony_visible := coalesce(p.status = 'active' and p.is_visible and p.suspended_at is null, false);
  new.ancestor_check := coalesce(p.allow_ancestor_check, false);
  new.family_access := exists (select 1 from public.matrimony_family_reps f where f.member_id = new.user_id and f.status = 'accepted');
  new.hide_photos := true; -- photographs are always private; sharing is per introduction
  return new;
end $$;
create trigger user_settings_matrimony_sync before insert or update on public.user_settings
  for each row execute function public.user_settings_matrimony_sync();

create or replace function public.matrimony_sync(_uid uuid)
returns void language sql security definer set search_path = public as $$
  update public.matrimony_profiles set family_involvement = exists (select 1 from public.matrimony_family_reps f where f.member_id = _uid and f.status = 'accepted'),
    updated_at = now() where user_id = _uid;
  update public.user_settings set updated_at = now() where user_id = _uid;
$$;

-- ================================================== 6. profile lifecycle
/** Explicit opt-in. Adult eligibility (18+) is enforced here, not only in the app. */
create or replace function public.matrimony_start(_first_name text, _dob date, _consent boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.matrimony_profiles; name text := btrim(coalesce(_first_name, ''));
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not coalesce(_consent, false) then raise exception 'Please confirm your consent to take part in Kita Matrimony' using errcode = '22023'; end if;
  if exists (select 1 from public.matrimony_restrictions where user_id = uid) then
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
    if p.identity_status in ('pending', 'verified') and p.date_of_birth <> _dob then
      raise exception 'Your date of birth cannot be changed after identity verification has started' using errcode = '55000';
    end if;
    update public.matrimony_profiles set first_name = name, date_of_birth = _dob, consent_at = coalesce(consent_at, now()), updated_at = now()
      where user_id = uid returning * into p;
  else
    insert into public.matrimony_profiles (user_id, date_of_birth, first_name, consent_at, status)
      values (uid, _dob, name, now(), 'draft') returning * into p;
  end if;
  perform public.matrimony_sync(uid);
  return p.public_id;
end $$;

/** Updates any provided profile fields. Validation happens here. */
create or replace function public.matrimony_save_profile(_p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any'); v text; d date; h int;
begin
  if jsonb_typeof(_p) <> 'object' then raise exception 'Invalid profile' using errcode = '22023'; end if;
  if _p ? 'first_name' then
    v := btrim(coalesce(_p ->> 'first_name', ''));
    if char_length(v) not between 2 and 40 or v ~ '[0-9@/\\:<>]' then raise exception 'Please enter a first name of 2–40 letters' using errcode = '22023'; end if;
    p.first_name := v;
  end if;
  if _p ? 'date_of_birth' then
    d := (_p ->> 'date_of_birth')::date;
    if d is distinct from p.date_of_birth then
      if p.identity_status in ('pending', 'verified') then
        raise exception 'Your date of birth cannot be changed after identity verification has started' using errcode = '55000';
      end if;
      if d is null or public.matrimony_age(d) < 18 then raise exception 'Kita Matrimony is only for adults aged 18 and above' using errcode = '22023'; end if;
      if public.matrimony_age(d) > 100 then raise exception 'Please check your date of birth' using errcode = '22023'; end if;
      p.date_of_birth := d;
    end if;
  end if;
  if _p ? 'gender' then
    v := _p ->> 'gender';
    if v is not null and v not in ('female', 'male') then raise exception 'Please choose a valid option' using errcode = '22023'; end if;
    p.gender := v;
  end if;
  if _p ? 'country' then
    v := nullif(btrim(coalesce(_p ->> 'country', '')), '');
    if v is not null and char_length(v) not between 2 and 56 then raise exception 'Please choose your country of residence' using errcode = '22023'; end if;
    p.country := v;
  end if;
  if _p ? 'district' then
    v := nullif(btrim(coalesce(_p ->> 'district', '')), '');
    if v is not null and not v = any(public.matrimony_districts()) then raise exception 'Please choose a district in Sri Lanka' using errcode = '22023'; end if;
    p.district := v;
  end if;
  if coalesce(p.country, '') <> 'Sri Lanka' then p.district := null; end if;
  if _p ? 'height_cm' then
    h := case when jsonb_typeof(_p -> 'height_cm') = 'number' then (_p ->> 'height_cm')::numeric::int end;
    if h is not null and h not between 120 and 230 then raise exception 'Height must be between 120 and 230 cm' using errcode = '22023'; end if;
    p.height_cm := h;
  end if;
  if _p ? 'marital_status' then
    v := _p ->> 'marital_status';
    if v is not null and v not in ('never_married', 'divorced', 'widowed') then raise exception 'Please choose a valid option' using errcode = '22023'; end if;
    p.marital_status := v;
  end if;
  if _p ? 'education' then
    v := _p ->> 'education';
    if v is not null and v not in ('secondary', 'vocational', 'diploma', 'bachelors', 'masters', 'doctorate', 'other') then raise exception 'Please choose a valid option' using errcode = '22023'; end if;
    p.education := v;
  end if;
  if _p ? 'occupation' then
    v := public.matrimony_check_text(_p ->> 'occupation');
    if char_length(coalesce(v, '')) > 80 then raise exception 'Occupation must be 80 characters or fewer' using errcode = '22023'; end if;
    p.occupation := v;
  end if;
  if _p ? 'about' then
    v := public.matrimony_check_text(_p ->> 'about');
    if char_length(coalesce(v, '')) > 1000 then raise exception '“About me” must be 1,000 characters or fewer' using errcode = '22023'; end if;
    p.about := v;
  end if;
  if _p ? 'intentions' then
    v := public.matrimony_check_text(_p ->> 'intentions');
    if char_length(coalesce(v, '')) > 500 then raise exception 'Marriage intentions must be 500 characters or fewer' using errcode = '22023'; end if;
    p.intentions := v;
  end if;
  if _p ? 'languages' then
    p.languages := array(select jsonb_array_elements_text(public.matrimony_text_list(_p -> 'languages',
      array['sri_lankan_malay', 'english', 'sinhala', 'tamil', 'malay', 'arabic', 'urdu', 'other'], 8, 20)));
  end if;
  if _p ? 'shared_sections' then
    p.shared_sections := array(select jsonb_array_elements_text(public.matrimony_text_list(_p -> 'shared_sections',
      array['intentions', 'values', 'faith', 'family', 'career', 'lifestyle', 'communication', 'interests'], 8, 20)));
  end if;
  update public.matrimony_profiles set first_name = p.first_name, date_of_birth = p.date_of_birth, gender = p.gender,
    country = p.country, district = p.district, height_cm = p.height_cm, marital_status = p.marital_status,
    education = p.education, occupation = p.occupation, about = p.about, intentions = p.intentions,
    languages = p.languages, shared_sections = p.shared_sections, updated_at = now()
  where user_id = p.user_id;
end $$;

/** Merges questionnaire answers (null removes an answer). Invalid answers are discarded. */
create or replace function public.matrimony_save_answers(_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any'); merged jsonb;
begin
  if jsonb_typeof(_answers) <> 'object' or (select count(*) from jsonb_object_keys(_answers)) > 60 then
    raise exception 'Invalid answers' using errcode = '22023';
  end if;
  merged := public.matrimony_clean_answers(p.answers || _answers);
  update public.matrimony_profiles set answers = merged, updated_at = now() where user_id = p.user_id;
  return merged;
end $$;

create or replace function public.matrimony_save_preferences(_prefs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any'); clean jsonb := public.matrimony_clean_preferences(_prefs);
begin
  update public.matrimony_profiles set preferences = clean, updated_at = now() where user_id = p.user_id;
  return clean;
end $$;

/** Profile review complete: activates the profile (still hidden until the member turns on visibility). */
create or replace function public.matrimony_activate()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('member');
begin
  if p.gender is null or p.country is null or p.marital_status is null then
    raise exception 'Please complete your profile basics (gender, country and marital status)' using errcode = '22023';
  end if;
  if not p.preferences ? 'gender' or not (p.preferences ? 'age_min' and p.preferences ? 'age_max') then
    raise exception 'Please set the partner you are looking for and an age range' using errcode = '22023';
  end if;
  if public.matrimony_age(p.date_of_birth) < 18 then raise exception 'Kita Matrimony is only for adults aged 18 and above' using errcode = '22023'; end if;
  update public.matrimony_profiles set status = 'active', activated_at = coalesce(activated_at, now()), deactivated_at = null, updated_at = now()
  where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

create or replace function public.matrimony_set_visibility(_visible boolean)
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me(case when _visible then 'active' else 'any' end);
begin
  update public.matrimony_profiles set is_visible = coalesce(_visible, false), updated_at = now() where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

/** Pause hides the profile and stops new interests; existing introductions remain. */
create or replace function public.matrimony_pause()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any');
begin
  if p.status <> 'active' then raise exception 'Only an active profile can be paused' using errcode = '55000'; end if;
  update public.matrimony_profiles set status = 'paused', deactivated_at = now(), updated_at = now() where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

create or replace function public.matrimony_resume()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('member');
begin
  if p.status <> 'paused' then raise exception 'Only a paused profile can be resumed' using errcode = '55000'; end if;
  update public.matrimony_profiles set status = 'active', deactivated_at = null, updated_at = now() where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

/** Preserved preference for the future Kita Roots shared-ancestor check (Phase 5). */
create or replace function public.matrimony_set_ancestor_check(_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any');
begin
  update public.matrimony_profiles set allow_ancestor_check = coalesce(_on, false), updated_at = now() where user_id = p.user_id;
  perform public.matrimony_sync(p.user_id);
end $$;

/** How the caller's profile appears to eligible members. */
create or replace function public.matrimony_preview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any');
begin
  return public.matrimony_summary(p) || jsonb_build_object('answers', public.matrimony_shared_answers(p), 'shared_sections', to_jsonb(p.shared_sections));
end $$;

-- ======================================================== 7. discovery
/**
 * Personalised suggestions. Only mutually eligible members appear: both open, not blocked,
 * two-way gender preference and every essential requirement satisfied in both directions.
 * Members with a live or declined interest, an introduction, or dismissed by the caller are
 * excluded. Paginated (max 24 per page, first 240 results) and rate limited.
 */
create or replace function public.matrimony_discover(_filters jsonb default '{}'::jsonb, _limit int default 12, _offset int default 0)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.matrimony_profiles := public.matrimony_me('open');
  f jsonb := coalesce(_filters, '{}'::jsonb);
  term text := nullif(left(regexp_replace(coalesce(f ->> 'q', ''), '[%_\\]', ' ', 'g'), 60), '');
begin
  perform public.matrimony_throttle('discover', 120, interval '1 hour');
  return query
  select s.card from (
    select public.matrimony_card(me, t) as card, t.activated_at, t.public_id
    from public.matrimony_profiles t
    where t.user_id <> me.user_id
      and t.status = 'active' and t.is_visible and t.suspended_at is null
      and public.matrimony_pair_eligible(me.user_id, t.user_id)
      and not exists (select 1 from public.matrimony_dismissed d where d.user_id = me.user_id and d.target_id = t.user_id)
      and public.matrimony_active_intro(me.user_id, t.user_id) is null
      and not exists (select 1 from public.match_interests i
        where ((i.from_user = me.user_id and i.to_user = t.user_id) or (i.from_user = t.user_id and i.to_user = me.user_id))
          and not (i.status in ('withdrawn', 'ended') and i.updated_at < now() - interval '30 days'))
      and (f ->> 'country' is null or t.country = f ->> 'country')
      and (f ->> 'district' is null or t.district = f ->> 'district')
      and (f ->> 'marital' is null or t.marital_status = f ->> 'marital')
      and (coalesce(jsonb_typeof(f -> 'age_min'), '') <> 'number' or public.matrimony_age(t.date_of_birth) >= (f ->> 'age_min')::numeric)
      and (coalesce(jsonb_typeof(f -> 'age_max'), '') <> 'number' or public.matrimony_age(t.date_of_birth) <= (f ->> 'age_max')::numeric)
      and (coalesce((f ->> 'verified_only')::boolean, false) = false or t.identity_status = 'verified')
      and (term is null or t.occupation ilike '%' || term || '%' or t.about ilike '%' || term || '%' or t.intentions ilike '%' || term || '%')
  ) s
  order by (s.card -> 'compatibility' ->> 'score')::int desc nulls last,
    (s.card -> 'preference_fit' ->> 'met')::int desc, s.activated_at desc nulls last, s.public_id
  limit least(greatest(coalesce(_limit, 12), 1), 24) offset least(greatest(coalesce(_offset, 0), 0), 240);
end $$;

/** Full profile view for an authorised member, including the sections its owner chose to share. */
create or replace function public.matrimony_view(_pid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  if t.user_id = me.user_id then return public.matrimony_preview(); end if;
  if not public.matrimony_can_view(me.user_id, t.user_id) then
    raise exception 'This profile is not available' using errcode = 'P0002';
  end if;
  perform public.matrimony_throttle('view', 300, interval '1 day');
  return public.matrimony_card(me, t) || jsonb_build_object('answers', public.matrimony_shared_answers(t), 'shared_sections', to_jsonb(t.shared_sections));
end $$;

-- ================================================== 8. saved & dismissed
create or replace function public.matrimony_set_saved(_pid uuid, _saved boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  if _saved then
    if not public.matrimony_can_view(me.user_id, t.user_id) then raise exception 'This profile is not available' using errcode = 'P0002'; end if;
    insert into public.matrimony_saved (user_id, target_id) values (me.user_id, t.user_id) on conflict do nothing;
    delete from public.matrimony_dismissed where user_id = me.user_id and target_id = t.user_id;
  else
    delete from public.matrimony_saved where user_id = me.user_id and target_id = t.user_id;
  end if;
end $$;

create or replace function public.matrimony_set_dismissed(_pid uuid, _dismissed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  if t.user_id = me.user_id then raise exception 'This profile is not available' using errcode = 'P0002'; end if;
  if _dismissed then
    insert into public.matrimony_dismissed (user_id, target_id) values (me.user_id, t.user_id) on conflict do nothing;
    delete from public.matrimony_saved where user_id = me.user_id and target_id = t.user_id;
  else
    delete from public.matrimony_dismissed where user_id = me.user_id and target_id = t.user_id;
  end if;
end $$;

/** Saved profiles that are still available under current blocking, suspension, consent and visibility rules. */
create or replace function public.matrimony_saved_list()
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member');
begin
  return query
  select public.matrimony_card(me, t) || jsonb_build_object('saved_at', s.created_at)
  from public.matrimony_saved s join public.matrimony_profiles t on t.user_id = s.target_id
  where s.user_id = me.user_id and public.matrimony_can_view(me.user_id, t.user_id)
  order by s.created_at desc limit 200;
end $$;

create or replace function public.matrimony_dismissed_list()
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member');
begin
  return query
  select jsonb_build_object('public_id', t.public_id, 'first_name', t.first_name, 'age', public.matrimony_age(t.date_of_birth), 'dismissed_at', d.created_at)
  from public.matrimony_dismissed d join public.matrimony_profiles t on t.user_id = d.target_id
  where d.user_id = me.user_id and not public.matrimony_blocked(me.user_id, t.user_id) and t.suspended_at is null
  order by d.created_at desc limit 200;
end $$;

-- ============================================== 9. interests & introductions
create or replace function public.matrimony_lock_pair(_a uuid, _b uuid)
returns void language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended(least(_a, _b)::text || greatest(_a, _b)::text, 6006))
$$;

create or replace function public.matrimony_send_interest(_pid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.matrimony_profiles := public.matrimony_me('open');
  t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
  cur public.match_interests; rid uuid;
begin
  if t.user_id = me.user_id then raise exception 'You cannot send an interest to yourself' using errcode = '22023'; end if;
  perform public.matrimony_throttle('interest', 10, interval '1 day');
  perform public.matrimony_lock_pair(me.user_id, t.user_id);
  if not public.matrimony_pair_eligible(me.user_id, t.user_id) then
    raise exception 'This profile is not available' using errcode = 'P0002';
  end if;
  if public.matrimony_active_intro(me.user_id, t.user_id) is not null then
    raise exception 'You already have an introduction with this member' using errcode = '55000';
  end if;
  if exists (select 1 from public.match_interests where from_user = t.user_id and to_user = me.user_id and status in ('pending', 'accepted')) then
    raise exception 'This member has already expressed interest in you. You can respond under Received interests.' using errcode = '55000';
  end if;
  select * into cur from public.match_interests where from_user = me.user_id and to_user = t.user_id for update;
  if found then
    if cur.status = 'pending' then raise exception 'You have already sent an interest to this member' using errcode = '55000'; end if;
    if cur.status = 'accepted' then raise exception 'You already have an introduction with this member' using errcode = '55000'; end if;
    if cur.status = 'declined' then
      raise exception 'This member has declined a previous interest, so another cannot be sent' using errcode = '55000';
    end if;
    if cur.attempts >= 3 then raise exception 'You cannot send further interests to this member' using errcode = '55000'; end if;
    if cur.updated_at > now() - interval '30 days' then
      raise exception 'You can send another interest 30 days after withdrawing or ending one' using errcode = '55000';
    end if;
    update public.match_interests set status = 'pending', attempts = attempts + 1, created_at = now(), responded_at = null, updated_at = now()
      where id = cur.id returning id into rid;
  else
    insert into public.match_interests (from_user, to_user) values (me.user_id, t.user_id) returning id into rid;
  end if;
  delete from public.matrimony_dismissed where user_id = me.user_id and target_id = t.user_id;
  perform public.notify_user(t.user_id, 'matrimony_interest', 'New interest received',
    'A member has expressed interest in your matrimonial profile.', '/matches?tab=received', null);
  return rid;
end $$;

create or replace function public.matrimony_withdraw_interest(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.match_interests;
begin
  perform public.matrimony_me('any');
  select * into i from public.match_interests where id = _id and from_user = auth.uid();
  if not found then raise exception 'Interest not found' using errcode = 'P0002'; end if;
  perform public.matrimony_lock_pair(i.from_user, i.to_user);
  update public.match_interests set status = 'withdrawn', responded_at = now(), updated_at = now()
    where id = _id and status = 'pending';
  if not found then raise exception 'Only a pending interest can be withdrawn' using errcode = '55000'; end if;
end $$;

/** Only the intended recipient may respond. Acceptance atomically creates the introduction and its private conversation. */
create or replace function public.matrimony_respond_interest(_id uuid, _accept boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.matrimony_profiles := public.matrimony_me(case when _accept then 'active' else 'member' end);
  i public.match_interests; sender public.matrimony_profiles; intro uuid; cid uuid;
begin
  select * into i from public.match_interests where id = _id and to_user = me.user_id;
  if not found then raise exception 'Interest not found' using errcode = 'P0002'; end if;
  perform public.matrimony_lock_pair(i.from_user, i.to_user);
  select * into i from public.match_interests where id = _id for update;
  if i.status <> 'pending' then raise exception 'This interest is no longer pending' using errcode = '55000'; end if;
  if public.matrimony_blocked(i.from_user, i.to_user) then raise exception 'This profile is not available' using errcode = 'P0002'; end if;
  if not _accept then
    update public.match_interests set status = 'declined', responded_at = now(), updated_at = now() where id = _id;
    perform public.notify_user(i.from_user, 'matrimony_declined', 'Interest update',
      'One of your interests was not taken forward.', '/matches?tab=sent', null);
    return null;
  end if;
  select * into sender from public.matrimony_profiles where user_id = i.from_user;
  if not found or sender.suspended_at is not null or sender.status <> 'active' or sender.consent_at is null then
    raise exception 'This member is no longer available' using errcode = 'P0002';
  end if;
  update public.match_interests set status = 'accepted', responded_at = now(), updated_at = now() where id = _id;
  insert into public.matrimony_introductions (user_a, user_b, interest_id)
    values (least(i.from_user, i.to_user), greatest(i.from_user, i.to_user), i.id) returning id into intro;
  insert into public.conversations (kind, introduction_id) values ('matrimony', intro) returning id into cid;
  insert into public.conversation_members (conversation_id, user_id) values (cid, i.from_user), (cid, i.to_user);
  perform public.notify_user(i.from_user, 'matrimony_accepted', 'Interest accepted',
    'Your interest was accepted. You can now begin a private conversation.', '/matches?tab=introductions', null);
  return intro;
end $$;

/** Either participant may end an introduction; no permission from the other is needed. */
create or replace function public.matrimony_end_introduction(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x public.matrimony_introductions; other uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into x from public.matrimony_introductions where id = _id and auth.uid() in (user_a, user_b);
  if not found then raise exception 'Introduction not found' using errcode = 'P0002'; end if;
  perform public.matrimony_lock_pair(x.user_a, x.user_b);
  update public.matrimony_introductions set status = 'ended', ended_at = now(), ended_by = auth.uid()
    where id = _id and status = 'active';
  if not found then raise exception 'This introduction has already ended' using errcode = '55000'; end if;
  other := case when x.user_a = auth.uid() then x.user_b else x.user_a end;
  update public.match_interests set status = 'ended', updated_at = now() where id = x.interest_id;
  update public.conversations set closed_at = now() where introduction_id = _id;
  delete from public.matrimony_photo_grants where (owner_id = x.user_a and viewer_id = x.user_b) or (owner_id = x.user_b and viewer_id = x.user_a);
  if not public.matrimony_blocked(x.user_a, x.user_b) then
    perform public.notify_user(other, 'matrimony_ended', 'Introduction ended', 'One of your introductions has ended.', '/matches?tab=introductions', null);
  end if;
end $$;

/** Received or sent interests, filtered by current blocking, suspension and visibility. */
create or replace function public.matrimony_interests(_box text)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member');
begin
  if _box not in ('received', 'sent') then raise exception 'Invalid list' using errcode = '22023'; end if;
  return query
  select jsonb_build_object('id', i.id, 'status', i.status, 'created_at', i.created_at, 'responded_at', i.responded_at,
      'available', ok.v, 'introduction_id', public.matrimony_active_intro(me.user_id, t.user_id),
      'profile', case when ok.v then public.matrimony_card(me, t) end)
  from public.match_interests i
  join public.matrimony_profiles t on t.user_id = case when _box = 'received' then i.from_user else i.to_user end
  cross join lateral (select public.matrimony_can_view(me.user_id, t.user_id) as v) ok
  where (case when _box = 'received' then i.to_user else i.from_user end) = me.user_id
    and not public.matrimony_blocked(me.user_id, t.user_id)
    and (_box = 'sent' or ok.v or i.status <> 'pending')
    and (_box = 'sent' or i.status in ('pending', 'accepted', 'declined'))
  order by i.updated_at desc limit 100;
end $$;

create or replace function public.matrimony_introductions_list()
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('any');
begin
  return query
  select jsonb_build_object('id', x.id, 'status', x.status, 'created_at', x.created_at, 'ended_at', x.ended_at,
      'ended_by_me', x.ended_by = me.user_id,
      'conversation_id', c.id,
      'unread', (select count(*) from public.messages m join public.conversation_members cm on cm.conversation_id = m.conversation_id and cm.user_id = me.user_id
                 where m.conversation_id = c.id and m.sender_id <> me.user_id and m.created_at > coalesce(cm.last_read_at, '-infinity')),
      'last_message_at', (select max(created_at) from public.messages m where m.conversation_id = c.id),
      'i_share_photos', exists (select 1 from public.matrimony_photo_grants g where g.owner_id = me.user_id and g.viewer_id = t.user_id),
      'they_share_photos', exists (select 1 from public.matrimony_photo_grants g where g.owner_id = t.user_id and g.viewer_id = me.user_id),
      'profile', public.matrimony_summary(t))
  from public.matrimony_introductions x
  join public.matrimony_profiles t on t.user_id = case when x.user_a = me.user_id then x.user_b else x.user_a end
  left join public.conversations c on c.introduction_id = x.id
  where me.user_id in (x.user_a, x.user_b) and not public.matrimony_blocked(x.user_a, x.user_b)
  order by (x.status = 'active') desc, coalesce(x.ended_at, x.created_at) desc limit 100;
end $$;

-- ===================================================== 10. private messaging
-- Conversations are created only by matrimony_respond_interest() after mutual acceptance.
-- Messages are read and written only through these functions; direct table access is revoked.
create or replace function public.matrimony_conversation_check(_cid uuid, _for_send boolean)
returns public.matrimony_introductions language plpgsql stable security definer set search_path = public as $$
declare c public.conversations; x public.matrimony_introductions; other uuid; mp public.matrimony_profiles;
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
    select * into mp from public.matrimony_profiles where user_id = auth.uid();
    if mp.suspended_at is not null then
      raise exception 'Messaging is unavailable while your matrimonial profile is suspended' using errcode = '55000';
    end if;
    select * into mp from public.matrimony_profiles where user_id = other;
    if not found or mp.suspended_at is not null then raise exception 'This member is currently unavailable' using errcode = '55000'; end if;
  end if;
  return x;
end $$;

create or replace function public.matrimony_send_message(_cid uuid, _body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare x public.matrimony_introductions := public.matrimony_conversation_check(_cid, true); other uuid; body text := btrim(coalesce(_body, '')); mid uuid;
begin
  if char_length(body) not between 1 and 2000 then raise exception 'Messages must be between 1 and 2,000 characters' using errcode = '22023'; end if;
  perform public.matrimony_throttle('message', 30, interval '1 minute');
  other := case when x.user_a = auth.uid() then x.user_b else x.user_a end;
  insert into public.messages (conversation_id, sender_id, body) values (_cid, auth.uid(), body) returning id into mid;
  update public.conversation_members set last_read_at = now() where conversation_id = _cid and user_id = auth.uid();
  insert into public.message_events (user_id, conversation_id) values (other, _cid), (auth.uid(), _cid);
  -- One unread notification per conversation; no message content in the preview.
  if not exists (select 1 from public.notifications where user_id = other and kind = 'matrimony_message' and link = '/messages/' || _cid and read_at is null) then
    perform public.notify_user(other, 'matrimony_message', 'New message', 'You have a new message from one of your introductions.', '/messages/' || _cid, null);
  end if;
  return mid;
end $$;

create or replace function public.matrimony_messages(_cid uuid, _before timestamptz default null, _limit int default 50)
returns table (id uuid, mine boolean, body text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.matrimony_conversation_check(_cid, false);
  return query
  select m.id, m.sender_id = auth.uid(), m.body, m.created_at from (
    select * from public.messages
    where conversation_id = _cid and (_before is null or messages.created_at < _before)
    order by messages.created_at desc limit least(greatest(coalesce(_limit, 50), 1), 100)
  ) m order by m.created_at;
end $$;

create or replace function public.matrimony_mark_read(_cid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_conversation_check(_cid, false);
  update public.conversation_members set last_read_at = now() where conversation_id = _cid and user_id = auth.uid();
  update public.notifications set read_at = now() where user_id = auth.uid() and link = '/messages/' || _cid and read_at is null;
end $$;

/** Conversation header. Read receipts are shown only when BOTH members have them enabled. */
create or replace function public.matrimony_conversation(_cid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.matrimony_introductions := public.matrimony_conversation_check(_cid, false); other uuid; t public.matrimony_profiles; c public.conversations;
begin
  other := case when x.user_a = auth.uid() then x.user_b else x.user_a end;
  select * into t from public.matrimony_profiles where user_id = other;
  select * into c from public.conversations where id = _cid;
  return jsonb_build_object('id', _cid, 'introduction_id', x.id, 'status', x.status, 'started_at', x.created_at,
    'closed', x.status <> 'active' or c.closed_at is not null,
    'can_send', x.status = 'active' and c.closed_at is null and t.suspended_at is null
      and (select suspended_at is null from public.matrimony_profiles where user_id = auth.uid()),
    'profile', public.matrimony_summary(t),
    'i_share_photos', exists (select 1 from public.matrimony_photo_grants where owner_id = auth.uid() and viewer_id = other),
    'they_share_photos', exists (select 1 from public.matrimony_photo_grants where owner_id = other and viewer_id = auth.uid()),
    'their_last_read_at', case when coalesce((select read_receipts from public.user_settings where user_id = auth.uid()), false)
        and coalesce((select read_receipts from public.user_settings where user_id = other), false)
      then (select last_read_at from public.conversation_members where conversation_id = _cid and user_id = other) end);
end $$;

create or replace function public.matrimony_conversations()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  return query
  select s.j from (
  select jsonb_build_object('id', c.id, 'introduction_id', x.id, 'status', x.status,
      'closed', x.status <> 'active' or c.closed_at is not null,
      'first_name', t.first_name, 'public_id', t.public_id, 'identity_verified', t.identity_status = 'verified',
      'last_message', (select left(body, 90) from public.messages m where m.conversation_id = c.id order by created_at desc limit 1),
      'last_mine', (select sender_id = auth.uid() from public.messages m where m.conversation_id = c.id order by created_at desc limit 1),
      'last_at', coalesce((select max(created_at) from public.messages m where m.conversation_id = c.id), x.created_at),
      'unread', (select count(*) from public.messages m where m.conversation_id = c.id and m.sender_id <> auth.uid()
                 and m.created_at > coalesce(me.last_read_at, '-infinity'))) as j,
    coalesce((select max(created_at) from public.messages m where m.conversation_id = c.id), x.created_at) as last_at
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id and c.kind = 'matrimony'
  join public.matrimony_introductions x on x.id = c.introduction_id
  join public.matrimony_profiles t on t.user_id = case when x.user_a = auth.uid() then x.user_b else x.user_a end
  where me.user_id = auth.uid() and not public.matrimony_blocked(x.user_a, x.user_b)
  ) s order by s.last_at desc limit 100;
end $$;

create or replace function public.matrimony_unread_total()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id and c.kind = 'matrimony'
  join public.matrimony_introductions x on x.id = c.introduction_id
  join public.messages m on m.conversation_id = c.id
  where me.user_id = auth.uid() and m.sender_id <> auth.uid() and m.created_at > coalesce(me.last_read_at, '-infinity')
    and not public.matrimony_blocked(x.user_a, x.user_b)
$$;

-- ============================================================= 11. blocking
-- Blocking (from matrimony or anywhere else) immediately ends introductions, cancels pending
-- interests, revokes photograph access and removes saved entries in both directions.
create or replace function public.blocks_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.matrimony_introductions set status = 'ended', ended_at = now(), ended_by = new.blocker
    where status = 'active' and user_a = least(new.blocker, new.blocked) and user_b = greatest(new.blocker, new.blocked);
  update public.conversations set closed_at = coalesce(closed_at, now())
    where introduction_id in (select id from public.matrimony_introductions where user_a = least(new.blocker, new.blocked) and user_b = greatest(new.blocker, new.blocked));
  update public.match_interests set status = 'withdrawn', responded_at = now(), updated_at = now()
    where from_user = new.blocker and to_user = new.blocked and status = 'pending';
  update public.match_interests set status = 'declined', responded_at = now(), updated_at = now()
    where from_user = new.blocked and to_user = new.blocker and status = 'pending';
  update public.match_interests set status = 'ended', updated_at = now()
    where status = 'accepted' and ((from_user = new.blocker and to_user = new.blocked) or (from_user = new.blocked and to_user = new.blocker));
  delete from public.matrimony_photo_grants where (owner_id = new.blocker and viewer_id = new.blocked) or (owner_id = new.blocked and viewer_id = new.blocker);
  delete from public.matrimony_saved where (user_id = new.blocker and target_id = new.blocked) or (user_id = new.blocked and target_id = new.blocker);
  return new;
end $$;
create trigger blocks_after_insert after insert on public.blocks for each row execute function public.blocks_after_insert();

create or replace function public.matrimony_block(_pid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('any'); t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  if t.user_id = me.user_id then raise exception 'You cannot block yourself' using errcode = '22023'; end if;
  insert into public.blocks (blocker, blocked) values (me.user_id, t.user_id) on conflict do nothing;
end $$;

create or replace function public.matrimony_unblock(_pid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('any'); t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  delete from public.blocks where blocker = me.user_id and blocked = t.user_id;
end $$;

create or replace function public.matrimony_blocked_list()
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('any');
begin
  return query
  select jsonb_build_object('public_id', t.public_id, 'first_name', t.first_name, 'blocked_at', b.created_at)
  from public.blocks b join public.matrimony_profiles t on t.user_id = b.blocked
  where b.blocker = me.user_id order by b.created_at desc;
end $$;

-- ========================================================= 12. photographs
-- Private bucket `matrimony-photos`, files at <public_id>/<file>. Hidden from every other member
-- unless BOTH have accepted an introduction AND the owner has authorised that specific member.
create or replace function public.matrimony_my_public_id()
returns uuid language sql stable security definer set search_path = public as $$
  select public_id from public.matrimony_profiles where user_id = auth.uid()
$$;

create or replace function public.matrimony_photo_visible(_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.matrimony_photos ph
    join public.matrimony_profiles o on o.user_id = ph.user_id
    where ph.path = _path and o.suspended_at is null and (
      ph.user_id = auth.uid()
      or (exists (select 1 from public.matrimony_photo_grants g where g.owner_id = ph.user_id and g.viewer_id = auth.uid())
          and public.matrimony_active_intro(ph.user_id, auth.uid()) is not null
          and not public.matrimony_blocked(ph.user_id, auth.uid()))))
$$;

create or replace function public.matrimony_add_photo(_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); rid uuid;
begin
  if _path is null or _path !~ ('^' || me.public_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    raise exception 'Invalid photograph' using errcode = '22023';
  end if;
  if (select count(*) from public.matrimony_photos where user_id = me.user_id) >= 6 then
    raise exception 'You can add up to 6 photographs' using errcode = '55000';
  end if;
  insert into public.matrimony_photos (user_id, path, position)
    values (me.user_id, _path, (select coalesce(max(position), 0) + 1 from public.matrimony_photos where user_id = me.user_id)) returning id into rid;
  return rid;
end $$;

/** Removes the record and returns the path so the app can delete the file through the Storage API. */
create or replace function public.matrimony_remove_photo(_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare p text;
begin
  delete from public.matrimony_photos where id = _id and user_id = auth.uid() returning path into p;
  if p is null then raise exception 'Photograph not found' using errcode = 'P0002'; end if;
  return p;
end $$;

create or replace function public.matrimony_my_photos()
returns table (id uuid, path text, "position" int) language sql stable security definer set search_path = public as $$
  select id, path, position from public.matrimony_photos where user_id = auth.uid() order by position
$$;

/** Paths the caller is currently authorised to view for an introduced member (empty otherwise). */
create or replace function public.matrimony_photos_of(_pid uuid)
returns setof text language plpgsql security definer set search_path = public as $$
declare t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  return query select ph.path from public.matrimony_photos ph where ph.user_id = t.user_id and public.matrimony_photo_visible(ph.path) order by ph.position;
end $$;

/** Each participant independently shares or revokes their own photographs for one introduction. */
create or replace function public.matrimony_share_photos(_intro uuid, _share boolean)
returns void language plpgsql security definer set search_path = public as $$
declare x public.matrimony_introductions; other uuid;
begin
  perform public.matrimony_me('member');
  select * into x from public.matrimony_introductions where id = _intro and auth.uid() in (user_a, user_b);
  if not found then raise exception 'Introduction not found' using errcode = 'P0002'; end if;
  other := case when x.user_a = auth.uid() then x.user_b else x.user_a end;
  if _share then
    if x.status <> 'active' then raise exception 'Photographs can only be shared within an active introduction' using errcode = '55000'; end if;
    insert into public.matrimony_photo_grants (owner_id, viewer_id) values (auth.uid(), other) on conflict do nothing;
    if found then
      perform public.notify_user(other, 'matrimony_photos', 'Photographs shared', 'A member you were introduced to has shared their photographs with you.', '/matches?tab=introductions', null);
    end if;
  else
    delete from public.matrimony_photo_grants where owner_id = auth.uid() and viewer_id = other;
  end if;
end $$;

-- ============================================== 13. identity verification
create or replace function public.matrimony_request_verification(_type text, _path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); rid uuid;
begin
  if me.identity_status = 'verified' then raise exception 'Your identity is already verified' using errcode = '55000'; end if;
  if exists (select 1 from public.matrimony_verification_requests where user_id = me.user_id and status = 'pending') then
    raise exception 'You already have a verification request awaiting review' using errcode = '55000';
  end if;
  if _type not in ('nic', 'passport', 'driving_licence') then raise exception 'Please choose a document type' using errcode = '22023'; end if;
  if _path is null or _path !~ ('^' || me.public_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$') then
    raise exception 'Invalid document' using errcode = '22023';
  end if;
  perform public.matrimony_throttle('verification', 3, interval '30 days');
  insert into public.matrimony_verification_requests (user_id, document_type, document_path) values (me.user_id, _type, _path) returning id into rid;
  update public.matrimony_profiles set identity_status = 'pending', updated_at = now() where user_id = me.user_id;
  return rid;
end $$;

/** Withdraws a pending request; returns the document path so the app can delete the file. */
create or replace function public.matrimony_cancel_verification()
returns text language plpgsql security definer set search_path = public as $$
declare p text;
begin
  delete from public.matrimony_verification_requests where user_id = auth.uid() and status = 'pending' returning document_path into p;
  update public.matrimony_profiles set identity_status = 'unverified', updated_at = now() where user_id = auth.uid() and identity_status = 'pending';
  return p;
end $$;

create or replace function public.matrimony_my_verification()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'status', status, 'document_type', document_type, 'note', note,
    'submitted_at', submitted_at, 'reviewed_at', reviewed_at, 'has_document', document_path is not null)
  from public.matrimony_verification_requests where user_id = auth.uid() order by submitted_at desc limit 1
$$;

-- ======================================================= 14. safety reports
/**
 * Report a profile, a message, suspected impersonation or another safety concern. Moderators
 * receive only the report and, for message reports, a copy of that single message.
 */
create or replace function public.matrimony_report(_pid uuid, _kind text, _reason text, _message_id uuid default null, _block boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.matrimony_profiles := public.matrimony_me('any');
  t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
  excerpt text; rid uuid; reason text := btrim(coalesce(_reason, ''));
begin
  if t.user_id = me.user_id then raise exception 'You cannot report yourself' using errcode = '22023'; end if;
  if _kind not in ('profile', 'message', 'impersonation', 'safety', 'other') then raise exception 'Please choose a reason' using errcode = '22023'; end if;
  if char_length(reason) not between 5 and 1000 then raise exception 'Please describe the concern in a few words' using errcode = '22023'; end if;
  -- Only members who have actually encountered the profile can report it.
  if not (public.matrimony_can_view(me.user_id, t.user_id) or public.matrimony_blocked(me.user_id, t.user_id)
      or exists (select 1 from public.match_interests where (from_user = me.user_id and to_user = t.user_id) or (from_user = t.user_id and to_user = me.user_id))
      or exists (select 1 from public.matrimony_introductions where user_a = least(me.user_id, t.user_id) and user_b = greatest(me.user_id, t.user_id))) then
    raise exception 'This profile is not available' using errcode = 'P0002';
  end if;
  if _message_id is not null then
    select m.body into excerpt from public.messages m
    join public.conversation_members cm on cm.conversation_id = m.conversation_id and cm.user_id = me.user_id
    where m.id = _message_id and m.sender_id = t.user_id;
    if excerpt is null then raise exception 'Message not found' using errcode = 'P0002'; end if;
  end if;
  perform public.matrimony_throttle('report', 10, interval '1 day');
  insert into public.matrimony_reports (reporter_id, reported_id, kind, reason, message_id, message_excerpt)
    values (me.user_id, t.user_id, case when _message_id is not null then 'message' else _kind end, reason, _message_id, excerpt)
    returning id into rid;
  if coalesce(_block, false) then insert into public.blocks (blocker, blocked) values (me.user_id, t.user_id) on conflict do nothing; end if;
  return rid;
end $$;

-- ================================================== 15. matrimony moderation
-- Platform moderators and administrators only (user_roles). Organisation roles grant nothing.
create or replace function public.can_moderate_matrimony()
returns boolean language sql stable security definer set search_path = public as $$ select public.is_staff() $$;

create or replace function public.matrimony_require_moderator()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_moderate_matrimony() then
    raise exception 'Only platform moderators can review Kita Matrimony' using errcode = '42501';
  end if;
end $$;

/** Minimum the moderator needs: the report, the single reported message, and a short summary of the reported profile. */
create or replace function public.matrimony_mod_reports(_status text default 'pending')
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('id', r.id, 'kind', r.kind, 'reason', r.reason, 'message_excerpt', r.message_excerpt,
    'status', r.status, 'created_at', r.created_at, 'reviewed_at', r.reviewed_at, 'resolution_note', r.resolution_note,
    'reported', case when t.user_id is not null then jsonb_build_object('public_id', t.public_id, 'first_name', t.first_name,
      'age', public.matrimony_age(t.date_of_birth), 'country', t.country, 'district', t.district, 'status', t.status,
      'suspended', t.suspended_at is not null, 'identity_status', t.identity_status,
      'open_reports', (select count(*) from public.matrimony_reports o where o.reported_id = t.user_id and o.status = 'pending')) end)
  from public.matrimony_reports r
  left join public.matrimony_profiles t on t.user_id = r.reported_id
  where r.status = coalesce(_status, 'pending')
    and r.reporter_id <> auth.uid() and r.reported_id is distinct from auth.uid()
  order by r.created_at limit 200;
end $$;

create or replace function public.matrimony_mod_suspend_user(_uid uuid, _reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.matrimony_profiles set suspended_at = now(), suspension_reason = _reason, updated_at = now() where user_id = _uid and suspended_at is null;
  if found then
    perform public.matrimony_sync(_uid);
    perform public.audit('matrimony.profile_suspended', _uid::text, jsonb_build_object('reason', _reason));
    perform public.notify_user(_uid, 'matrimony_moderation', 'Matrimonial profile suspended',
      'Your matrimonial profile has been suspended following a review. Your community account is not affected.', '/matches/settings', null);
  end if;
end $$;

create or replace function public.matrimony_mod_resolve_report(_id uuid, _decision text, _note text, _suspend boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare r public.matrimony_reports; note text := btrim(coalesce(_note, ''));
begin
  perform public.matrimony_require_moderator();
  if _decision not in ('actioned', 'dismissed') then raise exception 'Unknown decision' using errcode = '22023'; end if;
  if char_length(note) < 5 then raise exception 'Please include a short note' using errcode = '22023'; end if;
  select * into r from public.matrimony_reports where id = _id for update;
  if not found then raise exception 'Report not found' using errcode = 'P0002'; end if;
  if r.reporter_id = auth.uid() or r.reported_id = auth.uid() then
    raise exception 'Another moderator must review a report involving you' using errcode = '42501';
  end if;
  if r.status <> 'pending' then raise exception 'This report has already been reviewed' using errcode = '55000'; end if;
  update public.matrimony_reports set status = _decision, resolution_note = note, reviewed_by = auth.uid(), reviewed_at = now() where id = _id;
  if _decision = 'actioned' and coalesce(_suspend, false) and r.reported_id is not null then
    perform public.matrimony_mod_suspend_user(r.reported_id, note);
  end if;
  perform public.audit('matrimony.report_' || _decision, _id::text, jsonb_build_object('note', note, 'suspended', coalesce(_suspend, false)));
  perform public.notify_user(r.reporter_id, 'matrimony_moderation', 'Report reviewed',
    'Thank you. A moderator has reviewed your report.', '/matches/safety', null);
end $$;

create or replace function public.matrimony_mod_suspend(_pid uuid, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  perform public.matrimony_require_moderator();
  if t.user_id = auth.uid() then raise exception 'You cannot moderate your own profile' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(_reason, ''))) < 5 then raise exception 'Please include a short note' using errcode = '22023'; end if;
  if t.suspended_at is not null then raise exception 'This profile is already suspended' using errcode = '55000'; end if;
  perform public.matrimony_mod_suspend_user(t.user_id, btrim(_reason));
end $$;

create or replace function public.matrimony_mod_reinstate(_pid uuid, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.matrimony_profiles := public.matrimony_by_public_id(_pid);
begin
  perform public.matrimony_require_moderator();
  if t.user_id = auth.uid() then raise exception 'You cannot moderate your own profile' using errcode = '42501'; end if;
  if t.suspended_at is null then raise exception 'This profile is not suspended' using errcode = '55000'; end if;
  update public.matrimony_profiles set suspended_at = null, suspension_reason = null, updated_at = now() where user_id = t.user_id;
  perform public.matrimony_sync(t.user_id);
  perform public.audit('matrimony.profile_reinstated', t.user_id::text, jsonb_build_object('note', _note));
  perform public.notify_user(t.user_id, 'matrimony_moderation', 'Matrimonial profile reinstated',
    'Your matrimonial profile is available again.', '/matches/settings', null);
end $$;

create or replace function public.matrimony_mod_suspended()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('public_id', t.public_id, 'first_name', t.first_name, 'age', public.matrimony_age(t.date_of_birth),
    'country', t.country, 'suspended_at', t.suspended_at, 'reason', t.suspension_reason)
  from public.matrimony_profiles t where t.suspended_at is not null and t.user_id <> auth.uid() order by t.suspended_at desc limit 200;
end $$;

/** Pending verification requests with only what is needed to compare against the document. */
create or replace function public.matrimony_mod_verifications()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.matrimony_require_moderator();
  return query
  select jsonb_build_object('id', r.id, 'document_type', r.document_type, 'document_path', r.document_path, 'submitted_at', r.submitted_at,
    'first_name', t.first_name, 'date_of_birth', t.date_of_birth, 'age', public.matrimony_age(t.date_of_birth),
    'account_name', (select full_name from public.profiles where id = t.user_id), 'gender', t.gender, 'country', t.country)
  from public.matrimony_verification_requests r join public.matrimony_profiles t on t.user_id = r.user_id
  where r.status = 'pending' and r.user_id <> auth.uid() order by r.submitted_at limit 100;
end $$;

/**
 * Records the decision and discards the document reference. The reviewing app deletes the file
 * through the Storage API before calling this (moderators may only read/delete pending documents).
 */
create or replace function public.matrimony_mod_review_verification(_id uuid, _approve boolean, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.matrimony_verification_requests; _n text := nullif(btrim(coalesce(_note, '')), '');
begin
  perform public.matrimony_require_moderator();
  select * into r from public.matrimony_verification_requests where id = _id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if r.user_id = auth.uid() then raise exception 'Another moderator must review your own request' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been reviewed' using errcode = '55000'; end if;
  if not _approve and char_length(coalesce(_n, '')) < 5 then raise exception 'Please include a short note for the member' using errcode = '22023'; end if;
  update public.matrimony_verification_requests set status = case when _approve then 'approved' else 'rejected' end,
    note = _n, reviewed_by = auth.uid(), reviewed_at = now(), document_path = null where id = _id;
  update public.matrimony_profiles set identity_status = case when _approve then 'verified' else 'rejected' end,
    identity_verified_at = case when _approve then now() end, updated_at = now() where user_id = r.user_id;
  perform public.audit(case when _approve then 'matrimony.verification_approved' else 'matrimony.verification_rejected' end, r.user_id::text, jsonb_build_object('note', _n));
  perform public.notify_user(r.user_id, 'matrimony_verification',
    case when _approve then 'Identity verified' else 'Identity verification not approved' end,
    case when _approve then 'Your identity has been verified by a Kita moderator.' else 'Your identity verification was not approved. You can review the note and try again.' end,
    '/matches/verification', null);
end $$;

-- ================================================ 16. family representatives
create or replace function public.matrimony_my_email()
returns text language sql stable security definer set search_path = public, auth as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;

/** Responds identically whether or not the email belongs to an account (no account discovery). */
create or replace function public.matrimony_invite_rep(_email text, _share_profile boolean, _share_introductions boolean, _share_interests boolean)
returns uuid language plpgsql security definer set search_path = public, auth as $$
declare me public.matrimony_profiles := public.matrimony_me('member'); e text := lower(btrim(coalesce(_email, ''))); rid uuid; target uuid;
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 254 then raise exception 'Please enter a valid email address' using errcode = '22023'; end if;
  if e = (select lower(email) from auth.users where id = me.user_id) then raise exception 'You cannot invite yourself' using errcode = '22023'; end if;
  if (select count(*) from public.matrimony_family_reps where member_id = me.user_id and status in ('pending', 'accepted')) >= 2 then
    raise exception 'You can have up to two family representatives' using errcode = '55000';
  end if;
  if exists (select 1 from public.matrimony_family_reps where member_id = me.user_id and lower(rep_email) = e and status in ('pending', 'accepted')) then
    raise exception 'You have already invited this person' using errcode = '55000';
  end if;
  perform public.matrimony_throttle('family_invite', 5, interval '1 day');
  insert into public.matrimony_family_reps (member_id, rep_email, share_profile, share_introductions, share_interests)
    values (me.user_id, e, coalesce(_share_profile, false), coalesce(_share_introductions, false), coalesce(_share_interests, false))
    returning id into rid;
  select id into target from auth.users where lower(email) = e and email_confirmed_at is not null;
  perform public.notify_user(target, 'matrimony_family_invite', 'Family involvement invitation',
    'A Kita Matrimony member has invited you to support their search as a family representative.', '/matches/family', null);
  return rid;
end $$;

create or replace function public.matrimony_my_reps()
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare me public.matrimony_profiles := public.matrimony_me('any');
begin
  return query
  select jsonb_build_object('id', f.id, 'email', f.rep_email, 'status', f.status, 'share_profile', f.share_profile,
    'share_introductions', f.share_introductions, 'share_interests', f.share_interests, 'created_at', f.created_at,
    'responded_at', f.responded_at,
    'name', case when f.status = 'accepted' then (select full_name from public.profiles where id = f.rep_id) end)
  from public.matrimony_family_reps f where f.member_id = me.user_id and f.status in ('pending', 'accepted', 'declined')
  order by f.created_at desc;
end $$;

/** Invitations addressed to the caller's confirmed email, or already accepted by them. */
create or replace function public.matrimony_rep_invitations()
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare e text := public.matrimony_my_email();
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  return query
  select jsonb_build_object('id', f.id, 'status', f.status, 'share_profile', f.share_profile, 'share_introductions', f.share_introductions,
    'share_interests', f.share_interests, 'created_at', f.created_at, 'member_first_name', m.first_name)
  from public.matrimony_family_reps f join public.matrimony_profiles m on m.user_id = f.member_id
  where (f.rep_id = auth.uid() or (f.rep_id is null and e is not null and lower(f.rep_email) = e))
    and f.status in ('pending', 'accepted') and f.member_id <> auth.uid()
  order by f.created_at desc;
end $$;

create or replace function public.matrimony_respond_rep(_id uuid, _accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare f public.matrimony_family_reps; e text := public.matrimony_my_email();
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into f from public.matrimony_family_reps where id = _id for update;
  if not found or f.status <> 'pending' or e is null or lower(f.rep_email) <> e or f.member_id = auth.uid() then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  update public.matrimony_family_reps set status = case when _accept then 'accepted' else 'declined' end,
    rep_id = case when _accept then auth.uid() end, responded_at = now(), updated_at = now() where id = _id;
  perform public.matrimony_sync(f.member_id);
  perform public.notify_user(f.member_id, 'matrimony_family_response',
    case when _accept then 'Family invitation accepted' else 'Family invitation declined' end,
    case when _accept then 'Your family representative accepted your invitation.' else 'Your family representative invitation was declined.' end,
    '/matches/family', null);
end $$;

create or replace function public.matrimony_update_rep(_id uuid, _share_profile boolean, _share_introductions boolean, _share_interests boolean)
returns void language plpgsql security definer set search_path = public as $$
declare f public.matrimony_family_reps;
begin
  update public.matrimony_family_reps set share_profile = coalesce(_share_profile, false), share_introductions = coalesce(_share_introductions, false),
    share_interests = coalesce(_share_interests, false), updated_at = now()
  where id = _id and member_id = auth.uid() and status in ('pending', 'accepted') returning * into f;
  if f.id is null then raise exception 'Representative not found' using errcode = 'P0002'; end if;
  perform public.notify_user(f.rep_id, 'matrimony_family_permissions', 'Sharing permissions updated',
    'A member you support has changed what they share with you.', '/matches/family', null);
end $$;

/** The member may revoke at any time; the representative may step down. */
create or replace function public.matrimony_revoke_rep(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare f public.matrimony_family_reps;
begin
  update public.matrimony_family_reps set status = 'revoked', updated_at = now()
  where id = _id and (member_id = auth.uid() or rep_id = auth.uid()) and status in ('pending', 'accepted') returning * into f;
  if f.id is null then raise exception 'Representative not found' using errcode = 'P0002'; end if;
  perform public.matrimony_sync(f.member_id);
  if f.member_id = auth.uid() then
    perform public.notify_user(f.rep_id, 'matrimony_family_permissions', 'Family access ended', 'A member has ended your family representative access.', '/matches/family', null);
  else
    perform public.notify_user(f.member_id, 'matrimony_family_permissions', 'Family representative stepped down', 'Your family representative has ended their access.', '/matches/family', null);
  end if;
end $$;

/**
 * What an accepted representative may see — only the categories the member chose. Never
 * messages, photographs or questionnaire answers. Representatives cannot act for the member.
 */
create or replace function public.matrimony_family_view(_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.matrimony_family_reps; m public.matrimony_profiles;
begin
  select * into f from public.matrimony_family_reps where id = _id and rep_id = auth.uid() and status = 'accepted';
  if not found then raise exception 'Invitation not found' using errcode = 'P0002'; end if;
  select * into m from public.matrimony_profiles where user_id = f.member_id;
  return jsonb_build_object('id', f.id, 'member_first_name', m.first_name,
    'share_profile', f.share_profile, 'share_introductions', f.share_introductions, 'share_interests', f.share_interests,
    'profile', case when f.share_profile then public.matrimony_summary(m) end,
    'introductions', case when f.share_introductions then (
      select coalesce(jsonb_agg(jsonb_build_object('first_name', t.first_name, 'since', x.created_at) order by x.created_at desc), '[]'::jsonb)
      from public.matrimony_introductions x join public.matrimony_profiles t on t.user_id = case when x.user_a = m.user_id then x.user_b else x.user_a end
      where x.status = 'active' and m.user_id in (x.user_a, x.user_b)) end,
    'interests', case when f.share_interests then jsonb_build_object(
      'received_pending', (select count(*) from public.match_interests where to_user = m.user_id and status = 'pending'),
      'sent_pending', (select count(*) from public.match_interests where from_user = m.user_id and status = 'pending')) end);
end $$;

-- =========================================== 17. Kita Roots integration boundary
/**
 * Placeholder for the Phase 5 shared-ancestor check. It never infers relationships from names and
 * never reports that two members are unrelated. A future implementation must compare only
 * confirmed, authorised family records with explicit consent from both participants.
 */
create or replace function public.matrimony_ancestor_check(_intro uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare x public.matrimony_introductions;
begin
  select * into x from public.matrimony_introductions where id = _intro and auth.uid() in (user_a, user_b) and status = 'active';
  if not found then raise exception 'Introduction not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('available', false, 'reason', 'kita_roots_not_available',
    'both_consented', (select bool_and(allow_ancestor_check) from public.matrimony_profiles where user_id in (x.user_a, x.user_b)));
end $$;

-- ============================================== 18. deletion & account lifecycle
/** Removes the member's matrimonial data. _account: called during full account deletion. */
create or replace function public.matrimony_purge(_uid uuid, _account boolean)
returns void language plpgsql security definer set search_path = public as $$
declare x record;
begin
  for x in select * from public.matrimony_introductions where status = 'active' and _uid in (user_a, user_b) loop
    if not public.matrimony_blocked(x.user_a, x.user_b) then
      perform public.notify_user(case when x.user_a = _uid then x.user_b else x.user_a end, 'matrimony_ended', 'Introduction ended',
        'One of your introductions has ended.', '/matches?tab=introductions', null);
    end if;
  end loop;
  -- Private conversations are removed for both participants.
  delete from public.conversations c where c.kind = 'matrimony'
    and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = _uid);
  delete from public.matrimony_introductions where _uid in (user_a, user_b);
  delete from public.match_interests where _uid in (from_user, to_user);
  delete from public.matrimony_saved where _uid in (user_id, target_id);
  delete from public.matrimony_dismissed where _uid in (user_id, target_id);
  delete from public.matrimony_photo_grants where _uid in (owner_id, viewer_id);
  delete from public.matrimony_photos where user_id = _uid;
  delete from public.matrimony_verification_requests where user_id = _uid;
  delete from public.matrimony_family_reps where member_id = _uid;
  delete from public.matrimony_rate_events where user_id = _uid;
  if _account then
    delete from public.matrimony_family_reps where rep_id = _uid;
    update public.matrimony_reports set reported_id = null, message_excerpt = null where reported_id = _uid;
  end if;
  delete from public.matrimony_profiles where user_id = _uid;
  if not _account then perform public.matrimony_sync(_uid); end if;
end $$;

/**
 * Deletes only the matrimonial profile. Community profile, organisation memberships and event
 * registrations are untouched. Photo and document files are removed by the app first.
 */
create or replace function public.matrimony_delete_profile()
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any');
begin
  if p.suspended_at is not null then
    insert into public.matrimony_restrictions (user_id) values (p.user_id) on conflict do nothing;
  end if;
  perform public.matrimony_purge(p.user_id, false);
  perform public.audit('matrimony.profile_deleted', null, null);
end $$;

/** Returns why the account cannot be deleted yet, or null. Called before any files are removed. */
create or replace function public.account_deletion_check()
returns text language sql stable security definer set search_path = public as $$
  select case when exists (
    select 1 from public.associations a where a.owner_id = auth.uid() and (
      exists (select 1 from public.association_members m where m.association_id = a.id and m.user_id <> auth.uid() and m.status = 'active')
      or exists (select 1 from public.events e where e.association_id = a.id and e.status in ('pending', 'approved'))))
  then 'You own an organisation with members or active events. Transfer ownership before deleting your account.' end
$$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid(); blocker text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  blocker := public.account_deletion_check();
  if blocker is not null then raise exception '%', blocker using errcode = '55000'; end if;
  insert into public.audit_logs (actor_id, action, target) values (null, 'account.deleted', uid::text);
  perform public.matrimony_purge(uid, true);
  -- Organisations with no other members and no active events are removed with their owner.
  delete from public.associations where owner_id = uid;
  delete from auth.users where id = uid;
end $$;

-- ===================================================== 19. RLS & privileges
drop policy if exists "matrimony owner" on public.matrimony_profiles;
drop policy if exists "matrimony discoverable" on public.matrimony_profiles;
drop policy if exists "guardian view" on public.matrimony_profiles;
create policy "matrimony owner read" on public.matrimony_profiles for select to authenticated using (user_id = auth.uid());

drop policy if exists "interests send" on public.match_interests;
drop policy if exists "interests respond" on public.match_interests;
drop policy if exists "messages send" on public.messages;

-- Kept for has_active_matrimony_profile() callers; now means active and not suspended.
create or replace function public.has_active_matrimony_profile()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.matrimony_profiles where user_id = auth.uid() and status = 'active' and suspended_at is null)
$$;

alter table public.matrimony_restrictions enable row level security;
alter table public.matrimony_questions enable row level security;
alter table public.matrimony_introductions enable row level security;
alter table public.message_events enable row level security;
alter table public.matrimony_saved enable row level security;
alter table public.matrimony_dismissed enable row level security;
alter table public.matrimony_photos enable row level security;
alter table public.matrimony_photo_grants enable row level security;
alter table public.matrimony_verification_requests enable row level security;
alter table public.matrimony_reports enable row level security;
alter table public.matrimony_family_reps enable row level security;
alter table public.matrimony_rate_events enable row level security;
create policy "questions readable" on public.matrimony_questions for select to authenticated using (true);
create policy "message events own" on public.message_events for select to authenticated using (user_id = auth.uid());

-- Everything matrimonial is reached through the functions above. Reset Supabase's default grants.
revoke all on public.matrimony_restrictions, public.matrimony_questions, public.matrimony_introductions, public.message_events,
  public.matrimony_saved, public.matrimony_dismissed, public.matrimony_photos, public.matrimony_photo_grants,
  public.matrimony_verification_requests, public.matrimony_reports, public.matrimony_family_reps, public.matrimony_rate_events
  from anon, authenticated;
revoke all on public.matrimony_profiles, public.match_interests, public.conversations, public.conversation_members, public.messages from anon, authenticated;
grant select on public.matrimony_profiles to authenticated;      -- own row only (policy)
grant select on public.matrimony_questions to authenticated;
grant select on public.message_events to authenticated;          -- own events only (policy), for Realtime

do $$
declare f text;
begin
  -- Internal helpers: callable only from other trusted functions.
  foreach f in array array[
    'matrimony_age(date)', 'matrimony_education_rank(text)', 'matrimony_districts()', 'matrimony_text_list(jsonb, text[], int, int)',
    'matrimony_clean_answers(jsonb)', 'matrimony_clean_preferences(jsonb)', 'matrimony_pref_check(jsonb, public.matrimony_profiles)',
    'matrimony_blocked(uuid, uuid)', 'matrimony_is_open(public.matrimony_profiles)', 'matrimony_pair_eligible(uuid, uuid)',
    'matrimony_active_intro(uuid, uuid)', 'matrimony_can_view(uuid, uuid)', 'matrimony_compat(jsonb, jsonb)',
    'matrimony_summary(public.matrimony_profiles)', 'matrimony_shared_answers(public.matrimony_profiles)', 'matrimony_pair_state(uuid, uuid)',
    'matrimony_card(public.matrimony_profiles, public.matrimony_profiles)', 'matrimony_me(text)', 'matrimony_by_public_id(uuid)',
    'matrimony_throttle(text, int, interval)', 'matrimony_check_text(text)', 'user_settings_matrimony_sync()', 'matrimony_sync(uuid)',
    'matrimony_lock_pair(uuid, uuid)', 'matrimony_conversation_check(uuid, boolean)', 'blocks_after_insert()',
    'matrimony_require_moderator()', 'matrimony_mod_suspend_user(uuid, text)', 'matrimony_my_email()', 'matrimony_purge(uuid, boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- Member-facing functions: signed-in members only; each checks authorisation itself.
  foreach f in array array[
    'matrimony_start(text, date, boolean)', 'matrimony_save_profile(jsonb)', 'matrimony_save_answers(jsonb)', 'matrimony_save_preferences(jsonb)',
    'matrimony_activate()', 'matrimony_set_visibility(boolean)', 'matrimony_pause()', 'matrimony_resume()', 'matrimony_set_ancestor_check(boolean)',
    'matrimony_preview()', 'matrimony_discover(jsonb, int, int)', 'matrimony_view(uuid)', 'matrimony_set_saved(uuid, boolean)',
    'matrimony_set_dismissed(uuid, boolean)', 'matrimony_saved_list()', 'matrimony_dismissed_list()', 'matrimony_send_interest(uuid)',
    'matrimony_withdraw_interest(uuid)', 'matrimony_respond_interest(uuid, boolean)', 'matrimony_end_introduction(uuid)',
    'matrimony_interests(text)', 'matrimony_introductions_list()', 'matrimony_send_message(uuid, text)',
    'matrimony_messages(uuid, timestamptz, int)', 'matrimony_mark_read(uuid)', 'matrimony_conversation(uuid)', 'matrimony_conversations()',
    'matrimony_unread_total()', 'matrimony_block(uuid)', 'matrimony_unblock(uuid)', 'matrimony_blocked_list()',
    'matrimony_my_public_id()', 'matrimony_photo_visible(text)', 'matrimony_add_photo(text)', 'matrimony_remove_photo(uuid)',
    'matrimony_my_photos()', 'matrimony_photos_of(uuid)', 'matrimony_share_photos(uuid, boolean)',
    'matrimony_request_verification(text, text)', 'matrimony_cancel_verification()', 'matrimony_my_verification()',
    'matrimony_report(uuid, text, text, uuid, boolean)', 'can_moderate_matrimony()', 'matrimony_mod_reports(text)',
    'matrimony_mod_resolve_report(uuid, text, text, boolean)', 'matrimony_mod_suspend(uuid, text)', 'matrimony_mod_reinstate(uuid, text)',
    'matrimony_mod_suspended()', 'matrimony_mod_verifications()', 'matrimony_mod_review_verification(uuid, boolean, text)',
    'matrimony_invite_rep(text, boolean, boolean, boolean)', 'matrimony_my_reps()', 'matrimony_rep_invitations()',
    'matrimony_respond_rep(uuid, boolean)', 'matrimony_update_rep(uuid, boolean, boolean, boolean)', 'matrimony_revoke_rep(uuid)',
    'matrimony_family_view(uuid)', 'matrimony_ancestor_check(uuid)', 'matrimony_delete_profile()', 'account_deletion_check()',
    'delete_my_account()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ================================================================ 20. storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('matrimony-photos', 'matrimony-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('matrimony-verification', 'matrimony-verification', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Photographs: owners write their own folder; others read only with an active introduction AND the owner's authorisation.
create policy "matrimony photos owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'matrimony-photos' and (storage.foldername(name))[1] = public.matrimony_my_public_id()::text);
create policy "matrimony photos owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'matrimony-photos' and (storage.foldername(name))[1] = public.matrimony_my_public_id()::text);
create policy "matrimony photos read" on storage.objects for select to authenticated
  using (bucket_id = 'matrimony-photos' and ((storage.foldername(name))[1] = public.matrimony_my_public_id()::text or public.matrimony_photo_visible(name)));

-- Identity documents: owner, and moderators only while the request is pending (never their own).
create or replace function public.matrimony_document_reviewable(_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_moderate_matrimony() and exists (
    select 1 from public.matrimony_verification_requests r where r.document_path = _path and r.status = 'pending' and r.user_id <> auth.uid())
$$;
revoke all on function public.matrimony_document_reviewable(text) from public, anon;
grant execute on function public.matrimony_document_reviewable(text) to authenticated;
create policy "matrimony documents owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'matrimony-verification' and (storage.foldername(name))[1] = public.matrimony_my_public_id()::text);
create policy "matrimony documents read" on storage.objects for select to authenticated
  using (bucket_id = 'matrimony-verification' and ((storage.foldername(name))[1] = public.matrimony_my_public_id()::text or public.matrimony_document_reviewable(name)));
create policy "matrimony documents delete" on storage.objects for delete to authenticated
  using (bucket_id = 'matrimony-verification' and ((storage.foldername(name))[1] = public.matrimony_my_public_id()::text or public.matrimony_document_reviewable(name)));

-- =============================================================== 21. realtime
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'message_events') then
    execute 'alter publication supabase_realtime add table public.message_events';
  end if;
end $$;

-- ===================================================== 22. existing data
-- Any pre-existing rows (from the demonstration era) must re-consent and pass validation.
update public.matrimony_profiles set status = 'draft', is_visible = false, hide_photos = true, guardian_user_id = null,
  family_involvement = false, answers = public.matrimony_clean_answers(answers), preferences = public.matrimony_clean_preferences(preferences)
where consent_at is null;
update public.match_interests set status = 'withdrawn', updated_at = now() where status in ('pending', 'accepted');
update public.user_settings set updated_at = now();

notify pgrst, 'reload schema';
