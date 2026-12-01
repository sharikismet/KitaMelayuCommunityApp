-- Kita Melayu — Phase 5: Kita Roots
-- Malay ancestry, genealogy, connected community family trees and family heritage.
-- Apply after 0001–0007. Earlier migrations are never edited; the Phase 1 genealogy tables
-- (family_trees, tree_collaborators, persons, relationships, tree_link_requests) are extended in place
-- and every existing row is preserved.
--
-- Security model
-- * Every genealogy table has Row Level Security enabled and NO direct table privileges for anon or
--   authenticated. Members reach genealogy data only through the SECURITY DEFINER functions below,
--   which check the caller's role in each tree and return only permitted fields. The Phase 1 policies
--   (which exposed every non-private tree and its living people's relationships) are dropped.
-- * Tree roles are owner, editor and viewer. Platform moderators/administrators and organisation
--   roles grant no tree access; moderators see only the snapshot captured with a report.
-- * Relationships are explicit rows. Integrity (same tree, no self links, no duplicates or reversed
--   duplicates, at most two biological parents, no ancestry cycles across the combined cross-tree
--   identity graph) is enforced by triggers under a transaction-level advisory lock, so concurrent
--   edits are serialised. Graph positions are presentation data only (genealogy_layout_prefs).
-- * The relationship engine (genealogy_walk / genealogy_engine / genealogy_relate) is internal.
--   Members call purpose-specific functions (calculator, member comparison, matrimony check) that
--   decide which trees are authorised for that comparison and what may be disclosed.
-- * Living people (and people whose living status is unknown) are protected; minors more so.
--   Nothing about a living person ever leaves its tree through discovery, suggestions or links.

-- ================================================================ 1. infrastructure
create table if not exists public.genealogy_state (id int primary key check (id = 1), version bigint not null default 1);
insert into public.genealogy_state (id) values (1) on conflict do nothing;

/** Graph version: bumped by any change that can affect a relationship calculation (cache invalidation). */
create or replace function public.genealogy_bump()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.genealogy_state set version = version + 1 where id = 1;
  return null;
end $$;

create or replace function public.genealogy_version()
returns bigint language sql stable security definer set search_path = public as $$
  select version from public.genealogy_state where id = 1
$$;

create table public.genealogy_rate_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);
create index on public.genealogy_rate_events (user_id, action, created_at);

create or replace function public.genealogy_throttle(_action text, _max int, _window interval)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.genealogy_rate_events where user_id = auth.uid() and created_at < now() - interval '31 days';
  if (select count(*) from public.genealogy_rate_events where user_id = auth.uid() and action = _action and created_at > now() - _window) >= _max then
    raise exception 'Too many requests. Please wait a little and try again.' using errcode = '54000';
  end if;
  insert into public.genealogy_rate_events (user_id, action) values (auth.uid(), _action);
end $$;

create or replace function public.genealogy_uid()
returns uuid language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in to use Kita Roots' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create or replace function public.genealogy_lock()
returns void language sql as $$ select pg_advisory_xact_lock(55080001) $$;

/** Trimmed text or null; rejects over-long values and strips control characters. */
create or replace function public.genealogy_text(_s text, _max int, _label text default 'Text')
returns text language plpgsql immutable as $$
declare s text := nullif(btrim(regexp_replace(coalesce(_s, ''), '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g')), '');
begin
  if s is not null and char_length(s) > _max then
    raise exception '% must be % characters or fewer', _label, _max using errcode = '22001';
  end if;
  return s;
end $$;

create or replace function public.genealogy_int(_v jsonb, _lo int, _hi int, _label text)
returns int language plpgsql immutable as $$
declare n int;
begin
  if _v is null or jsonb_typeof(_v) = 'null' or _v #>> '{}' = '' then return null; end if;
  begin
    n := (_v #>> '{}')::int;
  exception when others then
    raise exception '% must be a whole number', _label using errcode = '22023';
  end;
  if n < _lo or n > _hi then raise exception '% must be between % and %', _label, _lo, _hi using errcode = '22023'; end if;
  return n;
end $$;

/**
 * Deterministic name normalisation for matching historical spellings (no AI, no external service).
 * Lower-cases, strips accents and punctuation, folds common Sri Lankan Malay / Arabic-origin
 * transliterations (Mohamed/Muhammad/Mohd…, Abdool/Abdul…), and collapses doubled letters.
 */
create or replace function public.genealogy_norm(_s text)
returns text language plpgsql immutable as $$
declare s text := lower(coalesce(_s, ''));
begin
  s := translate(s, 'áàâäãåāéèêëēíìîïīóòôöõōúùûüūýÿçñ', 'aaaaaaaeeeeeiiiiioooooouuuuuyycn');
  s := regexp_replace(s, '[^a-z ]+', ' ', 'g');
  s := regexp_replace(s, '\m(mohamed|mohammed|mohamad|mohammad|muhammed|muhamed|mohd|muhamad|mohomed|mohommed|mahomed|mohamath|mohamadh|mhd|md)\M', 'muhammad', 'g');
  s := regexp_replace(s, '\m(abdool|abdhul|abdul|abdur|abdus|abd)\M', 'abdul', 'g');
  s := replace(replace(replace(replace(s, 'ph', 'f'), 'dh', 'd'), 'kh', 'k'), 'th', 't');
  s := replace(replace(s, 'oo', 'u'), 'ee', 'i');
  s := regexp_replace(s, '([a-z])\1+', '\1', 'g');
  s := replace(s, 'ae', 'ai');
  s := regexp_replace(btrim(s), '\s+', ' ', 'g');
  return nullif(s, '');
end $$;

create or replace function public.genealogy_tokens(_s text)
returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct t), '{}') from unnest(string_to_array(public.genealogy_norm(_s), ' ')) t
  where t is not null and char_length(t) > 1 and t not in ('bin', 'binti', 'binte', 'bte', 'bt', 'al', 'el', 'ul', 'van', 'der', 'de', 'and')
$$;

-- ================================================================ 2. extend Phase 1 tables
-- ---------------------------------------------------------------- family trees
alter table public.family_trees
  add column if not exists description text,
  add column if not exists cover_path text,
  add column if not exists branch text not null default 'combined',
  add column if not exists status text not null default 'active',
  add column if not exists network_participation boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();
alter table public.family_trees add constraint family_trees_branch_check check (branch in ('maternal', 'paternal', 'combined', 'other'));
alter table public.family_trees add constraint family_trees_status_check check (status in ('active', 'archived'));
alter table public.family_trees add constraint family_trees_text_check
  check (char_length(name) between 1 and 120 and coalesce(char_length(description), 0) <= 2000) not valid;
-- No public trees: discovery is per authorised deceased record, never a whole tree.
update public.family_trees set is_private = true where not is_private;
alter table public.family_trees add constraint family_trees_private_check check (is_private);

-- ---------------------------------------------------------------- collaborators
alter table public.tree_collaborators
  add column if not exists role text not null default 'viewer',
  add column if not exists can_export boolean not null default false,
  add column if not exists added_by uuid references auth.users (id) on delete set null,
  add column if not exists created_at timestamptz not null default now();
update public.tree_collaborators set role = 'editor' where can_edit;
alter table public.tree_collaborators add constraint tree_collaborators_role_check check (role in ('editor', 'viewer'));
create index if not exists tree_collaborators_user_idx on public.tree_collaborators (user_id);

-- ---------------------------------------------------------------- persons
alter table public.persons
  add column if not exists middle_names text,
  add column if not exists birth_surname text,
  add column if not exists alt_names text[] not null default '{}',
  add column if not exists gender text,
  add column if not exists birth_month smallint,
  add column if not exists birth_day smallint,
  add column if not exists birth_qual text,
  add column if not exists birth_year_to int,
  add column if not exists death_month smallint,
  add column if not exists death_day smallint,
  add column if not exists death_qual text,
  add column if not exists death_year_to int,
  add column if not exists living_status text not null default 'unknown',
  add column if not exists birth_place text,
  add column if not exists death_place text,
  add column if not exists burial_place text,
  add column if not exists residence_country text,
  add column if not exists ancestral_country text,
  add column if not exists ancestral_district text,
  add column if not exists ancestral_village text,
  add column if not exists occupation text,
  add column if not exists education text,
  add column if not exists languages text[] not null default '{}',
  add column if not exists biography text,
  add column if not exists notes text,
  add column if not exists photo_item uuid,
  add column if not exists discoverable boolean not null default false,
  add column if not exists restricted boolean not null default false,
  add column if not exists restricted_by text,
  add column if not exists living_consent text not null default 'basic_only',
  add column if not exists is_minor boolean not null default false,
  add column if not exists created_by uuid references auth.users (id) on delete set null,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists version int not null default 1,
  add column if not exists name_keys text[] not null default '{}',
  add column if not exists given_key text,
  add column if not exists surname_key text,
  add column if not exists place_doc tsvector;
update public.persons set living_status = 'deceased' where not is_living;
alter table public.persons
  add constraint persons_gender_check check (gender in ('female', 'male', 'other')),
  add constraint persons_living_check check (living_status in ('living', 'deceased', 'unknown')),
  add constraint persons_consent_check check (living_consent in ('basic_only', 'self', 'consented', 'guardian')),
  add constraint persons_restricted_by_check check (restricted_by in ('subject', 'owner', 'moderator')),
  add constraint persons_qual_check check (coalesce(birth_qual, 'exact') in ('exact', 'about', 'before', 'after', 'between') and coalesce(death_qual, 'exact') in ('exact', 'about', 'before', 'after', 'between')),
  add constraint persons_dates_check check (
    (birth_month is null or birth_month between 1 and 12) and (birth_day is null or birth_day between 1 and 31)
    and (death_month is null or death_month between 1 and 12) and (death_day is null or death_day between 1 and 31)
    and (birth_year is null or birth_year between 1000 and 2200) and (death_year is null or death_year between 1000 and 2200)
    and (birth_year is null or death_year is null or death_year >= birth_year)) not valid,
  add constraint persons_text_check check (char_length(given_name) between 1 and 80 and coalesce(char_length(biography), 0) <= 8000 and coalesce(char_length(notes), 0) <= 8000) not valid,
  -- Only deceased, unrestricted records may ever be discoverable.
  add constraint persons_discoverable_check check (not discoverable or (living_status = 'deceased' and not restricted));
create index if not exists persons_name_keys_idx on public.persons using gin (name_keys);
create index if not exists persons_place_doc_idx on public.persons using gin (place_doc);
create index if not exists persons_linked_idx on public.persons (linked_user_id) where linked_user_id is not null;
create index if not exists persons_discoverable_idx on public.persons (surname_key) where discoverable;

-- ---------------------------------------------------------------- relationships
alter table public.relationships drop constraint if exists relationships_kind_check;
alter table public.relationships
  add column if not exists subtype text,
  add column if not exists label text,
  add column if not exists status text not null default 'unconfirmed',
  add column if not exists start_year int,
  add column if not exists end_year int,
  add column if not exists notes text,
  add column if not exists dispute_note text,
  add column if not exists created_by uuid references auth.users (id) on delete set null,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists confirmed_by uuid references auth.users (id) on delete set null,
  add column if not exists confirmed_at timestamptz,
  add column if not exists version int not null default 1;
update public.relationships set subtype = case kind when 'parent_of' then 'biological' else 'spouse' end where subtype is null;
update public.relationships set status = 'family_confirmed', confirmed_at = now() where confirmed and status = 'unconfirmed';
alter table public.relationships alter column subtype set not null;
alter table public.relationships
  add constraint relationships_status_check check (status in ('unconfirmed', 'family_confirmed', 'document_supported', 'disputed')),
  add constraint relationships_kind_subtype_check check (
    (kind = 'parent_of' and subtype in ('biological', 'adoptive', 'step', 'foster', 'guardian'))
    or (kind = 'spouse_of' and subtype in ('spouse', 'former_spouse'))
    or (kind = 'sibling_of' and subtype in ('full', 'half', 'unspecified', 'step', 'adoptive'))
    or (kind = 'other' and subtype = 'other' and label is not null));
-- Earlier versions allowed relationships between people in different trees. Keep them, but exclude
-- them from every calculation until an owner reviews them.
update public.relationships r set status = 'disputed',
  dispute_note = 'Recorded by an earlier version between people in different family trees. Review or remove it.'
where exists (select 1 from public.persons p where p.id in (r.person_a, r.person_b) and p.tree_id <> r.tree_id);
-- Exact or reversed duplicates from the earlier version (kept: the first row).
with d as (
  select r.ctid from public.relationships r
  where exists (select 1 from public.relationships o where o.kind = r.kind and o.ctid < r.ctid and (
    (o.person_a = r.person_a and o.person_b = r.person_b)
    or (r.kind <> 'parent_of' and o.person_a = r.person_b and o.person_b = r.person_a)))
)
delete from public.relationships where ctid in (select ctid from d);
create unique index if not exists relationships_parent_unique on public.relationships (person_a, person_b) where kind = 'parent_of';
create unique index if not exists relationships_pair_unique on public.relationships (least(person_a, person_b), greatest(person_a, person_b), kind) where kind <> 'parent_of';
create index if not exists relationships_a_idx on public.relationships (person_a);
create index if not exists relationships_b_idx on public.relationships (person_b);
create index if not exists relationships_tree_idx on public.relationships (tree_id);

-- ---------------------------------------------------------------- cross-tree link requests
alter table public.tree_link_requests
  add column if not exists source_tree uuid references public.family_trees (id) on delete cascade,
  add column if not exists target_tree uuid references public.family_trees (id) on delete cascade,
  add column if not exists status text not null default 'pending',
  add column if not exists message text,
  add column if not exists thread jsonb not null default '[]',
  add column if not exists source_allows boolean not null default false,
  add column if not exists target_allows boolean not null default false,
  add column if not exists source_decided_by uuid references auth.users (id) on delete set null,
  add column if not exists source_decided_at timestamptz,
  add column if not exists target_decided_by uuid references auth.users (id) on delete set null,
  add column if not exists target_decided_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();
update public.tree_link_requests r set source_tree = (select tree_id from public.persons where id = r.from_person),
  target_tree = (select tree_id from public.persons where id = r.to_person) where source_tree is null;
-- Earlier approvals were never consent-checked: every existing request must be re-approved.
update public.tree_link_requests set approved_by_source = false, approved_by_target = false, status = 'pending';
alter table public.tree_link_requests add constraint tree_link_requests_status_check
  check (status in ('pending', 'info_requested', 'approved', 'declined', 'cancelled', 'revoked'));
create unique index if not exists tree_link_requests_open_unique on public.tree_link_requests
  (least(from_person, to_person), greatest(from_person, to_person)) where status in ('pending', 'info_requested');

-- ================================================================ 3. new tables
/** Confirmed cross-tree identity links: two independently recorded persons are the same individual. */
create table public.genealogy_person_links (
  id uuid primary key default gen_random_uuid(),
  person_a uuid not null references public.persons (id) on delete cascade,
  person_b uuid not null references public.persons (id) on delete cascade,
  request_id uuid references public.tree_link_requests (id) on delete set null,
  status text not null default 'confirmed' check (status in ('confirmed', 'disputed', 'revoked')),
  -- Each side's owner separately authorises use of the link in relationship comparisons.
  a_allows boolean not null default false,
  b_allows boolean not null default false,
  allow_comparison boolean generated always as (a_allows and b_allows) stored,
  dispute_note text,
  disputed_by text check (disputed_by in ('owner', 'moderator')),
  disputed_by_user uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (person_a < person_b)
);
create unique index genealogy_person_links_active on public.genealogy_person_links (person_a, person_b) where status <> 'revoked';
create index on public.genealogy_person_links (person_b);

/** Account-to-person claims. A confirmed claim needs the account holder's consent and the tree owner's approval. */
create table public.genealogy_claims (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.persons (id) on delete cascade,
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  initiated_by text not null check (initiated_by in ('member', 'owner')),
  status text not null check (status in ('pending_owner', 'pending_member', 'confirmed', 'declined', 'revoked', 'cancelled')),
  note text,
  invited_by uuid references auth.users (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index genealogy_claims_person_active on public.genealogy_claims (person_id) where status in ('pending_owner', 'pending_member', 'confirmed');
create unique index genealogy_claims_tree_user_active on public.genealogy_claims (tree_id, user_id) where status in ('pending_owner', 'pending_member', 'confirmed');
create index on public.genealogy_claims (user_id);

create table public.tree_invitations (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  email text not null,
  invitee_id uuid references auth.users (id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  can_export boolean not null default false,
  message text,
  invited_by uuid references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create unique index tree_invitations_open on public.tree_invitations (tree_id, lower(email)) where status = 'pending';
create index on public.tree_invitations (invitee_id);

create table public.tree_ownership_transfers (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  from_user uuid references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  note text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create unique index tree_ownership_transfers_open on public.tree_ownership_transfers (tree_id) where status = 'pending';

create table public.genealogy_sources (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  kind text not null check (kind in ('family_record', 'photograph', 'birth_record', 'marriage_record', 'death_record', 'letter',
    'cemetery_record', 'oral_history', 'community_archive', 'other')),
  title text not null check (char_length(title) between 2 and 200),
  citation text check (char_length(citation) <= 2000),
  notes text check (char_length(notes) <= 4000),
  archive_item uuid,
  -- May its title/citation be used as matching evidence for this tree's discoverable records?
  shareable boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.genealogy_sources (tree_id);

create table public.genealogy_citations (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.genealogy_sources (id) on delete cascade,
  target_type text not null check (target_type in ('person', 'relationship', 'event')),
  target_id uuid not null,
  note text check (char_length(note) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (source_id, target_type, target_id)
);
create index on public.genealogy_citations (target_id);

/** Revision history for significant genealogy changes. Never overwritten. */
create table public.genealogy_revisions (
  id bigint generated always as identity primary key,
  tree_id uuid not null,
  entity text not null,
  entity_id uuid not null,
  action text not null,
  actor_id uuid references auth.users (id) on delete set null,
  before jsonb,
  after jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index on public.genealogy_revisions (tree_id, created_at desc);
create index on public.genealogy_revisions (entity_id);

create table public.genealogy_places (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  kind text not null default 'origin' check (kind in ('origin', 'ancestral_home', 'residence', 'migration', 'burial', 'worship', 'other')),
  name text not null check (char_length(name) between 1 and 160),
  historical_name text check (char_length(historical_name) <= 160),
  country text check (char_length(country) <= 80),
  province text check (char_length(province) <= 80),
  district text check (char_length(district) <= 80),
  town text check (char_length(town) <= 120),
  year int check (year between 1000 and 2200),
  year_to int check (year_to between 1000 and 2200),
  qual text check (qual in ('exact', 'about', 'before', 'after', 'between')),
  notes text check (char_length(notes) <= 4000),
  source text check (char_length(source) <= 1000),
  lat numeric(8, 5) check (lat between -90 and 90),
  lng numeric(8, 5) check (lng between -180 and 180),
  person_id uuid references public.persons (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.genealogy_places (tree_id);

create table public.genealogy_events (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  kind text not null check (kind in ('birth', 'marriage', 'death', 'migration', 'education', 'occupation', 'gathering', 'achievement', 'religious', 'other')),
  title text not null check (char_length(title) between 2 and 160),
  description text check (char_length(description) <= 4000),
  year int check (year between 1000 and 2200),
  month smallint check (month between 1 and 12),
  day smallint check (day between 1 and 31),
  qual text check (qual in ('exact', 'about', 'before', 'after', 'between')),
  year_to int check (year_to between 1000 and 2200),
  place text check (char_length(place) <= 160),
  place_from text check (char_length(place_from) <= 160),
  place_to text check (char_length(place_to) <= 160),
  place_id uuid references public.genealogy_places (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.genealogy_events (tree_id);
create table public.genealogy_event_people (
  event_id uuid not null references public.genealogy_events (id) on delete cascade,
  person_id uuid not null references public.persons (id) on delete cascade,
  primary key (event_id, person_id)
);
create index on public.genealogy_event_people (person_id);

create table public.genealogy_archive_items (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  kind text not null check (kind in ('photo', 'letter', 'document', 'biography', 'memory', 'oral_history', 'other')),
  album text check (char_length(album) <= 80),
  title text not null check (char_length(title) between 2 and 160),
  description text check (char_length(description) <= 4000),
  body text check (char_length(body) <= 20000),
  file_path text unique,
  mime text,
  size_bytes int check (size_bytes between 1 and 15728640),
  year int check (year between 1000 and 2200),
  year_to int check (year_to between 1000 and 2200),
  qual text check (qual in ('exact', 'about', 'before', 'after', 'between')),
  place text check (char_length(place) <= 160),
  visibility text not null default 'collaborators' check (visibility in ('collaborators', 'editors')),
  depicts_living boolean not null default false,
  consent_basis text check (consent_basis in ('consented', 'self', 'guardian')),
  contributed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not depicts_living or consent_basis is not null)
);
create index on public.genealogy_archive_items (tree_id);
create table public.genealogy_archive_links (
  item_id uuid not null references public.genealogy_archive_items (id) on delete cascade,
  target_type text not null check (target_type in ('person', 'event', 'place')),
  target_id uuid not null,
  primary key (item_id, target_type, target_id)
);
create index on public.genealogy_archive_links (target_id);
alter table public.persons add constraint persons_photo_item_fkey foreign key (photo_item) references public.genealogy_archive_items (id) on delete set null;
alter table public.genealogy_sources add constraint genealogy_sources_archive_fkey foreign key (archive_item) references public.genealogy_archive_items (id) on delete set null;
alter table public.family_trees add column if not exists reference_person uuid references public.persons (id) on delete set null;

/** Files awaiting deletion; marked done only once the storage object is confirmed absent. */
create table public.genealogy_file_cleanup (
  path text primary key,
  tree_id uuid,
  queued_by uuid references auth.users (id) on delete set null,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  last_attempt_at timestamptz,
  confirmed_at timestamptz
);

/** Persistent potential-match suggestions between one of a member's deceased records and a discoverable record elsewhere. */
create table public.genealogy_suggestions (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.persons (id) on delete cascade,
  candidate_id uuid not null references public.persons (id) on delete cascade,
  reasons jsonb not null default '[]',
  strength text not null check (strength in ('possible', 'strong')),
  status text not null default 'new' check (status in ('new', 'dismissed', 'requested', 'linked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, candidate_id),
  check (person_id <> candidate_id)
);
create index on public.genealogy_suggestions (candidate_id);

/** "How are we related?" — consent-based member-to-member comparisons. */
create table public.genealogy_comparisons (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'revoked')),
  requester_shares_path boolean not null default false,
  recipient_shares_path boolean not null default false,
  result jsonb,
  result_version bigint,
  computed_at timestamptz,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> recipient_id)
);
create unique index genealogy_comparisons_open on public.genealogy_comparisons (least(requester_id, recipient_id), greatest(requester_id, recipient_id))
  where status in ('pending', 'accepted');

/** Consent to the shared-ancestor check for one specific matrimonial introduction. */
create table public.matrimony_ancestor_consents (
  introduction_id uuid not null references public.matrimony_introductions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (introduction_id, user_id)
);

create table public.genealogy_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('false_identity', 'incorrect_record', 'unauthorised_personal_info', 'inappropriate_media',
    'privacy_violation', 'abusive_contribution', 'fraudulent_ancestor_claim', 'disputed_connection', 'other')),
  target_type text not null check (target_type in ('person', 'relationship', 'link', 'claim', 'archive', 'tree')),
  target_id uuid not null,
  tree_id uuid,
  details text check (char_length(details) <= 2000),
  -- Minimal context captured at report time; cleared by the retention sweep (see genealogy_retention_sweep).
  snapshot jsonb,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  action text,
  resolution text,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.genealogy_reports (status, created_at);

/** Requests by a linked person about their own record: correction, removal or restriction. */
create table public.genealogy_subject_requests (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.persons (id) on delete cascade,
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  requester_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('correction', 'removal', 'restriction')),
  details text check (char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn')),
  response text check (char_length(response) <= 2000),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

/** Presentation-only layout preferences. Never used to infer relationships. */
create table public.genealogy_layout_prefs (
  user_id uuid not null references auth.users (id) on delete cascade,
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  prefs jsonb not null default '{}' check (octet_length(prefs::text) <= 4096),
  updated_at timestamptz not null default now(),
  primary key (user_id, tree_id)
);
