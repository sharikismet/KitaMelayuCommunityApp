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

-- ================================================================ 4. integrity triggers
/** Keeps derived search keys and the legacy is_living flag in sync. Unknown status is treated as living. */
create or replace function public.genealogy_person_prepare()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.tree_id <> old.tree_id then
    raise exception 'A family member cannot be moved to another tree' using errcode = '23514';
  end if;
  new.is_living := new.living_status <> 'deceased';
  if new.living_status <> 'deceased' then new.discoverable := false; end if;
  if new.restricted then new.discoverable := false; end if;
  new.given_key := (select t from unnest(string_to_array(public.genealogy_norm(new.given_name), ' ')) with ordinality u(t, i)
    where t not in ('bin', 'binti', 'binte', 'bte', 'bt') order by i limit 1);
  new.surname_key := public.genealogy_norm(new.surname);
  new.name_keys := (select coalesce(array_agg(distinct k), '{}') from (
    select unnest(public.genealogy_tokens(new.given_name)) k
    union all select unnest(public.genealogy_tokens(new.middle_names))
    union all select unnest(public.genealogy_tokens(new.surname))
    union all select unnest(public.genealogy_tokens(new.birth_surname))
    union all select unnest(public.genealogy_tokens(array_to_string(new.alt_names, ' ')))) x);
  new.place_doc := to_tsvector('simple', coalesce(public.genealogy_norm(concat_ws(' ', new.birth_place, new.death_place, new.burial_place,
    new.ancestral_country, new.ancestral_district, new.ancestral_village, new.ancestral_place)), ''));
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.version := old.version + 1;
    -- Authorship is immutable, except that deleting the contributor's account anonymises it (FK SET NULL).
    new.created_by := case when new.created_by is null then null else old.created_by end;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists persons_prepare on public.persons;
create trigger persons_prepare before insert or update on public.persons for each row execute function public.genealogy_person_prepare();
update public.persons set given_name = given_name; -- backfill search keys

/**
 * Is _anc an ancestor of (or the same individual as) _of in the combined genealogy graph?
 * Integrity check only (returns a boolean, never data): follows every parent edge of every subtype
 * and every non-revoked identity link or shared account claim, across all trees.
 */
create or replace function public.genealogy_is_ancestor(_anc uuid, _of uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive up(node) as (
    select _of
    union
    select x.node from up cross join lateral (
      select r.person_a as node from public.relationships r where r.kind = 'parent_of' and r.person_b = up.node
      union all
      select case when l.person_a = up.node then l.person_b else l.person_a end from public.genealogy_person_links l
        where l.status <> 'revoked' and up.node in (l.person_a, l.person_b)
      union all
      select p2.id from public.persons p1 join public.persons p2 on p2.linked_user_id = p1.linked_user_id and p2.id <> p1.id
        where p1.id = up.node
    ) x
  )
  select exists (select 1 from up where node = _anc)
$$;

create or replace function public.genealogy_relationship_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare ta uuid; tb uuid; n int;
begin
  if new.person_a = new.person_b then raise exception 'A person cannot be related to themselves' using errcode = '23514'; end if;
  select tree_id into ta from public.persons where id = new.person_a;
  select tree_id into tb from public.persons where id = new.person_b;
  if ta is distinct from new.tree_id or tb is distinct from new.tree_id then
    raise exception 'Both people must belong to this family tree. Records in different trees are connected through a family connection request.' using errcode = '23514';
  end if;
  -- Serialise structural changes so concurrent edits cannot jointly create a cycle.
  perform public.genealogy_lock();
  if new.kind = 'parent_of' then
    if tg_op = 'INSERT' or new.person_a <> old.person_a or new.person_b <> old.person_b or new.kind <> old.kind then
      if public.genealogy_is_ancestor(new.person_b, new.person_a) then
        raise exception 'This would make someone their own ancestor (including through connected family trees)' using errcode = '23514';
      end if;
    end if;
    if new.subtype = 'biological' and new.status <> 'disputed' then
      select count(*) into n from public.relationships
      where kind = 'parent_of' and subtype = 'biological' and status <> 'disputed' and person_b = new.person_b and id <> new.id;
      if n >= 2 then
        raise exception 'Two biological parents are already recorded for this person. Mark one as disputed or record another kind of parent.' using errcode = '23514';
      end if;
    end if;
  end if;
  new.confirmed := new.status in ('family_confirmed', 'document_supported');
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.version := old.version + 1;
    new.created_by := case when new.created_by is null then null else old.created_by end;
  end if;
  return new;
end $$;
drop trigger if exists relationships_guard on public.relationships;
create trigger relationships_guard before insert or update on public.relationships for each row execute function public.genealogy_relationship_guard();

create or replace function public.genealogy_link_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare ta uuid; tb uuid;
begin
  if new.status = 'revoked' then return new; end if;
  if tg_op = 'INSERT' or old.status = 'revoked' then
    select tree_id into ta from public.persons where id = new.person_a;
    select tree_id into tb from public.persons where id = new.person_b;
    if ta = tb then raise exception 'Both records are in the same family tree. Edit that tree instead of linking it to itself.' using errcode = '23514'; end if;
    perform public.genealogy_lock();
    if public.genealogy_is_ancestor(new.person_a, new.person_b) or public.genealogy_is_ancestor(new.person_b, new.person_a) then
      raise exception 'These records are already connected as ancestor and descendant (or as the same person). Linking them would create an ancestry cycle.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger genealogy_person_links_guard before insert or update on public.genealogy_person_links for each row execute function public.genealogy_link_guard();

create or replace function public.genealogy_collab_sync()
returns trigger language plpgsql as $$
begin
  new.can_edit := new.role = 'editor';
  return new;
end $$;
drop trigger if exists tree_collaborators_sync on public.tree_collaborators;
create trigger tree_collaborators_sync before insert or update on public.tree_collaborators for each row execute function public.genealogy_collab_sync();

/** Revision history for persons and relationships (before/after, actor, time). */
create or replace function public.genealogy_revision_log()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare b jsonb; a jsonb; _tree uuid; _id uuid;
  drop_keys text[] := array['name_keys', 'given_key', 'surname_key', 'place_doc', 'version', 'updated_at', 'is_living', 'confirmed'];
begin
  if tg_op = 'DELETE' then
    _tree := old.tree_id; _id := old.id; b := to_jsonb(old) - drop_keys;
    -- Rows removed because their whole tree is being deleted need no history.
    if not exists (select 1 from public.family_trees where id = _tree) then return null; end if;
  else
    _tree := new.tree_id; _id := new.id; a := to_jsonb(new) - drop_keys;
    if tg_op = 'UPDATE' then b := to_jsonb(old) - drop_keys; end if;
    if a = b then return null; end if;
  end if;
  insert into public.genealogy_revisions (tree_id, entity, entity_id, action, actor_id, before, after, note)
  values (_tree, case tg_table_name when 'persons' then 'person' else 'relationship' end, _id, lower(tg_op),
    -- During account deletion the actor no longer exists; the revision is kept, anonymised.
    (select id from auth.users where id = auth.uid()), b, a,
    nullif(current_setting('genealogy.note', true), ''));
  return null;
end $$;
create trigger persons_revisions after insert or update or delete on public.persons for each row execute function public.genealogy_revision_log();
create trigger relationships_revisions after insert or update or delete on public.relationships for each row execute function public.genealogy_revision_log();

-- Any change that can alter a relationship calculation bumps the graph version.
create trigger relationships_bump after insert or update or delete on public.relationships for each statement execute function public.genealogy_bump();
create trigger persons_bump after insert or update or delete on public.persons for each statement execute function public.genealogy_bump();
create trigger person_links_bump after insert or update or delete on public.genealogy_person_links for each statement execute function public.genealogy_bump();
create trigger family_trees_bump after update or delete on public.family_trees for each statement execute function public.genealogy_bump();
create trigger collaborators_bump after insert or update or delete on public.tree_collaborators for each statement execute function public.genealogy_bump();

/** Citations and archive links point at several kinds of target; remove them with the target. */
create or replace function public.genealogy_target_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.genealogy_citations where target_id = old.id;
  delete from public.genealogy_archive_links where target_id = old.id;
  return null;
end $$;
create trigger persons_target_cleanup after delete on public.persons for each row execute function public.genealogy_target_cleanup();
create trigger relationships_target_cleanup after delete on public.relationships for each row execute function public.genealogy_target_cleanup();
create trigger events_target_cleanup after delete on public.genealogy_events for each row execute function public.genealogy_target_cleanup();
create trigger places_target_cleanup after delete on public.genealogy_places for each row execute function public.genealogy_target_cleanup();

-- ================================================================ 5. permissions
/** 'owner' | 'editor' | 'viewer' | null. Platform and organisation roles never grant tree access. */
create or replace function public.genealogy_role(_tree uuid, _uid uuid default auth.uid())
returns text language sql stable security definer set search_path = public as $$
  select case
    when _uid is null or _tree is null then null
    when exists (select 1 from public.family_trees t where t.id = _tree and t.owner_id = _uid) then 'owner'
    else (select c.role from public.tree_collaborators c where c.tree_id = _tree and c.user_id = _uid) end
$$;

/** Raises unless the caller has at least _min ('viewer' | 'editor' | 'owner'); returns the role. */
create or replace function public.genealogy_require(_tree uuid, _min text)
returns text language plpgsql stable security definer set search_path = public as $$
declare r text := public.genealogy_role(_tree, public.genealogy_uid());
begin
  if r is null then raise exception 'Family tree not found' using errcode = 'P0002'; end if;
  if _min = 'editor' and r = 'viewer' then raise exception 'You have view-only access to this family tree' using errcode = '42501'; end if;
  if _min = 'owner' and r <> 'owner' then raise exception 'Only the tree owner can do that' using errcode = '42501'; end if;
  if _min = 'editor' and (select status from public.family_trees where id = _tree) = 'archived' then
    raise exception 'This family tree is archived. The owner can restore it to make changes.' using errcode = '55000';
  end if;
  return r;
end $$;

-- Phase 1 helper: no tree is ever public now.
create or replace function public.can_view_tree(_tree uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.genealogy_role(_tree) is not null
$$;

create or replace function public.genealogy_my_trees(_uid uuid default auth.uid())
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from (
    select id from public.family_trees where owner_id = _uid
    union select tree_id from public.tree_collaborators where user_id = _uid) t
$$;

create or replace function public.genealogy_owned_trees(_uid uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.family_trees where owner_id = _uid
$$;

create or replace function public.genealogy_minor(p public.persons)
returns boolean language sql stable as $$
  select coalesce(p.living_status <> 'deceased' and (p.is_minor or (p.birth_year is not null and p.birth_year > extract(year from now())::int - 18)), false)
$$;

/** Full field access: the owner, the linked person themself, or an editor (unless the record is restricted). */
create or replace function public.genealogy_full_access(p public.persons, _role text, _uid uuid)
returns boolean language sql stable as $$
  select coalesce(_role = 'owner' or p.linked_user_id = _uid or (_role = 'editor' and not p.restricted), false)
$$;

/** May this role see the record at all? Viewers never see minors without guardian authorisation. */
create or replace function public.genealogy_visible(p public.persons, _role text, _uid uuid)
returns boolean language sql stable as $$
  select coalesce(_role is not null and (public.genealogy_full_access(p, _role, _uid) or not public.genealogy_minor(p) or p.living_consent = 'guardian'), false)
$$;

/** The fields of a record this role may see. Exact dates and private details of living people stay with owners/editors. */
create or replace function public.genealogy_person_json(p public.persons, _role text, _uid uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare full_ boolean := public.genealogy_full_access(p, _role, _uid);
  minor_ boolean := public.genealogy_minor(p);
  base jsonb;
begin
  base := jsonb_build_object('id', p.id, 'tree_id', p.tree_id, 'given_name', p.given_name, 'surname', p.surname, 'gender', p.gender,
    'living_status', p.living_status, 'protected', p.living_status <> 'deceased', 'minor', minor_, 'restricted', p.restricted,
    'claimed', p.linked_user_id is not null, 'is_me', coalesce(p.linked_user_id = _uid, false), 'discoverable', p.discoverable,
    'full', full_, 'version', p.version);
  if p.restricted and not full_ then
    return base || jsonb_build_object('given_name', 'Restricted record', 'surname', null, 'gender', null);
  end if;
  if full_ or p.living_status = 'deceased' then
    return base || jsonb_build_object('middle_names', p.middle_names, 'birth_surname', p.birth_surname, 'alt_names', to_jsonb(p.alt_names),
      'birth_year', p.birth_year, 'birth_month', p.birth_month, 'birth_day', p.birth_day, 'birth_qual', p.birth_qual, 'birth_year_to', p.birth_year_to,
      'death_year', p.death_year, 'death_month', p.death_month, 'death_day', p.death_day, 'death_qual', p.death_qual, 'death_year_to', p.death_year_to,
      'birth_place', p.birth_place, 'death_place', p.death_place, 'burial_place', p.burial_place, 'residence_country', p.residence_country,
      'ancestral_country', p.ancestral_country, 'ancestral_district', p.ancestral_district, 'ancestral_village', p.ancestral_village,
      'ancestral_place', p.ancestral_place, 'occupation', p.occupation, 'education', p.education, 'languages', to_jsonb(p.languages),
      'biography', p.biography, 'notes', p.notes, 'photo_item', p.photo_item, 'living_consent', p.living_consent, 'is_minor', p.is_minor,
      'restricted_by', p.restricted_by, 'created_at', p.created_at, 'updated_at', p.updated_at);
  end if;
  -- Viewer looking at a living (or possibly living) person.
  if minor_ then
    return base || jsonb_build_object('surname', p.surname);
  end if;
  return base || jsonb_build_object('birth_year', p.birth_year, 'birth_qual', p.birth_qual)
    || case when p.living_consent in ('self', 'consented') then jsonb_build_object('occupation', p.occupation, 'languages', to_jsonb(p.languages),
      'biography', p.biography, 'photo_item', p.photo_item, 'residence_country', p.residence_country) else '{}'::jsonb end;
end $$;

/** Eligible for community discovery: deceased, unrestricted, marked discoverable, and the owner has discovery switched on. */
create or replace function public.genealogy_discoverable(p public.persons)
returns boolean language sql stable security definer set search_path = public as $$
  select p.discoverable and p.living_status = 'deceased' and not p.restricted and exists (
    select 1 from public.family_trees t join public.user_settings s on s.user_id = t.owner_id
    where t.id = p.tree_id and t.status = 'active' and s.tree_searchable)
$$;

/** Fields of a deceased, discoverable record that may be shown to other families (no exact dates). */
create or replace function public.genealogy_public_json(p public.persons)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'given_name', p.given_name, 'middle_names', p.middle_names, 'surname', p.surname,
    'birth_surname', p.birth_surname, 'alt_names', to_jsonb(p.alt_names), 'gender', p.gender,
    'birth_year', p.birth_year, 'birth_qual', p.birth_qual, 'birth_year_to', p.birth_year_to,
    'death_year', p.death_year, 'death_qual', p.death_qual, 'death_year_to', p.death_year_to,
    'birth_place', p.birth_place, 'death_place', p.death_place, 'burial_place', p.burial_place,
    'ancestral_country', p.ancestral_country, 'ancestral_district', p.ancestral_district, 'ancestral_village', p.ancestral_village,
    'occupation', p.occupation, 'living_status', 'deceased',
    'parents', (select coalesce(jsonb_agg(concat_ws(' ', q.given_name, q.surname)), '[]') from public.relationships r join public.persons q on q.id = r.person_a
      where r.kind = 'parent_of' and r.person_b = p.id and r.status <> 'disputed' and public.genealogy_discoverable(q)),
    'spouses', (select coalesce(jsonb_agg(concat_ws(' ', q.given_name, q.surname)), '[]') from public.relationships r
      join public.persons q on q.id = case when r.person_a = p.id then r.person_b else r.person_a end
      where r.kind = 'spouse_of' and p.id in (r.person_a, r.person_b) and r.status <> 'disputed' and public.genealogy_discoverable(q)),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'title', s.title)), '[]') from public.genealogy_citations c
      join public.genealogy_sources s on s.id = c.source_id where c.target_type = 'person' and c.target_id = p.id and s.shareable))
$$;

create or replace function public.genealogy_notify(_user uuid, _kind text, _title text, _body text, _link text)
returns void language sql security definer set search_path = public as $$
  select public.notify_user(_user, _kind, _title, _body, _link, null) where _user is distinct from auth.uid()
$$;

create or replace function public.genealogy_display_name(_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from public.profiles where id = _uid), 'A member')
$$;

create or replace function public.genealogy_user_by_email(_email text)
returns uuid language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(btrim(_email)) and email_confirmed_at is not null limit 1
$$;

-- ================================================================ 6. relationship engine
/**
 * Bounded walk up the genealogy graph from a set of start records (one individual, possibly recorded
 * in several trees). Steps:
 *   parent   — a non-disputed parent_of edge (biological; adoptive too when _adoptive) → generation + 1
 *   sibling  — an explicitly recorded sibling edge with unknown parents → a *virtual* shared-parent node
 *              at generation + 1. No ancestor is invented in the data; the virtual node only lets the
 *              calculator use the recorded sibling fact, and it is never expanded further.
 *   link     — a confirmed cross-tree identity link authorised for comparisons by both owners → same generation
 *   account  — two records claimed (with consent) by the same account → same generation
 * Only records in authorised trees are traversed: the trees passed in for this comparison plus trees
 * whose owners opted in to network participation. Restricted records are never traversed.
 * Cycle protection: a node never repeats on its own path; depth and path length are bounded.
 */
create or replace function public.genealogy_walk(_start uuid[], _trees uuid[], _adoptive boolean, _max_gen int)
returns table (node uuid, gen int, confirmed boolean, virtual boolean, path uuid[], gens int[], steps text[])
language sql stable security definer set search_path = public as $$
  with recursive allowed as (
    select t.id from public.family_trees t where t.id = any(_trees) or (t.network_participation and t.status = 'active')
  ),
  walk as (
    select p.id as node, 0 as gen, true as confirmed, false as virtual, array[p.id] as path, array[0] as gens, array[]::text[] as steps
    from public.persons p where p.id = any(_start) and p.tree_id in (select id from allowed)
    union all
    select s.node, s.gen, s.confirmed, s.virtual, w.path || s.node, w.gens || s.gen, w.steps || s.step
    from walk w
    cross join lateral (
      select r.person_a as node, w.gen + 1 as gen, w.confirmed and r.status in ('family_confirmed', 'document_supported') as confirmed,
        false as virtual, 'parent:' || r.subtype as step
      from public.relationships r join public.persons pp on pp.id = r.person_a
      where r.kind = 'parent_of' and r.person_b = w.node and r.status <> 'disputed'
        and (r.subtype = 'biological' or (_adoptive and r.subtype = 'adoptive'))
        and r.tree_id in (select id from allowed) and not pp.restricted
      union all
      select r.id, w.gen + 1, w.confirmed and r.status in ('family_confirmed', 'document_supported'), true, 'sibling:' || r.subtype
      from public.relationships r
      where r.kind = 'sibling_of' and w.node in (r.person_a, r.person_b) and r.status <> 'disputed'
        and (r.subtype in ('full', 'half', 'unspecified') or (_adoptive and r.subtype = 'adoptive'))
        and r.tree_id in (select id from allowed)
      union all
      select o.id, w.gen, w.confirmed, false, 'link'
      from public.genealogy_person_links l
      join public.persons o on o.id = case when l.person_a = w.node then l.person_b else l.person_a end
      where l.status = 'confirmed' and l.allow_comparison and w.node in (l.person_a, l.person_b)
        and o.tree_id in (select id from allowed) and not o.restricted
      union all
      select p2.id, w.gen, w.confirmed, false, 'account'
      from public.persons p1 join public.persons p2 on p2.linked_user_id = p1.linked_user_id and p2.id <> p1.id
      where p1.id = w.node and p2.tree_id in (select id from allowed)
    ) s
    where not w.virtual and s.gen <= _max_gen and cardinality(w.path) < 48 and not (s.node = any(w.path))
  )
  select node, gen, confirmed, virtual, path, gens, steps from walk
$$;

/** Every authorised record of one individual (confirmed, comparison-authorised links and shared account claims). */
create or replace function public.genealogy_cluster_members(_node uuid, _trees uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  with recursive allowed as (
    select t.id from public.family_trees t where t.id = any(_trees) or (t.network_participation and t.status = 'active')
  ),
  c(node) as (
    select _node
    union
    select x.node from c cross join lateral (
      select case when l.person_a = c.node then l.person_b else l.person_a end as node from public.genealogy_person_links l
      where l.status = 'confirmed' and l.allow_comparison and c.node in (l.person_a, l.person_b)
      union all
      select p2.id from public.persons p1 join public.persons p2 on p2.linked_user_id = p1.linked_user_id and p2.id <> p1.id where p1.id = c.node
    ) x
    where exists (select 1 from public.persons p where p.id = x.node and p.tree_id in (select id from allowed))
  )
  select array_agg(node) from c
$$;

/** Canonical id of an individual recorded in several authorised trees (least record id in its identity cluster). */
create or replace function public.genealogy_cluster(_node uuid, _trees uuid[])
returns uuid language sql stable security definer set search_path = public as $$
  select min(x::text)::uuid from unnest(public.genealogy_cluster_members(_node, _trees)) x
$$;

/** Does _child have a recorded biological parent other than the shared-ancestor cluster? (half-relationship evidence) */
create or replace function public.genealogy_other_parent(_child uuid, _ca uuid, _trees uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select _child is not null and exists (
    select 1 from public.relationships r join public.family_trees t on t.id = r.tree_id
    where r.kind = 'parent_of' and r.subtype = 'biological' and r.status <> 'disputed' and r.person_b = any(public.genealogy_cluster_members(_child, _trees))
      and (t.id = any(_trees) or (t.network_participation and t.status = 'active'))
      and public.genealogy_cluster(r.person_a, _trees) <> _ca)
$$;

/** Node on a walk path at generation _g (the shared ancestor's child on that side; nearest record to the start). */
create or replace function public.genealogy_path_at(_path jsonb, _gens jsonb, _g int)
returns uuid language sql immutable as $$
  select (x.n)::uuid from jsonb_array_elements_text(_path) with ordinality x(n, i)
  join jsonb_array_elements_text(_gens) with ordinality y(g, j) on x.i = y.j
  where y.g::int = _g order by x.i limit 1
$$;

-- ---------------------------------------------------------------- wording
create or replace function public.genealogy_nth(n int)
returns text language sql immutable as $$
  select case when n % 100 between 11 and 13 then n || 'th' when n % 10 = 1 then n || 'st' when n % 10 = 2 then n || 'nd'
    when n % 10 = 3 then n || 'rd' else n || 'th' end
$$;
create or replace function public.genealogy_ordinal(n int)
returns text language sql immutable as $$
  select case n when 1 then 'first' when 2 then 'second' when 3 then 'third' when 4 then 'fourth' when 5 then 'fifth' when 6 then 'sixth'
    when 7 then 'seventh' when 8 then 'eighth' when 9 then 'ninth' when 10 then 'tenth' else public.genealogy_nth(n) end
$$;
create or replace function public.genealogy_removed(n int)
returns text language sql immutable as $$
  select case n when 0 then '' when 1 then ' once removed' when 2 then ' twice removed' else ' ' || n || ' times removed' end
$$;
create or replace function public.genealogy_greats(n int, _base text)
returns text language sql immutable as $$
  select case when n <= 0 then _base when n = 1 then 'great-' || _base else public.genealogy_nth(n) || ' great-' || _base end
$$;
create or replace function public.genealogy_g(_g text, _f text, _m text, _n text)
returns text language sql immutable as $$ select case _g when 'female' then _f when 'male' then _m else _n end $$;
/** Ancestors _k generations up, plural: parents, grandparents, great-grandparents, 2nd great-grandparents… */
create or replace function public.genealogy_up(_k int, _g text default null, _plural boolean default true)
returns text language sql immutable as $$
  select case _k
    when 1 then public.genealogy_g(_g, 'mother', 'father', 'parent')
    when 2 then public.genealogy_g(_g, 'grandmother', 'grandfather', 'grandparent')
    else public.genealogy_greats(_k - 2, public.genealogy_g(_g, 'grandmother', 'grandfather', 'grandparent')) end
    || case when _plural then 's' else '' end
$$;
create or replace function public.genealogy_down(_k int, _g text default null)
returns text language sql immutable as $$
  select case _k
    when 1 then public.genealogy_g(_g, 'daughter', 'son', 'child')
    when 2 then public.genealogy_g(_g, 'granddaughter', 'grandson', 'grandchild')
    else public.genealogy_greats(_k - 2, public.genealogy_g(_g, 'granddaughter', 'grandson', 'grandchild')) end
$$;

/**
 * Recorded blood relationship between A and B from their generation distances to the nearest shared
 * ancestor (ga, gb). Cousin degree = min(ga, gb) − 1 (both ≥ 2); removals = |ga − gb|.
 * term: what B is to A. generation_difference: positive when B belongs to an older generation.
 */
create or replace function public.genealogy_label(_ga int, _gb int, _half text, _gender_b text)
returns jsonb language plpgsql immutable as $$
declare h text := case when _half = 'half' then 'half-' else '' end; term text; code text; pair text; deg int; rem int;
begin
  if _ga = 0 and _gb = 0 then
    code := 'same_person'; term := 'the same person'; pair := 'the same person';
  elsif _gb = 0 then
    code := 'ancestor'; term := public.genealogy_up(_ga, _gender_b, false);
    pair := public.genealogy_up(_ga, null, false) || ' and ' || public.genealogy_down(_ga);
  elsif _ga = 0 then
    code := 'descendant'; term := public.genealogy_down(_gb, _gender_b);
    pair := public.genealogy_up(_gb, null, false) || ' and ' || public.genealogy_down(_gb);
  elsif _ga = 1 and _gb = 1 then
    code := 'sibling'; term := h || public.genealogy_g(_gender_b, 'sister', 'brother', 'sibling'); pair := h || 'siblings';
  elsif _gb = 1 then
    code := 'aunt_uncle';
    term := h || public.genealogy_greats(_ga - 2, public.genealogy_g(_gender_b, 'aunt', 'uncle', 'aunt or uncle'));
    pair := h || public.genealogy_greats(_ga - 2, 'aunt or uncle') || ' and ' || h || public.genealogy_greats(_ga - 2, 'niece or nephew');
  elsif _ga = 1 then
    code := 'niece_nephew';
    term := h || public.genealogy_greats(_gb - 2, public.genealogy_g(_gender_b, 'niece', 'nephew', 'niece or nephew'));
    pair := h || public.genealogy_greats(_gb - 2, 'aunt or uncle') || ' and ' || h || public.genealogy_greats(_gb - 2, 'niece or nephew');
  else
    code := 'cousin'; deg := least(_ga, _gb) - 1; rem := abs(_ga - _gb);
    term := h || public.genealogy_ordinal(deg) || ' cousin' || public.genealogy_removed(rem);
    pair := h || public.genealogy_ordinal(deg) || ' cousins' || public.genealogy_removed(rem);
  end if;
  return jsonb_build_object('code', code, 'term', term, 'pair', pair, 'degree', deg, 'removed', rem, 'generation_difference', _ga - _gb,
    'half', case when _ga = 0 or _gb = 0 then null else coalesce(_half, 'unknown') end);
end $$;

/**
 * Core calculation (internal). Finds the nearest shared ancestors of A and B over authorised records.
 * A shared ancestor is "relevant" only if no other shared ancestor lies below it on either path, so
 * repeated ancestors and overlapping branches do not inflate results. Duplicate records of the same
 * individual (identity clusters) are counted once. Full vs half is reported only when the records
 * support it. Never reports that two people are unrelated: missing or truncated data → insufficient.
 */
create or replace function public.genealogy_engine(_a uuid[], _b uuid[], _trees uuid[], _adoptive boolean default false, _max_gen int default 10)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare info jsonb; rels jsonb := '[]'; g record; half text; status text; any_conf boolean := false;
begin
  if coalesce(cardinality(_a), 0) = 0 or coalesce(cardinality(_b), 0) = 0 then
    return jsonb_build_object('status', 'insufficient', 'relationships', '[]'::jsonb, 'a_depth', 0, 'b_depth', 0, 'truncated', false, 'conflicting', false, 'blocked', false);
  end if;
  with a as (select * from public.genealogy_walk(_a, _trees, _adoptive, _max_gen)),
  b as (select * from public.genealogy_walk(_b, _trees, _adoptive, _max_gen)),
  common as (select a.node from a intersect select b.node from b),
  pairs as (
    select a.node, a.gen ga, b.gen gb, (a.confirmed and b.confirmed) conf, a.virtual, a.path pa, a.gens gsa, a.steps sa, b.path pb, b.gens gsb, b.steps sb
    from a join b on a.node = b.node),
  relevant as (
    select x.* from pairs x
    where not exists (select 1 from unnest(x.pa, x.gsa) u(n, g) where u.g < x.ga and u.n in (select node from common))
      and not exists (select 1 from unnest(x.pb, x.gsb) u(n, g) where u.g < x.gb and u.n in (select node from common))
    order by x.ga + x.gb, cardinality(x.pa) + cardinality(x.pb)
    limit 400),
  walked as (select a.node from a union select b.node from b)
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('ga', r.ga, 'gb', r.gb, 'conf', r.conf, 'virtual', r.virtual,
        'vsub', case when r.virtual then split_part(r.sa[cardinality(r.sa)], ':', 2) end,
        'cl', case when r.virtual then r.node else public.genealogy_cluster(r.node, _trees) end,
        'pa', to_jsonb(r.pa), 'pb', to_jsonb(r.pb), 'gsa', to_jsonb(r.gsa), 'gsb', to_jsonb(r.gsb), 'sa', to_jsonb(r.sa), 'sb', to_jsonb(r.sb),
        'len', cardinality(r.pa) + cardinality(r.pb))), '[]'::jsonb) from relevant r),
    'a_depth', (select coalesce(max(gen), 0) from a where not virtual),
    'b_depth', (select coalesce(max(gen), 0) from b where not virtual),
    'truncated', exists (select 1 from a join public.relationships r on r.kind = 'parent_of' and r.person_b = a.node where a.gen >= _max_gen)
      or exists (select 1 from b join public.relationships r on r.kind = 'parent_of' and r.person_b = b.node where b.gen >= _max_gen),
    -- A confirmed connection leads into records this comparison may not use: the answer is unknown, not "none".
    'blocked', exists (select 1 from walked w join public.genealogy_person_links l on l.status = 'confirmed' and w.node in (l.person_a, l.person_b)
        join public.persons o on o.id = case when l.person_a = w.node then l.person_b else l.person_a end
        join public.family_trees ot on ot.id = o.tree_id
      where not l.allow_comparison or o.restricted or not (ot.id = any(_trees) or (ot.network_participation and ot.status = 'active'))),
    'conflicting', exists (select 1 from walked w join public.relationships r on r.status = 'disputed' and w.node in (r.person_a, r.person_b))
      or exists (select 1 from walked w join public.genealogy_person_links l on l.status = 'disputed' and w.node in (l.person_a, l.person_b))
  ) into info;

  for g in
    select * from (
      select (e->>'ga')::int ga, (e->>'gb')::int gb,
        count(distinct e->>'cl') filter (where not (e->>'virtual')::boolean) n_real,
        coalesce(bool_or(e->>'vsub' = 'full'), false) vfull, coalesce(bool_or(e->>'vsub' = 'half'), false) vhalf,
        coalesce(bool_or(e->>'vsub' in ('unspecified', 'adoptive')), false) vunk,
        bool_or((e->>'conf')::boolean) conf,
        (array_agg(e order by (e->>'conf')::boolean desc, (e->>'virtual')::boolean, (e->>'len')::int))[1] rep
      from jsonb_array_elements(info->'rows') e group by 1, 2) q
    order by q.conf desc, q.ga + q.gb, abs(q.ga - q.gb) limit 6
  loop
    half := case
      when g.ga = 0 or g.gb = 0 then null
      when g.vfull or g.n_real >= 2 then 'full'
      when g.vhalf then 'half'
      when g.n_real = 1 and not g.vunk
        and public.genealogy_other_parent(public.genealogy_path_at(g.rep->'pa', g.rep->'gsa', g.ga - 1), (g.rep->>'cl')::uuid, _trees)
        and public.genealogy_other_parent(public.genealogy_path_at(g.rep->'pb', g.rep->'gsb', g.gb - 1), (g.rep->>'cl')::uuid, _trees) then 'half'
      else 'unknown' end;
    any_conf := any_conf or g.conf;
    rels := rels || jsonb_build_object('ga', g.ga, 'gb', g.gb, 'half', half, 'confirmed', g.conf, 'shared_ancestors', g.n_real + case when g.vfull then 2 when g.vhalf or g.vunk then 1 else 0 end,
      'pa', g.rep->'pa', 'sa', g.rep->'sa', 'pb', g.rep->'pb', 'sb', g.rep->'sb',
      'ca_child_a', public.genealogy_path_at(g.rep->'pa', g.rep->'gsa', g.ga - 1), 'ca_child_b', public.genealogy_path_at(g.rep->'pb', g.rep->'gsb', g.gb - 1));
  end loop;

  status := case
    when any_conf then 'related'
    when jsonb_array_length(rels) > 0 then 'potential'
    when (info->>'a_depth')::int < 2 or (info->>'b_depth')::int < 2 or (info->>'truncated')::boolean or (info->>'conflicting')::boolean
      or (info->>'blocked')::boolean then 'insufficient'
    else 'not_found' end;
  return jsonb_build_object('status', status, 'relationships', rels, 'a_depth', info->'a_depth', 'b_depth', info->'b_depth',
    'truncated', info->'truncated', 'conflicting', info->'conflicting', 'blocked', info->'blocked', 'max_generations', _max_gen);
end $$;

/**
 * Blood relationship first; then explicitly recorded direct relationships (spouse, adoptive, step,
 * foster, guardian, other); then relationships through adoption; then through marriage. Biological
 * comparisons (_bio_only) never consider marital, adoptive or step relationships.
 */
create or replace function public.genealogy_relate(_a uuid[], _b uuid[], _trees uuid[], _bio_only boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare blood jsonb; r jsonb; d public.relationships; s uuid; acl uuid[]; bcl uuid[];
begin
  blood := public.genealogy_engine(_a, _b, _trees, false, 10);
  if _bio_only or jsonb_array_length(blood->'relationships') > 0 then return blood || jsonb_build_object('via', 'blood'); end if;
  select array_agg(node) into acl from public.genealogy_walk(_a, _trees, false, 0);
  select array_agg(node) into bcl from public.genealogy_walk(_b, _trees, false, 0);
  if acl is null or bcl is null then return blood || jsonb_build_object('via', 'none'); end if;
  select x.* into d from public.relationships x join public.family_trees t on t.id = x.tree_id
  where x.status <> 'disputed' and (t.id = any(_trees) or (t.network_participation and t.status = 'active'))
    and ((x.person_a = any(acl) and x.person_b = any(bcl)) or (x.person_b = any(acl) and x.person_a = any(bcl)))
  order by case x.kind when 'spouse_of' then 0 when 'parent_of' then 1 when 'sibling_of' then 2 else 3 end limit 1;
  if found then
    return blood || jsonb_build_object('via', 'direct', 'status', case when d.status in ('family_confirmed', 'document_supported') then 'related' else 'potential' end,
      'direct', jsonb_build_object('kind', d.kind, 'subtype', d.subtype, 'label', d.label, 'b_is_parent', d.kind = 'parent_of' and d.person_a = any(bcl),
        'confirmed', d.status in ('family_confirmed', 'document_supported')));
  end if;
  r := public.genealogy_engine(_a, _b, _trees, true, 10);
  if jsonb_array_length(r->'relationships') > 0 then return r || jsonb_build_object('via', 'adoption'); end if;
  for s in select case when x.person_a = any(acl) then x.person_b else x.person_a end from public.relationships x join public.family_trees t on t.id = x.tree_id
    where x.kind = 'spouse_of' and x.status <> 'disputed' and (x.person_a = any(acl) or x.person_b = any(acl))
      and (t.id = any(_trees) or (t.network_participation and t.status = 'active')) limit 4 loop
    r := public.genealogy_engine(array[s], _b, _trees, false, 4);
    if jsonb_array_length(r->'relationships') > 0 then
      return blood || jsonb_build_object('via', 'marriage', 'status', r->'status', 'marriage', jsonb_build_object('side', 'a_spouse', 'rel', r->'relationships'->0));
    end if;
  end loop;
  for s in select case when x.person_a = any(bcl) then x.person_b else x.person_a end from public.relationships x join public.family_trees t on t.id = x.tree_id
    where x.kind = 'spouse_of' and x.status <> 'disputed' and (x.person_a = any(bcl) or x.person_b = any(bcl))
      and (t.id = any(_trees) or (t.network_participation and t.status = 'active')) limit 4 loop
    r := public.genealogy_engine(_a, array[s], _trees, false, 4);
    if jsonb_array_length(r->'relationships') > 0 then
      return blood || jsonb_build_object('via', 'marriage', 'status', r->'status', 'marriage', jsonb_build_object('side', 'b_spouse', 'rel', r->'relationships'->0));
    end if;
  end loop;
  return blood || jsonb_build_object('via', 'none');
end $$;

/** A record on a disclosed path: named only when its tree is disclosed to this viewer; otherwise masked. */
create or replace function public.genealogy_path_node(_id uuid, _disclose uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select case when p.tree_id = any(_disclose) and not p.restricted then jsonb_build_object('id', p.id, 'name', concat_ws(' ', p.given_name, p.surname),
        'gender', p.gender, 'living', p.living_status <> 'deceased', 'tree_id', p.tree_id,
        'birth_year', case when p.living_status = 'deceased' then p.birth_year end, 'death_year', p.death_year)
      else jsonb_build_object('masked', true) end from public.persons p where p.id = _id),
    (select jsonb_build_object('virtual', true, 'subtype', r.subtype) from public.relationships r where r.id = _id),
    jsonb_build_object('masked', true))
$$;

/** Path A → shared ancestor → B, with duplicate records of one individual merged into a single step. */
create or replace function public.genealogy_path_json(_rel jsonb, _disclose uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ids uuid[] := '{}'; edges text[] := '{}'; dirs text[] := '{}'; n int; m int; i int; k int;
  out_ jsonb := '[]'; cur jsonb; node jsonb; merging boolean := false;
begin
  n := jsonb_array_length(_rel->'pa'); m := jsonb_array_length(_rel->'pb');
  for i in 0 .. n - 1 loop
    ids := array_append(ids, (_rel->'pa'->>i)::uuid);
    edges := array_append(edges, case when i < n - 1 then _rel->'sa'->>i end);
    dirs := array_append(dirs, case when i < n - 1 then 'up' else 'down' end);
  end loop;
  if m >= 2 then edges[cardinality(edges)] := _rel->'sb'->>(m - 2); end if;
  for i in reverse m - 2 .. 0 loop
    ids := array_append(ids, (_rel->'pb'->>i)::uuid);
    edges := array_append(edges, case when i > 0 then _rel->'sb'->>(i - 1) end);
    dirs := array_append(dirs, 'down');
  end loop;
  for k in 1 .. cardinality(ids) loop
    node := public.genealogy_path_node(ids[k], _disclose);
    if merging then
      -- The same individual recorded in another tree: keep whichever version this viewer may see.
      cur := jsonb_build_object('node', case when (cur->'node') ? 'masked' then node else cur->'node' end, 'cross_tree', true,
        'edge', edges[k], 'dir', dirs[k]);
    else
      if cur is not null then out_ := out_ || jsonb_build_array(cur); end if;
      cur := jsonb_build_object('node', node, 'cross_tree', false, 'edge', edges[k], 'dir', dirs[k]);
    end if;
    merging := edges[k] in ('link', 'account');
  end loop;
  if cur is not null then out_ := out_ || jsonb_build_array(cur); end if;
  return out_;
end $$;

/** Plain-language explanation. _you/_they: "you"/"they" for members, or record names for the calculator. */
create or replace function public.genealogy_cap(_s text)
returns text language sql immutable as $$ select upper(left(_s, 1)) || substr(_s, 2) $$;

create or replace function public.genealogy_explain(_rel jsonb, _lbl jsonb, _detail boolean, _you text, _they text, _your text, _their text, _both text)
returns text language plpgsql stable security definer set search_path = public as $$
declare ga int := (_rel->>'ga')::int; gb int := (_rel->>'gb')::int; ca_g text; cb_g text; sib text; half text := _rel->>'half';
  code text := _lbl->>'code'; pair text := _lbl->>'pair'; term text := _lbl->>'term';
begin
  if code = 'cousin' and ga = gb then
    if _detail then
      select gender into ca_g from public.persons where id = (_rel->>'ca_child_a')::uuid;
      select gender into cb_g from public.persons where id = (_rel->>'ca_child_b')::uuid;
      if ca_g is not null and cb_g is not null then
        sib := case when half = 'half' then 'half-' else '' end || case when ca_g = cb_g then public.genealogy_g(ca_g, 'sisters', 'brothers', 'siblings') else 'siblings' end;
        if ca_g = cb_g then
          return public.genealogy_cap(_you) || ' are recorded as ' || pair || ' because ' || _both || ' ' || public.genealogy_up(ga - 1, ca_g) || ' were ' || sib || '.';
        end if;
        return public.genealogy_cap(_you) || ' are recorded as ' || pair || ' because ' || _your || ' ' || public.genealogy_up(ga - 1, ca_g, false) || ' and '
          || _their || ' ' || public.genealogy_up(gb - 1, cb_g, false) || ' were ' || sib || '.';
      end if;
    end if;
    return public.genealogy_cap(_you) || ' are recorded as ' || pair || ' because ' || _you || ' share recorded ' || public.genealogy_up(ga) || '.';
  elsif code = 'cousin' then
    return public.genealogy_cap(_you) || ' are recorded as ' || pair || ': the shared recorded ancestors are ' || _your || ' ' || public.genealogy_up(ga)
      || ' and ' || _their || ' ' || public.genealogy_up(gb) || '.';
  elsif code = 'sibling' then
    return public.genealogy_cap(_you) || ' are recorded as ' || pair || case when half = 'unknown' then ' (the records do not show whether you share one or both parents).' else '.' end;
  elsif code = 'same_person' then
    return 'Both records are linked as the same individual.';
  end if;
  return public.genealogy_cap(_they) || ' ' || case when _they = 'they' then 'are' else 'is' end || ' recorded as ' || _your || ' ' || term || '.';
end $$;

/** Turns an internal result into what one viewer may see. */
create or replace function public.genealogy_present(_res jsonb, _disclose uuid[], _gender_b text, _detail boolean, _names text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rel jsonb; lbl jsonb; others jsonb := '[]'; i int; via text := coalesce(_res->>'via', 'blood'); d jsonb; m jsonb; ml jsonb; term text; expl text;
  you text := coalesce(_names[1], 'you'); they text := coalesce(_names[2], 'they');
  your text := case when _names[1] is null then 'your' else _names[1] || '’s' end;
  their text := case when _names[2] is null then 'their' else _names[2] || '’s' end;
  pair_you text := case when _names[1] is null then 'you' else _names[1] || ' and ' || _names[2] end;
begin
  if via in ('blood', 'adoption') and jsonb_array_length(_res->'relationships') > 0 then
    rel := _res->'relationships'->0;
    lbl := public.genealogy_label((rel->>'ga')::int, (rel->>'gb')::int, rel->>'half', _gender_b);
    expl := public.genealogy_explain(rel, lbl,
      _detail and not (public.genealogy_path_node((rel->>'ca_child_a')::uuid, _disclose) ? 'masked')
        and not (public.genealogy_path_node((rel->>'ca_child_b')::uuid, _disclose) ? 'masked'),
      pair_you, they, your, their, case when _names[1] is null then 'your' else 'their' end);
    if via = 'adoption' then expl := expl || ' This relationship is recorded through adoption, not biological ancestry.'; end if;
    for i in 1 .. jsonb_array_length(_res->'relationships') - 1 loop
      others := others || jsonb_build_array(public.genealogy_label((_res->'relationships'->i->>'ga')::int, (_res->'relationships'->i->>'gb')::int,
        _res->'relationships'->i->>'half', _gender_b) || jsonb_build_object('confirmed', _res->'relationships'->i->'confirmed',
        'ga', _res->'relationships'->i->'ga', 'gb', _res->'relationships'->i->'gb',
        'path', case when _detail then public.genealogy_path_json(_res->'relationships'->i, _disclose) end));
    end loop;
    return jsonb_build_object('status', _res->'status', 'via', via, 'confirmed', rel->'confirmed', 'ga', rel->'ga', 'gb', rel->'gb',
      'shared_ancestors', rel->'shared_ancestors', 'explanation', expl,
      'path', case when _detail then public.genealogy_path_json(rel, _disclose) end, 'other_relationships', others,
      'conflicting', _res->'conflicting', 'truncated', _res->'truncated') || lbl;
  elsif via = 'direct' then
    d := _res->'direct';
    term := case d->>'kind'
      when 'spouse_of' then case when d->>'subtype' = 'former_spouse' then 'former spouse' else public.genealogy_g(_gender_b, 'wife', 'husband', 'spouse') end
      when 'parent_of' then (case d->>'subtype' when 'adoptive' then 'adoptive ' when 'step' then 'step-' when 'foster' then 'foster ' when 'guardian' then '' else '' end)
        || case when (d->>'b_is_parent')::boolean then case when d->>'subtype' = 'guardian' then 'guardian' else public.genealogy_g(_gender_b, 'mother', 'father', 'parent') end
           else case when d->>'subtype' = 'guardian' then 'ward' else public.genealogy_g(_gender_b, 'daughter', 'son', 'child') end end
      when 'sibling_of' then case d->>'subtype' when 'step' then 'step-sibling' when 'adoptive' then 'adoptive sibling' else 'sibling' end
      else coalesce(d->>'label', 'relative') end;
    return jsonb_build_object('status', _res->'status', 'via', 'direct', 'code', 'direct', 'term', term, 'confirmed', d->'confirmed',
      'explanation', public.genealogy_cap(they) || case when they = 'they' then ' are' else ' is' end || ' recorded as ' || your || ' ' || term || '.',
      'other_relationships', '[]'::jsonb, 'conflicting', _res->'conflicting', 'truncated', _res->'truncated');
  elsif via = 'marriage' then
    m := _res->'marriage'; rel := m->'rel';
    ml := public.genealogy_label((rel->>'ga')::int, (rel->>'gb')::int, rel->>'half', _gender_b);
    if m->>'side' = 'a_spouse' then
      term := case ml->>'code' when 'ancestor' then case when (rel->>'ga')::int = 1 then public.genealogy_g(_gender_b, 'mother-in-law', 'father-in-law', 'parent-in-law') else 'spouse’s ' || (ml->>'term') end
        when 'descendant' then case when (rel->>'gb')::int = 1 then public.genealogy_g(_gender_b, 'stepdaughter', 'stepson', 'stepchild') else 'spouse’s ' || (ml->>'term') end
        when 'sibling' then public.genealogy_g(_gender_b, 'sister-in-law', 'brother-in-law', 'sibling-in-law')
        else 'spouse’s ' || (ml->>'term') end;
    else
      ml := public.genealogy_label((rel->>'ga')::int, (rel->>'gb')::int, rel->>'half', null);
      term := case ml->>'code' when 'ancestor' then case when (rel->>'ga')::int = 1 then public.genealogy_g(_gender_b, 'stepmother', 'stepfather', 'step-parent') else 'spouse of ' || your || ' ' || (ml->>'term') end
        when 'descendant' then case when (rel->>'gb')::int = 1 then public.genealogy_g(_gender_b, 'daughter-in-law', 'son-in-law', 'child-in-law') else 'spouse of ' || your || ' ' || (ml->>'term') end
        when 'sibling' then public.genealogy_g(_gender_b, 'sister-in-law', 'brother-in-law', 'sibling-in-law')
        else 'spouse of ' || your || ' ' || (ml->>'term') end;
    end if;
    return jsonb_build_object('status', _res->'status', 'via', 'marriage', 'code', 'marriage', 'term', term, 'confirmed', rel->'confirmed',
      'explanation', public.genealogy_cap(they) || case when they = 'they' then ' are' else ' is' end || ' recorded as ' || your || ' ' || term || ' (a relationship through marriage, not shared ancestry).',
      'other_relationships', '[]'::jsonb, 'conflicting', _res->'conflicting', 'truncated', _res->'truncated');
  end if;
  return jsonb_build_object('status', _res->'status', 'via', 'none', 'conflicting', _res->'conflicting', 'truncated', _res->'truncated',
    'a_depth', _res->'a_depth', 'b_depth', _res->'b_depth',
    'explanation', case _res->>'status'
      when 'not_found' then 'No relationship was found within the confirmed records available. This does not mean the two are unrelated — family trees are often incomplete.'
      else 'There is not enough confirmed genealogy information to reach a conclusion. Missing, private, disputed or unconfirmed records may hide a connection.' end);
end $$;

-- ================================================================ 7. trees
create or replace function public.genealogy_tree_json(t public.family_trees, _role text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'description', t.description, 'cover_path', t.cover_path, 'branch', t.branch,
    'status', t.status, 'network_participation', t.network_participation, 'reference_person', t.reference_person,
    'created_at', t.created_at, 'updated_at', t.updated_at, 'role', _role, 'owner_name', public.genealogy_display_name(t.owner_id),
    'can_export', _role = 'owner' or exists (select 1 from public.tree_collaborators c where c.tree_id = t.id and c.user_id = auth.uid() and c.can_export))
$$;

/** Visible people in a tree for the caller (viewers never count hidden minors). */
create or replace function public.genealogy_visible_count(_tree uuid, _role text, _uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.persons p where p.tree_id = _tree and public.genealogy_visible(p, _role, _uid)
$$;

create or replace function public.genealogy_create_tree(_d jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); t uuid; me uuid; s jsonb := _d->'self'; br text := coalesce(nullif(_d->>'branch', ''), 'combined');
begin
  perform public.genealogy_throttle('tree_create', 20, interval '1 day');
  if br not in ('maternal', 'paternal', 'combined', 'other') then raise exception 'Unknown branch' using errcode = '22023'; end if;
  insert into public.family_trees (owner_id, name, description, branch, is_private)
  values (uid, coalesce(public.genealogy_text(_d->>'name', 120, 'Tree name'), 'My family tree'), public.genealogy_text(_d->>'description', 2000, 'Description'), br, true)
  returning id into t;
  if s is not null and jsonb_typeof(s) = 'object' then
    insert into public.persons (tree_id, given_name, surname, gender, birth_year, living_status, living_consent, linked_user_id, created_by)
    values (t, coalesce(public.genealogy_text(s->>'given_name', 80, 'Given name'), split_part(public.genealogy_display_name(uid), ' ', 1)),
      public.genealogy_text(s->>'surname', 80, 'Surname'), nullif(s->>'gender', ''),
      public.genealogy_int(s->'birth_year', 1900, extract(year from now())::int, 'Birth year'), 'living', 'self', uid, uid)
    returning id into me;
    insert into public.genealogy_claims (person_id, tree_id, user_id, initiated_by, status, decided_by, decided_at)
    values (me, t, uid, 'member', 'confirmed', uid, now());
    update public.family_trees set reference_person = me where id = t;
  end if;
  perform public.audit('genealogy.tree_created', t::text, null);
  return t;
end $$;

create or replace function public.genealogy_update_tree(_tree uuid, _d jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); t public.family_trees; old_cover text;
begin
  perform public.genealogy_require(_tree, 'owner');
  select * into t from public.family_trees where id = _tree for update;
  old_cover := t.cover_path;
  if _d ? 'name' then t.name := coalesce(public.genealogy_text(_d->>'name', 120, 'Tree name'), t.name); end if;
  if _d ? 'description' then t.description := public.genealogy_text(_d->>'description', 2000, 'Description'); end if;
  if _d ? 'branch' then t.branch := _d->>'branch'; end if;
  if _d ? 'network_participation' then t.network_participation := coalesce((_d->>'network_participation')::boolean, false); end if;
  if _d ? 'reference_person' then
    t.reference_person := nullif(_d->>'reference_person', '')::uuid;
    if t.reference_person is not null and not exists (select 1 from public.persons where id = t.reference_person and tree_id = _tree) then
      raise exception 'The reference person must belong to this tree' using errcode = '23514';
    end if;
  end if;
  if _d ? 'cover_path' then
    t.cover_path := nullif(_d->>'cover_path', '');
    if t.cover_path is not null and (t.cover_path !~ ('^' || _tree::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'genealogy-archive' and o.name = t.cover_path)) then
      raise exception 'Please upload a JPEG, PNG or WebP image for the cover' using errcode = '22023';
    end if;
  end if;
  update public.family_trees set name = t.name, description = t.description, branch = t.branch, network_participation = t.network_participation,
    reference_person = t.reference_person, cover_path = t.cover_path, updated_at = now() where id = _tree;
  if old_cover is not null and old_cover is distinct from t.cover_path
     and not exists (select 1 from public.genealogy_archive_items where file_path = old_cover) then
    insert into public.genealogy_file_cleanup (path, tree_id, queued_by) values (old_cover, _tree, uid) on conflict (path) do nothing;
  end if;
  if _d ? 'network_participation' then
    perform public.audit('genealogy.tree_network_' || case when t.network_participation then 'enabled' else 'disabled' end, _tree::text, null);
  end if;
  return jsonb_build_object('stale_cover', case when old_cover is distinct from t.cover_path then old_cover end);
end $$;

create or replace function public.genealogy_set_archived(_tree uuid, _archived boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.genealogy_require(_tree, 'owner');
  update public.family_trees set status = case when _archived then 'archived' else 'active' end, updated_at = now() where id = _tree;
  perform public.audit(case when _archived then 'genealogy.tree_archived' else 'genealogy.tree_restored' end, _tree::text, null);
end $$;

/** Queues every stored file of a tree for deletion; returns the paths for the app to remove. */
create or replace function public.genealogy_queue_tree_files(_tree uuid, _uid uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare paths text[];
begin
  select coalesce(array_agg(p), '{}') into paths from (
    select file_path p from public.genealogy_archive_items where tree_id = _tree and file_path is not null
    union select cover_path from public.family_trees where id = _tree and cover_path is not null) x;
  insert into public.genealogy_file_cleanup (path, tree_id, queued_by) select unnest(paths), _tree, _uid on conflict (path) do nothing;
  return coalesce((select array_agg(path) from public.genealogy_file_cleanup where tree_id = _tree and confirmed_at is null), '{}');
end $$;

/** Deletes one owned tree. Linked trees keep all their own records; only the connections are removed. */
create or replace function public.genealogy_remove_tree(_tree uuid, _uid uuid, _reason text)
returns text[] language plpgsql security definer set search_path = public as $$
declare paths text[]; x record; tname text;
begin
  select name into tname from public.family_trees where id = _tree;
  paths := public.genealogy_queue_tree_files(_tree, _uid);
  for x in select distinct ot.owner_id from public.genealogy_person_links l
    join public.persons pa on pa.id = l.person_a join public.persons pb on pb.id = l.person_b
    join public.family_trees ot on ot.id = case when pa.tree_id = _tree then pb.tree_id else pa.tree_id end
    where l.status <> 'revoked' and _tree in (pa.tree_id, pb.tree_id) and ot.owner_id <> _uid loop
    perform public.genealogy_notify(x.owner_id, 'genealogy_connection', 'A family connection was removed',
      'A connected family tree was deleted by its owner. Your own records are unchanged.', '/roots/connections');
  end loop;
  update public.genealogy_person_links l set status = 'revoked', revoked_at = now(), revoked_by = _uid
  where l.status <> 'revoked' and exists (select 1 from public.persons p where p.tree_id = _tree and p.id in (l.person_a, l.person_b));
  for x in select user_id from public.tree_collaborators where tree_id = _tree loop
    perform public.genealogy_notify(x.user_id, 'genealogy_tree', 'A family tree was deleted', 'A family tree you collaborated on was deleted by its owner.', '/roots');
  end loop;
  update public.genealogy_comparisons set result = null, result_version = null where result is not null;
  delete from public.genealogy_revisions where tree_id = _tree;
  delete from public.family_trees where id = _tree;
  insert into public.audit_logs (actor_id, action, target, meta) values (_uid, 'genealogy.tree_deleted', _tree::text, jsonb_build_object('reason', _reason));
  return paths;
end $$;

create or replace function public.genealogy_delete_tree(_tree uuid, _confirm text)
returns text[] language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid();
begin
  perform public.genealogy_require(_tree, 'owner');
  if btrim(coalesce(_confirm, '')) <> (select name from public.family_trees where id = _tree) then
    raise exception 'Type the tree name exactly to confirm deletion' using errcode = '22023';
  end if;
  return public.genealogy_remove_tree(_tree, uid, 'owner');
end $$;

create or replace function public.genealogy_trees()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select public.genealogy_tree_json(t, r.role) || jsonb_build_object(
    'people', public.genealogy_visible_count(t.id, r.role, auth.uid()),
    'collaborators', (select count(*) from public.tree_collaborators c where c.tree_id = t.id),
    'connections', (select count(*) from public.genealogy_person_links l join public.persons p on p.id in (l.person_a, l.person_b)
      where p.tree_id = t.id and l.status = 'confirmed'))
  from public.family_trees t cross join lateral (select public.genealogy_role(t.id) role) r
  where r.role is not null
  order by r.role = 'owner' desc, t.updated_at desc
$$;

create or replace function public.genealogy_relationship_json(r public.relationships)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', r.id, 'tree_id', r.tree_id, 'a', r.person_a, 'b', r.person_b, 'kind', r.kind, 'subtype', r.subtype, 'label', r.label,
    'status', r.status, 'start_year', r.start_year, 'end_year', r.end_year, 'notes', r.notes, 'dispute_note', r.dispute_note,
    'version', r.version, 'created_at', r.created_at, 'confirmed_at', r.confirmed_at,
    'sources', (select count(*) from public.genealogy_citations c where c.target_type = 'relationship' and c.target_id = r.id))
$$;

/** The whole tree as this member may see it: permitted fields only, hidden people and their edges omitted. */
create or replace function public.genealogy_tree(_tree uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_role(_tree, uid); t public.family_trees; vis uuid[];
begin
  if r is null then raise exception 'Family tree not found' using errcode = 'P0002'; end if;
  select * into t from public.family_trees where id = _tree;
  select coalesce(array_agg(p.id), '{}') into vis from public.persons p where p.tree_id = _tree and public.genealogy_visible(p, r, uid);
  return jsonb_build_object(
    'tree', public.genealogy_tree_json(t, r),
    'persons', (select coalesce(jsonb_agg(public.genealogy_person_json(p, r, uid) order by p.created_at), '[]') from public.persons p where p.id = any(vis)),
    'relationships', (select coalesce(jsonb_agg(public.genealogy_relationship_json(x) order by x.created_at), '[]') from public.relationships x
      where x.tree_id = _tree and x.person_a = any(vis) and x.person_b = any(vis)),
    'layout', coalesce((select prefs from public.genealogy_layout_prefs where user_id = uid and tree_id = _tree), '{}'),
    'connections', (select coalesce(jsonb_agg(jsonb_build_object('person_id', p.id, 'status', l.status)), '[]') from public.genealogy_person_links l
      join public.persons p on p.id in (l.person_a, l.person_b) where p.id = any(vis) and l.status <> 'revoked'));
end $$;

create or replace function public.genealogy_save_layout(_tree uuid, _prefs jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid();
begin
  perform public.genealogy_require(_tree, 'viewer');
  insert into public.genealogy_layout_prefs (user_id, tree_id, prefs) values (uid, _tree, coalesce(_prefs, '{}'))
  on conflict (user_id, tree_id) do update set prefs = excluded.prefs, updated_at = now();
end $$;

-- ================================================================ 8. family members
create or replace function public.genealogy_apply_person(p public.persons, v jsonb, _role text, _uid uuid)
returns public.persons language plpgsql stable security definer set search_path = public as $$
declare yr int := extract(year from now())::int; q text;
begin
  v := coalesce(v, '{}');
  if v ? 'given_name' then p.given_name := public.genealogy_text(v->>'given_name', 80, 'Given name'); end if;
  if p.given_name is null then raise exception 'Please enter a given name (use “Unknown” if it is not known)' using errcode = '23502'; end if;
  if v ? 'middle_names' then p.middle_names := public.genealogy_text(v->>'middle_names', 120, 'Middle names'); end if;
  if v ? 'surname' then p.surname := public.genealogy_text(v->>'surname', 80, 'Surname'); end if;
  if v ? 'birth_surname' then p.birth_surname := public.genealogy_text(v->>'birth_surname', 80, 'Birth surname'); end if;
  if v ? 'alt_names' then
    p.alt_names := (select coalesce(array_agg(x), '{}') from (select public.genealogy_text(e, 120, 'Alternative name') x
      from jsonb_array_elements_text(coalesce(v->'alt_names', '[]')) e limit 12) q where x is not null);
  end if;
  if v ? 'gender' then p.gender := nullif(v->>'gender', ''); end if;
  if v ? 'birth_year' then p.birth_year := public.genealogy_int(v->'birth_year', 1000, yr, 'Birth year'); end if;
  if v ? 'birth_year_to' then p.birth_year_to := public.genealogy_int(v->'birth_year_to', 1000, yr, 'Birth year range'); end if;
  if v ? 'birth_month' then p.birth_month := public.genealogy_int(v->'birth_month', 1, 12, 'Birth month'); end if;
  if v ? 'birth_day' then p.birth_day := public.genealogy_int(v->'birth_day', 1, 31, 'Birth day'); end if;
  if v ? 'birth_qual' then p.birth_qual := nullif(v->>'birth_qual', ''); end if;
  if v ? 'death_year' then p.death_year := public.genealogy_int(v->'death_year', 1000, yr, 'Death year'); end if;
  if v ? 'death_year_to' then p.death_year_to := public.genealogy_int(v->'death_year_to', 1000, yr, 'Death year range'); end if;
  if v ? 'death_month' then p.death_month := public.genealogy_int(v->'death_month', 1, 12, 'Death month'); end if;
  if v ? 'death_day' then p.death_day := public.genealogy_int(v->'death_day', 1, 31, 'Death day'); end if;
  if v ? 'death_qual' then p.death_qual := nullif(v->>'death_qual', ''); end if;
  foreach q in array array['birth_place', 'death_place', 'burial_place', 'ancestral_village', 'ancestral_place'] loop
    if v ? q then p := jsonb_populate_record(p, jsonb_build_object(q, public.genealogy_text(v->>q, 160, initcap(replace(q, '_', ' '))))); end if;
  end loop;
  foreach q in array array['residence_country', 'ancestral_country', 'ancestral_district'] loop
    if v ? q then p := jsonb_populate_record(p, jsonb_build_object(q, public.genealogy_text(v->>q, 80, initcap(replace(q, '_', ' '))))); end if;
  end loop;
  if v ? 'occupation' then p.occupation := public.genealogy_text(v->>'occupation', 160, 'Occupation'); end if;
  if v ? 'education' then p.education := public.genealogy_text(v->>'education', 160, 'Education'); end if;
  if v ? 'languages' then
    p.languages := (select coalesce(array_agg(x), '{}') from (select public.genealogy_text(e, 40, 'Language') x
      from jsonb_array_elements_text(coalesce(v->'languages', '[]')) e limit 10) q where x is not null);
  end if;
  if v ? 'biography' then p.biography := public.genealogy_text(v->>'biography', 8000, 'Biography'); end if;
  if v ? 'notes' then p.notes := public.genealogy_text(v->>'notes', 8000, 'Historical notes'); end if;
  if v ? 'living_status' then p.living_status := coalesce(nullif(v->>'living_status', ''), 'unknown'); end if;
  if v ? 'living_consent' then p.living_consent := coalesce(nullif(v->>'living_consent', ''), 'basic_only'); end if;
  if v ? 'is_minor' then p.is_minor := coalesce((v->>'is_minor')::boolean, false); end if;
  if v ? 'photo_item' then
    p.photo_item := nullif(v->>'photo_item', '')::uuid;
    if p.photo_item is not null and not exists (select 1 from public.genealogy_archive_items i where i.id = p.photo_item and i.tree_id = p.tree_id and i.kind = 'photo') then
      raise exception 'Choose a photograph from this tree’s archive' using errcode = '23514';
    end if;
  end if;
  if v ? 'discoverable' and coalesce((v->>'discoverable')::boolean, false) is distinct from p.discoverable then
    if _role <> 'owner' then raise exception 'Only the tree owner can make a record discoverable' using errcode = '42501'; end if;
    p.discoverable := coalesce((v->>'discoverable')::boolean, false);
    if p.discoverable and p.living_status <> 'deceased' then
      raise exception 'Only deceased ancestors can be made discoverable. Living people are never shown to other families.' using errcode = '23514';
    end if;
  end if;
  if v ? 'restricted' and coalesce((v->>'restricted')::boolean, false) is distinct from p.restricted then
    if _role <> 'owner' then raise exception 'Only the tree owner can restrict a record' using errcode = '42501'; end if;
    if not coalesce((v->>'restricted')::boolean, false) and p.restricted_by in ('subject', 'moderator') then
      raise exception 'This restriction was requested by the person or applied by a moderator and cannot be lifted here' using errcode = '42501';
    end if;
    p.restricted := coalesce((v->>'restricted')::boolean, false);
    p.restricted_by := case when p.restricted then 'owner' end;
  end if;
  if p.birth_year is not null and p.death_year is not null and p.death_year < p.birth_year then
    raise exception 'The death year cannot be before the birth year' using errcode = '22023';
  end if;
  -- Living people: consent decides how much may be recorded. Owner consent never replaces theirs.
  if p.living_status <> 'deceased' then
    p.death_year := null; p.death_month := null; p.death_day := null; p.death_qual := null; p.death_year_to := null;
    p.death_place := null; p.burial_place := null; p.discoverable := false;
    if public.genealogy_minor(p) and p.living_consent in ('self', 'consented') then
      raise exception 'For a child, record a parent’s or guardian’s authorisation before adding personal details' using errcode = '23514';
    end if;
    if p.living_consent = 'self' and p.linked_user_id is distinct from _uid then
      raise exception 'Only the person themself can confirm their own consent. Choose “They have consented” or record basic details only.' using errcode = '42501';
    end if;
    if p.living_consent = 'basic_only' then
      p.biography := null; p.birth_month := null; p.birth_day := null; p.residence_country := null; p.photo_item := null;
    end if;
  end if;
  return p;
end $$;

create or replace function public.genealogy_write_person(p public.persons)
returns void language sql security definer set search_path = public as $$
  update public.persons set given_name = p.given_name, middle_names = p.middle_names, surname = p.surname, birth_surname = p.birth_surname,
    alt_names = p.alt_names, gender = p.gender, birth_year = p.birth_year, birth_month = p.birth_month, birth_day = p.birth_day,
    birth_qual = p.birth_qual, birth_year_to = p.birth_year_to, death_year = p.death_year, death_month = p.death_month, death_day = p.death_day,
    death_qual = p.death_qual, death_year_to = p.death_year_to, living_status = p.living_status, birth_place = p.birth_place,
    death_place = p.death_place, burial_place = p.burial_place, residence_country = p.residence_country, ancestral_country = p.ancestral_country,
    ancestral_district = p.ancestral_district, ancestral_village = p.ancestral_village, ancestral_place = p.ancestral_place,
    occupation = p.occupation, education = p.education, languages = p.languages, biography = p.biography, notes = p.notes,
    photo_item = p.photo_item, discoverable = p.discoverable, restricted = p.restricted, restricted_by = p.restricted_by,
    living_consent = p.living_consent, is_minor = p.is_minor
  where id = p.id
$$;

create or replace function public.genealogy_new_person(_tree uuid, _d jsonb, _role text, _uid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare p public.persons;
begin
  if (select count(*) from public.persons where tree_id = _tree) >= 5000 then
    raise exception 'This family tree has reached the limit of 5,000 people' using errcode = '54000';
  end if;
  p.id := gen_random_uuid(); p.tree_id := _tree; p.living_status := 'unknown'; p.living_consent := 'basic_only'; p.is_living := true;
  p.alt_names := '{}'; p.languages := '{}'; p.discoverable := false; p.restricted := false; p.is_minor := false;
  p.created_by := _uid; p.created_at := now(); p.updated_at := now(); p.version := 1; p.name_keys := '{}';
  p := public.genealogy_apply_person(p, _d, _role, _uid);
  insert into public.persons select p.*;
  return p.id;
end $$;

create or replace function public.genealogy_save_person(_tree uuid, _id uuid, _d jsonb, _version int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_require(_tree, 'editor'); p public.persons; nid uuid;
begin
  if _id is null then
    perform public.genealogy_throttle('person_save', 600, interval '1 hour');
    nid := public.genealogy_new_person(_tree, _d, r, uid);
  else
    select * into p from public.persons where id = _id and tree_id = _tree for update;
    if not found then raise exception 'Family member not found' using errcode = 'P0002'; end if;
    if _version is not null and p.version <> _version then
      raise exception 'Someone else changed this record while you were editing. Reload to see the latest version.' using errcode = '40001';
    end if;
    if p.linked_user_id is not null and p.linked_user_id <> uid and r <> 'owner' then
      raise exception 'This record is linked to a member’s account. Only they or the tree owner can change it.' using errcode = '42501';
    end if;
    if p.restricted and r <> 'owner' and p.linked_user_id is distinct from uid then
      raise exception 'This record is restricted. Only the tree owner can change it.' using errcode = '42501';
    end if;
    perform public.genealogy_throttle('person_save', 600, interval '1 hour');
    p := public.genealogy_apply_person(p, _d, r, uid);
    perform public.genealogy_write_person(p);
    nid := _id;
  end if;
  update public.family_trees set updated_at = now() where id = _tree;
  return public.genealogy_person_json((select x from public.persons x where x.id = nid), r, uid);
end $$;

create or replace function public.genealogy_delete_person(_id uuid, _version int default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; r text; x record;
begin
  select * into p from public.persons where id = _id;
  if not found then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  r := public.genealogy_require(p.tree_id, 'editor');
  if _version is not null and p.version <> _version then
    raise exception 'Someone else changed this record. Reload before deleting.' using errcode = '40001';
  end if;
  if r <> 'owner' and (p.linked_user_id is not null or exists (select 1 from public.relationships where status in ('family_confirmed', 'document_supported') and _id in (person_a, person_b))) then
    raise exception 'Only the tree owner can delete a record that is linked to an account or has confirmed relationships' using errcode = '42501';
  end if;
  for x in select distinct ot.owner_id from public.genealogy_person_links l join public.persons o on o.id = case when l.person_a = _id then l.person_b else l.person_a end
    join public.family_trees ot on ot.id = o.tree_id where l.status <> 'revoked' and _id in (l.person_a, l.person_b) loop
    perform public.genealogy_notify(x.owner_id, 'genealogy_connection', 'A family connection was removed',
      'A record connected to your family tree was removed by the other family. Your own records are unchanged.', '/roots/connections');
  end loop;
  update public.genealogy_claims set status = 'revoked', decided_at = now(), decided_by = uid where person_id = _id and status in ('pending_owner', 'pending_member', 'confirmed');
  delete from public.persons where id = _id;
end $$;

create or replace function public.genealogy_person(_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; r text;
begin
  select * into p from public.persons where id = _id;
  r := public.genealogy_role(p.tree_id, uid);
  if p.id is null or not public.genealogy_visible(p, r, uid) then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'person', public.genealogy_person_json(p, r, uid),
    'role', r,
    'relationships', (select coalesce(jsonb_agg(public.genealogy_relationship_json(x) || jsonb_build_object('other', public.genealogy_person_json(o, r, uid))
        order by x.kind, o.birth_year nulls last), '[]')
      from public.relationships x join public.persons o on o.id = case when x.person_a = _id then x.person_b else x.person_a end
      where _id in (x.person_a, x.person_b) and public.genealogy_visible(o, r, uid)),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'citation_id', c.id, 'kind', s.kind, 'title', s.title, 'citation', s.citation, 'note', c.note)), '[]')
      from public.genealogy_citations c join public.genealogy_sources s on s.id = c.source_id where c.target_type = 'person' and c.target_id = _id),
    'archive', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'file_path', i.file_path, 'mime', i.mime, 'year', i.year)), '[]')
      from public.genealogy_archive_links l join public.genealogy_archive_items i on i.id = l.item_id
      where l.target_type = 'person' and l.target_id = _id and public.genealogy_item_visible(i, r, uid)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'year', e.year, 'qual', e.qual, 'place', e.place) order by e.year nulls last), '[]')
      from public.genealogy_event_people ep join public.genealogy_events e on e.id = ep.event_id where ep.person_id = _id and public.genealogy_event_visible(e, r, uid)),
    'connections', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'status', l.status, 'allow_comparison', l.allow_comparison,
        'other_tree', (select name from public.family_trees where id = o.tree_id), 'other', public.genealogy_public_json(o))), '[]')
      from public.genealogy_person_links l join public.persons o on o.id = case when l.person_a = _id then l.person_b else l.person_a end
      where _id in (l.person_a, l.person_b) and l.status <> 'revoked'),
    'claim', (select jsonb_build_object('id', c.id, 'status', c.status, 'initiated_by', c.initiated_by, 'mine', c.user_id = uid,
        'member_name', case when r = 'owner' or c.user_id = uid then public.genealogy_display_name(c.user_id) end)
      from public.genealogy_claims c where c.person_id = _id and c.status in ('pending_owner', 'pending_member', 'confirmed')
        and (r = 'owner' or c.user_id = uid or c.status = 'confirmed') limit 1),
    'requests', case when r = 'owner' or p.linked_user_id = uid then (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'details', q.details,
        'status', q.status, 'response', q.response, 'created_at', q.created_at) order by q.created_at desc), '[]')
      from public.genealogy_subject_requests q where q.person_id = _id) end,
    'revisions', (select count(*) from public.genealogy_revisions where entity_id = _id));
end $$;

-- ================================================================ 9. relationships
create or replace function public.genealogy_insert_relationship(_tree uuid, _a uuid, _b uuid, _kind text, _subtype text, _status text, _d jsonb, _uid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; st text := coalesce(nullif(_status, ''), 'unconfirmed');
begin
  if st not in ('unconfirmed', 'family_confirmed') then
    raise exception 'New relationships are recorded as unconfirmed or family-confirmed. Attach a source to mark one as document-supported.' using errcode = '22023';
  end if;
  if _kind not in ('parent_of', 'spouse_of', 'sibling_of', 'other') then raise exception 'Unknown relationship type' using errcode = '22023'; end if;
  if exists (select 1 from public.relationships where tree_id = _tree and kind <> 'parent_of' and kind = _kind
     and least(person_a, person_b) = least(_a, _b) and greatest(person_a, person_b) = greatest(_a, _b))
     or (_kind = 'parent_of' and exists (select 1 from public.relationships where kind = 'parent_of' and person_a = _a and person_b = _b)) then
    raise exception 'This relationship is already recorded' using errcode = '23505';
  end if;
  insert into public.relationships (tree_id, person_a, person_b, kind, subtype, label, status, start_year, end_year, notes, created_by, confirmed_by, confirmed_at)
  values (_tree, _a, _b, _kind, coalesce(nullif(_subtype, ''), case _kind when 'parent_of' then 'biological' when 'spouse_of' then 'spouse' when 'sibling_of' then 'unspecified' else 'other' end),
    public.genealogy_text(_d->>'label', 60, 'Relationship label'), st,
    public.genealogy_int(_d->'start_year', 1000, 2200, 'Start year'), public.genealogy_int(_d->'end_year', 1000, 2200, 'End year'),
    public.genealogy_text(_d->>'notes', 2000, 'Notes'), _uid, case when st <> 'unconfirmed' then _uid end, case when st <> 'unconfirmed' then now() end)
  returning id into rid;
  return rid;
exception when unique_violation then
  raise exception 'This relationship is already recorded' using errcode = '23505';
end $$;

/**
 * Adds a relative from a family card. New person (_person) or an existing one in the same tree (_existing).
 * relation: parent | child | spouse | sibling | other. For siblings, _shared_parents lists already-recorded
 * parents of the anchor that the sibling shares; with none, an explicit sibling edge (full/half/unspecified)
 * is recorded and no parent is invented.
 */
create or replace function public.genealogy_add_relative(_anchor uuid, _relation text, _person jsonb, _existing uuid, _subtype text,
  _status text default 'unconfirmed', _co_parent uuid default null, _shared_parents uuid[] default null, _d jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); a public.persons; r text; target uuid; ids uuid[] := '{}'; sp uuid;
begin
  select * into a from public.persons where id = _anchor;
  if not found then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  r := public.genealogy_require(a.tree_id, 'editor');
  perform public.genealogy_throttle('relationship_add', 600, interval '1 hour');
  if _existing is not null then
    if not exists (select 1 from public.persons where id = _existing and tree_id = a.tree_id) then
      raise exception 'That person is not in this family tree. Records in other trees are connected through a family connection request.' using errcode = '23514';
    end if;
    target := _existing;
  else
    target := public.genealogy_new_person(a.tree_id, _person, r, uid);
  end if;
  if _relation = 'parent' then
    ids := ids || public.genealogy_insert_relationship(a.tree_id, target, _anchor, 'parent_of', coalesce(_subtype, 'biological'), _status, _d, uid);
  elsif _relation = 'child' then
    ids := ids || public.genealogy_insert_relationship(a.tree_id, _anchor, target, 'parent_of', coalesce(_subtype, 'biological'), _status, _d, uid);
    if _co_parent is not null then
      if not exists (select 1 from public.persons where id = _co_parent and tree_id = a.tree_id) then raise exception 'The other parent must be in this tree' using errcode = '23514'; end if;
      ids := ids || public.genealogy_insert_relationship(a.tree_id, _co_parent, target, 'parent_of', coalesce(_subtype, 'biological'), _status, _d, uid);
    end if;
  elsif _relation = 'spouse' then
    ids := ids || public.genealogy_insert_relationship(a.tree_id, _anchor, target, 'spouse_of', coalesce(_subtype, 'spouse'), _status, _d, uid);
  elsif _relation = 'sibling' then
    if coalesce(cardinality(_shared_parents), 0) > 0 then
      foreach sp in array _shared_parents loop
        if not exists (select 1 from public.relationships where kind = 'parent_of' and person_a = sp and person_b = _anchor) then
          raise exception 'Shared parents must already be recorded as parents of this person' using errcode = '23514';
        end if;
        ids := ids || public.genealogy_insert_relationship(a.tree_id, sp, target, 'parent_of',
          (select subtype from public.relationships where kind = 'parent_of' and person_a = sp and person_b = _anchor), _status, _d, uid);
      end loop;
    else
      ids := ids || public.genealogy_insert_relationship(a.tree_id, _anchor, target, 'sibling_of', coalesce(_subtype, 'unspecified'), _status, _d, uid);
    end if;
  elsif _relation = 'other' then
    ids := ids || public.genealogy_insert_relationship(a.tree_id, _anchor, target, 'other', 'other', _status, _d, uid);
  else
    raise exception 'Unknown relation' using errcode = '22023';
  end if;
  update public.family_trees set updated_at = now() where id = a.tree_id;
  return jsonb_build_object('person_id', target, 'relationship_ids', to_jsonb(ids));
end $$;

/**
 * Edits a relationship. Confirmed relationships may be changed only by the tree owner; editors may
 * dispute them (with a note) instead, which keeps the original and excludes it from calculations.
 */
create or replace function public.genealogy_update_relationship(_id uuid, _d jsonb, _version int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); x public.relationships; r text; st text; owner_ uuid;
begin
  select * into x from public.relationships where id = _id for update;
  if not found then raise exception 'Relationship not found' using errcode = 'P0002'; end if;
  r := public.genealogy_require(x.tree_id, 'editor');
  if _version is not null and x.version <> _version then
    raise exception 'Someone else changed this relationship while you were editing. Reload to see the latest version.' using errcode = '40001';
  end if;
  st := coalesce(nullif(_d->>'status', ''), x.status);
  if r <> 'owner' and x.status in ('family_confirmed', 'document_supported') and (st <> 'disputed' or (_d - 'status' - 'dispute_note') <> '{}'::jsonb) then
    raise exception 'Confirmed relationships can only be changed by the tree owner. You can dispute it with an explanation instead.' using errcode = '42501';
  end if;
  if st = 'disputed' and x.status <> 'disputed' and char_length(coalesce(btrim(_d->>'dispute_note'), '')) < 5 then
    raise exception 'Please explain why this relationship is disputed' using errcode = '22023';
  end if;
  if st = 'document_supported' and not exists (select 1 from public.genealogy_citations where target_type = 'relationship' and target_id = _id) then
    raise exception 'Attach at least one source before marking a relationship as document-supported' using errcode = '23514';
  end if;
  perform set_config('genealogy.note', coalesce(_d->>'dispute_note', _d->>'note', ''), true);
  update public.relationships set
    subtype = coalesce(nullif(_d->>'subtype', ''), subtype),
    label = case when _d ? 'label' then public.genealogy_text(_d->>'label', 60, 'Relationship label') else label end,
    status = st,
    dispute_note = case when st = 'disputed' then coalesce(public.genealogy_text(_d->>'dispute_note', 2000, 'Dispute note'), dispute_note) else dispute_note end,
    start_year = case when _d ? 'start_year' then public.genealogy_int(_d->'start_year', 1000, 2200, 'Start year') else start_year end,
    end_year = case when _d ? 'end_year' then public.genealogy_int(_d->'end_year', 1000, 2200, 'End year') else end_year end,
    notes = case when _d ? 'notes' then public.genealogy_text(_d->>'notes', 2000, 'Notes') else notes end,
    confirmed_by = case when st in ('family_confirmed', 'document_supported') and x.status not in ('family_confirmed', 'document_supported') then uid else confirmed_by end,
    confirmed_at = case when st in ('family_confirmed', 'document_supported') and x.status not in ('family_confirmed', 'document_supported') then now() else confirmed_at end
  where id = _id;
  perform set_config('genealogy.note', '', true);
  if st = 'disputed' and x.status <> 'disputed' then
    select owner_id into owner_ from public.family_trees where id = x.tree_id;
    perform public.genealogy_notify(owner_, 'genealogy_dispute', 'A relationship was disputed',
      'A collaborator disputed a relationship in your family tree.', '/roots/trees/' || x.tree_id);
  end if;
  return public.genealogy_relationship_json((select y from public.relationships y where y.id = _id));
end $$;

create or replace function public.genealogy_delete_relationship(_id uuid, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare x public.relationships; r text;
begin
  select * into x from public.relationships where id = _id;
  if not found then raise exception 'Relationship not found' using errcode = 'P0002'; end if;
  r := public.genealogy_require(x.tree_id, 'editor');
  if r <> 'owner' and x.status in ('family_confirmed', 'document_supported') then
    raise exception 'Only the tree owner can remove a confirmed relationship' using errcode = '42501';
  end if;
  perform set_config('genealogy.note', coalesce(_note, ''), true);
  delete from public.relationships where id = _id;
  perform set_config('genealogy.note', '', true);
end $$;

create or replace function public.genealogy_history(_entity uuid)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
declare _tree uuid; r text;
begin
  select tree_id into _tree from public.genealogy_revisions where entity_id = _entity limit 1;
  r := public.genealogy_role(_tree, public.genealogy_uid());
  if r is null or r = 'viewer' then raise exception 'History is available to the tree owner and editors' using errcode = '42501'; end if;
  return query select jsonb_build_object('id', v.id, 'action', v.action, 'entity', v.entity, 'actor', case when v.actor_id is null then 'System' else public.genealogy_display_name(v.actor_id) end,
    'before', v.before, 'after', v.after, 'note', v.note, 'created_at', v.created_at)
  from public.genealogy_revisions v where v.entity_id = _entity order by v.created_at desc, v.id desc limit 100;
end $$;

create or replace function public.genealogy_tree_history(_tree uuid)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.genealogy_require(_tree, 'viewer') = 'viewer' then raise exception 'History is available to the tree owner and editors' using errcode = '42501'; end if;
  return query select jsonb_build_object('id', v.id, 'action', v.action, 'entity', v.entity, 'entity_id', v.entity_id,
    'actor', case when v.actor_id is null then 'System' else public.genealogy_display_name(v.actor_id) end,
    'name', coalesce(v.after->>'given_name', v.before->>'given_name'), 'kind', coalesce(v.after->>'kind', v.before->>'kind'),
    'status', coalesce(v.after->>'status', v.before->>'status'), 'note', v.note, 'created_at', v.created_at)
  from public.genealogy_revisions v where v.tree_id = _tree order by v.created_at desc, v.id desc limit 200;
end $$;

-- ================================================================ 10. sources, events, places
create or replace function public.genealogy_save_source(_tree uuid, _id uuid, _d jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); sid uuid := _id;
begin
  perform public.genealogy_require(_tree, 'editor');
  if _id is null then
    insert into public.genealogy_sources (tree_id, kind, title, citation, notes, shareable, archive_item, created_by)
    values (_tree, coalesce(nullif(_d->>'kind', ''), 'family_record'), coalesce(public.genealogy_text(_d->>'title', 200, 'Title'), 'Untitled source'),
      public.genealogy_text(_d->>'citation', 2000, 'Citation'), public.genealogy_text(_d->>'notes', 4000, 'Notes'),
      coalesce((_d->>'shareable')::boolean, false), (select id from public.genealogy_archive_items where id = nullif(_d->>'archive_item', '')::uuid and tree_id = _tree), uid)
    returning id into sid;
  else
    update public.genealogy_sources set kind = coalesce(nullif(_d->>'kind', ''), kind), title = coalesce(public.genealogy_text(_d->>'title', 200, 'Title'), title),
      citation = public.genealogy_text(_d->>'citation', 2000, 'Citation'), notes = public.genealogy_text(_d->>'notes', 4000, 'Notes'),
      shareable = coalesce((_d->>'shareable')::boolean, shareable)
    where id = _id and tree_id = _tree;
    if not found then raise exception 'Source not found' using errcode = 'P0002'; end if;
  end if;
  return sid;
end $$;

create or replace function public.genealogy_target_tree(_type text, _id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select case _type
    when 'person' then (select tree_id from public.persons where id = _id)
    when 'relationship' then (select tree_id from public.relationships where id = _id)
    when 'event' then (select tree_id from public.genealogy_events where id = _id)
    when 'place' then (select tree_id from public.genealogy_places where id = _id) end
$$;

create or replace function public.genealogy_cite(_source uuid, _type text, _target uuid, _note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); st uuid; cid uuid;
begin
  select tree_id into st from public.genealogy_sources where id = _source;
  if st is null then raise exception 'Source not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(st, 'editor');
  if public.genealogy_target_tree(_type, _target) is distinct from st then raise exception 'Sources can only be attached to records in the same tree' using errcode = '23514'; end if;
  insert into public.genealogy_citations (source_id, target_type, target_id, note, created_by) values (_source, _type, _target, public.genealogy_text(_note, 1000, 'Note'), uid)
  on conflict (source_id, target_type, target_id) do update set note = excluded.note returning id into cid;
  return cid;
end $$;

create or replace function public.genealogy_uncite(_citation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare st uuid; tt text; tid uuid;
begin
  select s.tree_id, c.target_type, c.target_id into st, tt, tid from public.genealogy_citations c join public.genealogy_sources s on s.id = c.source_id where c.id = _citation;
  if st is null then raise exception 'Citation not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(st, 'editor');
  delete from public.genealogy_citations where id = _citation;
  -- A document-supported relationship that loses its last source returns to family-confirmed.
  if tt = 'relationship' and not exists (select 1 from public.genealogy_citations where target_type = 'relationship' and target_id = tid) then
    update public.relationships set status = 'family_confirmed' where id = tid and status = 'document_supported';
  end if;
end $$;

create or replace function public.genealogy_delete_source(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare st uuid;
begin
  select tree_id into st from public.genealogy_sources where id = _id;
  if st is null then raise exception 'Source not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(st, 'editor');
  update public.relationships r set status = 'family_confirmed' where r.status = 'document_supported'
    and exists (select 1 from public.genealogy_citations c where c.source_id = _id and c.target_type = 'relationship' and c.target_id = r.id)
    and not exists (select 1 from public.genealogy_citations c where c.source_id <> _id and c.target_type = 'relationship' and c.target_id = r.id);
  delete from public.genealogy_sources where id = _id;
end $$;

create or replace function public.genealogy_sources(_tree uuid)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.genealogy_require(_tree, 'viewer');
  return query select jsonb_build_object('id', s.id, 'kind', s.kind, 'title', s.title, 'citation', s.citation, 'notes', s.notes, 'shareable', s.shareable,
    'archive_item', s.archive_item, 'created_at', s.created_at,
    'citations', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'target_type', c.target_type, 'target_id', c.target_id, 'note', c.note)), '[]')
      from public.genealogy_citations c where c.source_id = s.id))
  from public.genealogy_sources s where s.tree_id = _tree order by s.created_at desc;
end $$;

/** Events about living people are shown to viewers only with those people's consent; never about hidden minors. */
create or replace function public.genealogy_event_visible(e public.genealogy_events, _role text, _uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select _role is not null and not exists (
    select 1 from public.genealogy_event_people ep join public.persons p on p.id = ep.person_id
    where ep.event_id = e.id and (not public.genealogy_visible(p, _role, _uid)
      or (not public.genealogy_full_access(p, _role, _uid) and p.living_status <> 'deceased' and p.living_consent not in ('self', 'consented', 'guardian'))))
$$;

create or replace function public.genealogy_save_event(_tree uuid, _id uuid, _d jsonb, _people uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); eid uuid := _id; yr int := extract(year from now())::int;
begin
  perform public.genealogy_require(_tree, 'editor');
  if exists (select 1 from unnest(coalesce(_people, '{}')) x where not exists (select 1 from public.persons p where p.id = x and p.tree_id = _tree)) then
    raise exception 'Events can only include people from this tree' using errcode = '23514';
  end if;
  if _id is null then
    insert into public.genealogy_events (tree_id, kind, title, created_by) values (_tree, coalesce(nullif(_d->>'kind', ''), 'other'),
      coalesce(public.genealogy_text(_d->>'title', 160, 'Title'), 'Family event'), uid) returning id into eid;
  elsif not exists (select 1 from public.genealogy_events where id = _id and tree_id = _tree) then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  update public.genealogy_events set kind = coalesce(nullif(_d->>'kind', ''), kind), title = coalesce(public.genealogy_text(_d->>'title', 160, 'Title'), title),
    description = public.genealogy_text(_d->>'description', 4000, 'Description'),
    year = public.genealogy_int(_d->'year', 1000, yr, 'Year'), month = public.genealogy_int(_d->'month', 1, 12, 'Month'),
    day = public.genealogy_int(_d->'day', 1, 31, 'Day'), qual = nullif(_d->>'qual', ''), year_to = public.genealogy_int(_d->'year_to', 1000, yr, 'Year range'),
    place = public.genealogy_text(_d->>'place', 160, 'Place'), place_from = public.genealogy_text(_d->>'place_from', 160, 'From'),
    place_to = public.genealogy_text(_d->>'place_to', 160, 'To'),
    place_id = (select id from public.genealogy_places where id = nullif(_d->>'place_id', '')::uuid and tree_id = _tree), updated_at = now()
  where id = eid;
  delete from public.genealogy_event_people where event_id = eid;
  insert into public.genealogy_event_people (event_id, person_id) select eid, x from unnest(coalesce(_people, '{}')) x on conflict do nothing;
  return eid;
end $$;

create or replace function public.genealogy_delete_event(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select tree_id into t from public.genealogy_events where id = _id;
  if t is null then raise exception 'Event not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(t, 'editor');
  delete from public.genealogy_events where id = _id;
end $$;

create or replace function public.genealogy_events(_tree uuid)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_require(_tree, 'viewer');
begin
  return query select jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'description', e.description, 'year', e.year, 'month', e.month,
    'day', e.day, 'qual', e.qual, 'year_to', e.year_to, 'place', e.place, 'place_from', e.place_from, 'place_to', e.place_to, 'place_id', e.place_id,
    'people', (select coalesce(jsonb_agg(ep.person_id), '[]') from public.genealogy_event_people ep where ep.event_id = e.id))
  from public.genealogy_events e where e.tree_id = _tree and public.genealogy_event_visible(e, r, uid)
  order by e.year nulls last, e.month nulls last, e.created_at;
end $$;

/** Residences of living people are never shown to viewers, and never stored with coordinates. */
create or replace function public.genealogy_place_visible(g public.genealogy_places, _role text, _uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select _role is not null and (g.person_id is null or exists (select 1 from public.persons p where p.id = g.person_id and public.genealogy_visible(p, _role, _uid)
    and (p.living_status = 'deceased' or public.genealogy_full_access(p, _role, _uid) or g.kind <> 'residence')))
$$;

create or replace function public.genealogy_save_place(_tree uuid, _id uuid, _d jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); gid uuid := _id; pid uuid := nullif(_d->>'person_id', '')::uuid; k text := coalesce(nullif(_d->>'kind', ''), 'origin');
  lat numeric := nullif(_d->>'lat', '')::numeric; lng numeric := nullif(_d->>'lng', '')::numeric;
begin
  perform public.genealogy_require(_tree, 'editor');
  if pid is not null and not exists (select 1 from public.persons where id = pid and tree_id = _tree) then raise exception 'That person is not in this tree' using errcode = '23514'; end if;
  if k = 'residence' and (pid is null or exists (select 1 from public.persons where id = pid and living_status <> 'deceased')) and (lat is not null or lng is not null) then
    raise exception 'Coordinates are not stored for the homes of living people. Record the town or district only.' using errcode = '23514';
  end if;
  if _id is null then
    insert into public.genealogy_places (tree_id, name, created_by) values (_tree, coalesce(public.genealogy_text(_d->>'name', 160, 'Place name'), 'Unnamed place'), uid) returning id into gid;
  elsif not exists (select 1 from public.genealogy_places where id = _id and tree_id = _tree) then
    raise exception 'Place not found' using errcode = 'P0002';
  end if;
  update public.genealogy_places set kind = k, name = coalesce(public.genealogy_text(_d->>'name', 160, 'Place name'), name),
    historical_name = public.genealogy_text(_d->>'historical_name', 160, 'Historical name'), country = public.genealogy_text(_d->>'country', 80, 'Country'),
    province = public.genealogy_text(_d->>'province', 80, 'Province'), district = public.genealogy_text(_d->>'district', 80, 'District'),
    town = public.genealogy_text(_d->>'town', 120, 'Village or town'), year = public.genealogy_int(_d->'year', 1000, 2200, 'Year'),
    year_to = public.genealogy_int(_d->'year_to', 1000, 2200, 'Year range'), qual = nullif(_d->>'qual', ''),
    notes = public.genealogy_text(_d->>'notes', 4000, 'Notes'), source = public.genealogy_text(_d->>'source', 1000, 'Source'),
    lat = lat, lng = lng, person_id = pid, updated_at = now()
  where id = gid;
  return gid;
end $$;

create or replace function public.genealogy_delete_place(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select tree_id into t from public.genealogy_places where id = _id;
  if t is null then raise exception 'Place not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(t, 'editor');
  delete from public.genealogy_places where id = _id;
end $$;

create or replace function public.genealogy_places(_tree uuid)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_require(_tree, 'viewer');
begin
  return query select jsonb_build_object('id', g.id, 'kind', g.kind, 'name', g.name, 'historical_name', g.historical_name, 'country', g.country,
    'province', g.province, 'district', g.district, 'town', g.town, 'year', g.year, 'year_to', g.year_to, 'qual', g.qual, 'notes', g.notes,
    'source', g.source, 'lat', g.lat, 'lng', g.lng, 'person_id', g.person_id)
  from public.genealogy_places g where g.tree_id = _tree and public.genealogy_place_visible(g, r, uid)
  order by g.country nulls last, g.district nulls last, g.year nulls last;
end $$;

-- ================================================================ 11. collaboration
/** Invites by email. The response never reveals whether the address belongs to a member. */
create or replace function public.genealogy_invite(_tree uuid, _email text, _role text, _can_export boolean default false, _message text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); invitee uuid; e text := lower(btrim(coalesce(_email, '')));
begin
  perform public.genealogy_require(_tree, 'owner');
  if _role not in ('editor', 'viewer') then raise exception 'Choose editor or viewer' using errcode = '22023'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  perform public.genealogy_throttle('invite', 30, interval '1 day');
  invitee := public.genealogy_user_by_email(e);
  if invitee = uid or exists (select 1 from public.tree_collaborators where tree_id = _tree and user_id = invitee) then return; end if;
  insert into public.tree_invitations (tree_id, email, invitee_id, role, can_export, message, invited_by)
  values (_tree, e, invitee, _role, coalesce(_can_export, false) and _role = 'editor', public.genealogy_text(_message, 500, 'Message'), uid)
  on conflict (tree_id, lower(email)) where status = 'pending' do update set role = excluded.role, can_export = excluded.can_export, message = excluded.message;
  if invitee is not null then
    perform public.genealogy_notify(invitee, 'genealogy_invitation', 'Family tree invitation', 'You have been invited to collaborate on a family tree.', '/roots/invitations');
  end if;
  perform public.audit('genealogy.collaborator_invited', _tree::text, jsonb_build_object('role', _role));
end $$;

create or replace function public.genealogy_cancel_invitation(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select tree_id into t from public.tree_invitations where id = _id and status = 'pending';
  if t is null then raise exception 'Invitation not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(t, 'owner');
  update public.tree_invitations set status = 'cancelled', responded_at = now() where id = _id;
end $$;

create or replace function public.genealogy_my_email()
returns text language sql stable security definer set search_path = public, auth as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;

create or replace function public.genealogy_respond_invitation(_id uuid, _accept boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); i public.tree_invitations;
begin
  select * into i from public.tree_invitations where id = _id and status = 'pending'
    and (invitee_id = uid or (invitee_id is null and lower(email) = public.genealogy_my_email())) for update;
  if not found then raise exception 'Invitation not found' using errcode = 'P0002'; end if;
  update public.tree_invitations set status = case when _accept then 'accepted' else 'declined' end, responded_at = now(), invitee_id = uid where id = _id;
  if _accept then
    insert into public.tree_collaborators (tree_id, user_id, role, can_export, added_by) values (i.tree_id, uid, i.role, i.can_export, i.invited_by)
    on conflict (tree_id, user_id) do update set role = excluded.role, can_export = excluded.can_export;
    perform public.audit('genealogy.collaborator_joined', i.tree_id::text, jsonb_build_object('role', i.role));
  end if;
  perform public.genealogy_notify(i.invited_by, 'genealogy_invitation', case when _accept then 'Invitation accepted' else 'Invitation declined' end,
    case when _accept then 'A member accepted your family tree invitation.' else 'A member declined your family tree invitation.' end, '/roots/trees/' || i.tree_id || '/settings');
  return i.tree_id;
end $$;

create or replace function public.genealogy_collaborators(_tree uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r text := public.genealogy_require(_tree, 'viewer');
begin
  return jsonb_build_object(
    'owner', (select jsonb_build_object('user_id', owner_id, 'name', public.genealogy_display_name(owner_id)) from public.family_trees where id = _tree),
    'collaborators', (select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', public.genealogy_display_name(c.user_id), 'role', c.role,
      'can_export', c.can_export, 'since', c.created_at) order by c.created_at), '[]') from public.tree_collaborators c where c.tree_id = _tree),
    'invitations', case when r = 'owner' then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'can_export', i.can_export,
      'created_at', i.created_at) order by i.created_at desc), '[]') from public.tree_invitations i where i.tree_id = _tree and i.status = 'pending') else '[]'::jsonb end,
    'transfer', (select jsonb_build_object('id', x.id, 'to_user', x.to_user, 'to_name', public.genealogy_display_name(x.to_user), 'created_at', x.created_at)
      from public.tree_ownership_transfers x where x.tree_id = _tree and x.status = 'pending'));
end $$;

/** Only the owner can change roles; editors and viewers can never grant themselves more access. */
create or replace function public.genealogy_set_collaborator(_tree uuid, _user uuid, _role text, _can_export boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.genealogy_require(_tree, 'owner');
  if _role not in ('editor', 'viewer') then raise exception 'Choose editor or viewer' using errcode = '22023'; end if;
  update public.tree_collaborators set role = _role, can_export = coalesce(_can_export, false) and _role = 'editor' where tree_id = _tree and user_id = _user;
  if not found then raise exception 'Collaborator not found' using errcode = 'P0002'; end if;
  perform public.genealogy_notify(_user, 'genealogy_permissions', 'Your family tree access changed', 'The owner changed your access to a family tree.', '/roots/trees/' || _tree);
  perform public.audit('genealogy.collaborator_role_changed', _tree::text, jsonb_build_object('user', _user, 'role', _role, 'can_export', _can_export));
end $$;

/** The owner removes a collaborator, or a collaborator leaves. */
create or replace function public.genealogy_remove_collaborator(_tree uuid, _user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_role(_tree, uid);
begin
  if r is null or (r <> 'owner' and _user <> uid) then raise exception 'Only the tree owner can remove collaborators' using errcode = '42501'; end if;
  delete from public.tree_collaborators where tree_id = _tree and user_id = _user;
  if not found then raise exception 'Collaborator not found' using errcode = 'P0002'; end if;
  update public.tree_ownership_transfers set status = 'cancelled', responded_at = now() where tree_id = _tree and to_user = _user and status = 'pending';
  delete from public.genealogy_layout_prefs where tree_id = _tree and user_id = _user;
  if _user <> uid then
    perform public.genealogy_notify(_user, 'genealogy_permissions', 'Family tree access removed', 'Your access to a family tree was removed by its owner.', '/roots');
  end if;
  perform public.audit(case when _user = uid then 'genealogy.collaborator_left' else 'genealogy.collaborator_removed' end, _tree::text, jsonb_build_object('user', _user));
end $$;

-- ---------------------------------------------------------------- ownership transfer
create or replace function public.genealogy_transfer_request(_tree uuid, _to uuid, _note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); xid uuid;
begin
  perform public.genealogy_require(_tree, 'owner');
  if not exists (select 1 from public.tree_collaborators where tree_id = _tree and user_id = _to) then
    raise exception 'Ownership can only be transferred to an existing collaborator' using errcode = '23514';
  end if;
  insert into public.tree_ownership_transfers (tree_id, from_user, to_user, note) values (_tree, uid, _to, public.genealogy_text(_note, 500, 'Note')) returning id into xid;
  perform public.genealogy_notify(_to, 'genealogy_transfer', 'Family tree ownership offered', 'You have been asked to become the owner of a family tree.', '/roots/invitations');
  perform public.audit('genealogy.ownership_transfer_requested', _tree::text, jsonb_build_object('to', _to));
  return xid;
exception when unique_violation then
  raise exception 'An ownership transfer is already pending for this tree' using errcode = '23505';
end $$;

create or replace function public.genealogy_transfer_cancel(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select tree_id into t from public.tree_ownership_transfers where id = _id and status = 'pending';
  if t is null then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(t, 'owner');
  update public.tree_ownership_transfers set status = 'cancelled', responded_at = now() where id = _id;
  perform public.audit('genealogy.ownership_transfer_cancelled', t::text, null);
end $$;

/** The recipient accepts; the previous owner stays on as an editor (they may leave afterwards). */
create or replace function public.genealogy_transfer_respond(_id uuid, _accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); x public.tree_ownership_transfers; cur uuid;
begin
  select * into x from public.tree_ownership_transfers where id = _id and status = 'pending' and to_user = uid for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  select owner_id into cur from public.family_trees where id = x.tree_id for update;
  if cur is distinct from x.from_user or not exists (select 1 from public.tree_collaborators where tree_id = x.tree_id and user_id = uid) then
    update public.tree_ownership_transfers set status = 'cancelled', responded_at = now() where id = _id;
    raise exception 'This transfer is no longer valid' using errcode = '55000';
  end if;
  update public.tree_ownership_transfers set status = case when _accept then 'accepted' else 'declined' end, responded_at = now() where id = _id;
  if _accept then
    delete from public.tree_collaborators where tree_id = x.tree_id and user_id = uid;
    update public.family_trees set owner_id = uid, updated_at = now() where id = x.tree_id;
    insert into public.tree_collaborators (tree_id, user_id, role, can_export, added_by) values (x.tree_id, x.from_user, 'editor', false, uid)
    on conflict (tree_id, user_id) do update set role = 'editor';
    -- Pending link approvals were given by the previous owner; they must be re-approved.
    update public.tree_link_requests set source_decided_by = null, source_decided_at = null where source_tree = x.tree_id and status in ('pending', 'info_requested');
    update public.tree_link_requests set target_decided_by = null, target_decided_at = null where target_tree = x.tree_id and status in ('pending', 'info_requested');
  end if;
  perform public.genealogy_notify(x.from_user, 'genealogy_transfer', case when _accept then 'Ownership transfer accepted' else 'Ownership transfer declined' end,
    case when _accept then 'The new owner accepted your family tree. You remain an editor.' else 'The member declined to take ownership of your family tree.' end, '/roots/trees/' || x.tree_id);
  perform public.audit(case when _accept then 'genealogy.ownership_transferred' else 'genealogy.ownership_transfer_declined' end, x.tree_id::text,
    jsonb_build_object('from', x.from_user, 'to', uid));
end $$;

-- ================================================================ 12. account-to-person links (claims)
/** Rejects a claim that would make one account two people in the same tree, or its own ancestor. */
create or replace function public.genealogy_check_claim(_uid uuid, _person uuid)
returns void language plpgsql security definer set search_path = public as $$
declare other uuid; t uuid;
begin
  perform public.genealogy_lock();
  select tree_id into t from public.persons where id = _person;
  if exists (select 1 from public.persons where tree_id = t and linked_user_id = _uid and id <> _person) then
    raise exception 'This account is already linked to another record in this tree' using errcode = '23505';
  end if;
  for other in select id from public.persons where linked_user_id = _uid and id <> _person loop
    if public.genealogy_is_ancestor(other, _person) or public.genealogy_is_ancestor(_person, other) then
      raise exception 'This record conflicts with another record already linked to this account (one would be the other’s ancestor)' using errcode = '23514';
    end if;
  end loop;
end $$;

create or replace function public.genealogy_confirm_claim(_claim uuid, _actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.genealogy_claims;
begin
  select * into c from public.genealogy_claims where id = _claim;
  perform public.genealogy_check_claim(c.user_id, c.person_id);
  if (select linked_user_id from public.persons where id = c.person_id) is not null then
    raise exception 'This record is already linked to an account' using errcode = '23505';
  end if;
  update public.genealogy_claims set status = 'confirmed', decided_by = _actor, decided_at = now() where id = _claim;
  update public.persons set linked_user_id = c.user_id where id = c.person_id;
  perform public.audit('genealogy.claim_confirmed', c.person_id::text, jsonb_build_object('claim', _claim));
end $$;

/** A member asks to be linked to a record they can see. Needs the tree owner's approval (automatic when they are the owner). */
create or replace function public.genealogy_claim(_person uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; r text; cid uuid; owner_ uuid;
begin
  select * into p from public.persons where id = _person;
  r := public.genealogy_role(p.tree_id, uid);
  if p.id is null or not public.genealogy_visible(p, r, uid) then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  perform public.genealogy_throttle('claim', 10, interval '1 day');
  if p.living_status = 'deceased' then raise exception 'A deceased person’s record cannot be linked to an account' using errcode = '23514'; end if;
  if exists (select 1 from public.genealogy_claims where person_id = _person and status in ('pending_owner', 'pending_member', 'confirmed')) then
    raise exception 'This record already has a linking request or is linked to an account. If you believe it is about you, report it so it can be resolved.' using errcode = '23505';
  end if;
  insert into public.genealogy_claims (person_id, tree_id, user_id, initiated_by, status, note)
  values (_person, p.tree_id, uid, 'member', 'pending_owner', public.genealogy_text(_note, 500, 'Note')) returning id into cid;
  if r = 'owner' then
    perform public.genealogy_confirm_claim(cid, uid);
  else
    select owner_id into owner_ from public.family_trees where id = p.tree_id;
    perform public.genealogy_notify(owner_, 'genealogy_claim', 'Account-linking request', 'A member asked to link their account to a record in your family tree.', '/roots/invitations');
  end if;
  return jsonb_build_object('id', cid, 'status', (select status from public.genealogy_claims where id = cid));
exception when unique_violation then
  raise exception 'This record or your account already has a linking request in this tree' using errcode = '23505';
end $$;

/** The owner invites a member (by email) to confirm that a record is them. Never reveals whether the address exists. */
create or replace function public.genealogy_invite_claim(_person uuid, _email text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; invitee uuid;
begin
  select * into p from public.persons where id = _person;
  if p.id is null then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(p.tree_id, 'owner');
  perform public.genealogy_throttle('claim_invite', 20, interval '1 day');
  if p.living_status = 'deceased' then raise exception 'A deceased person’s record cannot be linked to an account' using errcode = '23514'; end if;
  if public.genealogy_minor(p) then raise exception 'Records of children cannot be linked to an account' using errcode = '23514'; end if;
  invitee := public.genealogy_user_by_email(_email);
  if invitee is null or exists (select 1 from public.genealogy_claims where person_id = _person and status in ('pending_owner', 'pending_member', 'confirmed')) then return; end if;
  if invitee = uid then
    perform public.genealogy_claim(_person, null);
    return;
  end if;
  begin
    insert into public.genealogy_claims (person_id, tree_id, user_id, initiated_by, status, invited_by) values (_person, p.tree_id, invitee, 'owner', 'pending_member', uid);
  exception when unique_violation then return;
  end;
  perform public.genealogy_notify(invitee, 'genealogy_claim', 'Is this you?', 'A family tree owner asked you to confirm a record about yourself.', '/roots/invitations');
end $$;

create or replace function public.genealogy_claim_respond(_id uuid, _accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_claims; owner_ uuid;
begin
  select * into c from public.genealogy_claims where id = _id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  select owner_id into owner_ from public.family_trees where id = c.tree_id;
  if c.status = 'pending_owner' and owner_ = uid then
    if _accept then perform public.genealogy_confirm_claim(_id, uid);
    else update public.genealogy_claims set status = 'declined', decided_by = uid, decided_at = now() where id = _id; end if;
    perform public.genealogy_notify(c.user_id, 'genealogy_claim', case when _accept then 'Account link approved' else 'Account link declined' end,
      case when _accept then 'A tree owner approved your request to link your account to a family record.' else 'A tree owner declined your account-linking request.' end, '/roots/privacy');
  elsif c.status = 'pending_member' and c.user_id = uid then
    if _accept then perform public.genealogy_confirm_claim(_id, uid);
    else update public.genealogy_claims set status = 'declined', decided_by = uid, decided_at = now() where id = _id; end if;
    perform public.genealogy_notify(owner_, 'genealogy_claim', case when _accept then 'Record confirmed by the member' else 'Record link declined' end,
      case when _accept then 'A member confirmed that a record in your family tree is them.' else 'A member declined to link a record in your family tree.' end, '/roots/trees/' || c.tree_id);
  else
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
end $$;

/** The account holder or the tree owner removes a link (or cancels a pending request). */
create or replace function public.genealogy_claim_revoke(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_claims; owner_ uuid;
begin
  select * into c from public.genealogy_claims where id = _id and status in ('pending_owner', 'pending_member', 'confirmed') for update;
  if not found then raise exception 'Link not found' using errcode = 'P0002'; end if;
  select owner_id into owner_ from public.family_trees where id = c.tree_id;
  if uid not in (c.user_id, owner_) then raise exception 'Only the account holder or the tree owner can remove this link' using errcode = '42501'; end if;
  update public.genealogy_claims set status = case when c.status = 'confirmed' then 'revoked' else 'cancelled' end, decided_by = uid, decided_at = now() where id = _id;
  update public.persons set linked_user_id = null, living_consent = case when living_consent = 'self' then 'basic_only' else living_consent end
  where id = c.person_id and linked_user_id = c.user_id;
  perform public.genealogy_notify(case when uid = c.user_id then owner_ else c.user_id end, 'genealogy_claim', 'Account link removed',
    'An account link to a family record was removed.', '/roots');
  perform public.audit('genealogy.claim_revoked', c.person_id::text, jsonb_build_object('claim', _id));
end $$;

create or replace function public.genealogy_my_claims()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'status', c.status, 'initiated_by', c.initiated_by, 'created_at', c.created_at,
    'person', jsonb_build_object('id', p.id, 'given_name', p.given_name, 'surname', p.surname, 'birth_year', p.birth_year),
    'tree', jsonb_build_object('id', t.id, 'name', t.name, 'role', public.genealogy_role(t.id), 'owner_name', public.genealogy_display_name(t.owner_id)))
  from public.genealogy_claims c join public.persons p on p.id = c.person_id join public.family_trees t on t.id = c.tree_id
  where c.user_id = auth.uid() and c.status in ('pending_owner', 'pending_member', 'confirmed')
  order by c.created_at desc
$$;

-- ---------------------------------------------------------------- subject requests
/** A person linked to a record asks for correction, removal or restriction. Restriction applies immediately. */
create or replace function public.genealogy_subject_request(_person uuid, _kind text, _details text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; qid uuid; owner_ uuid;
begin
  select * into p from public.persons where id = _person and linked_user_id = uid;
  if not found then raise exception 'You can make this request only about a record linked to your own account. Otherwise, report the record.' using errcode = '42501'; end if;
  if _kind not in ('correction', 'removal', 'restriction') then raise exception 'Unknown request' using errcode = '22023'; end if;
  perform public.genealogy_throttle('subject_request', 10, interval '1 day');
  insert into public.genealogy_subject_requests (person_id, tree_id, requester_id, kind, details, status)
  values (_person, p.tree_id, uid, _kind, public.genealogy_text(_details, 2000, 'Details'), case when _kind = 'restriction' then 'accepted' else 'open' end) returning id into qid;
  if _kind = 'restriction' then
    update public.persons set restricted = true, restricted_by = 'subject', discoverable = false where id = _person;
    update public.genealogy_subject_requests set decided_at = now() where id = qid;
  end if;
  select owner_id into owner_ from public.family_trees where id = p.tree_id;
  perform public.genealogy_notify(owner_, 'genealogy_correction', 'Request about a family record',
    'A person recorded in your family tree made a request about their record.', '/roots/trees/' || p.tree_id || '/people/' || _person);
  perform public.audit('genealogy.subject_' || _kind, _person::text, null);
  return qid;
end $$;

create or replace function public.genealogy_subject_unrestrict(_person uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.persons set restricted = false, restricted_by = null where id = _person and linked_user_id = public.genealogy_uid() and restricted_by = 'subject';
  if not found then raise exception 'No restriction you requested was found on this record' using errcode = 'P0002'; end if;
  perform public.audit('genealogy.subject_unrestricted', _person::text, null);
end $$;

create or replace function public.genealogy_resolve_subject_request(_id uuid, _accept boolean, _response text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); q public.genealogy_subject_requests;
begin
  select * into q from public.genealogy_subject_requests where id = _id and status = 'open' for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(q.tree_id, 'owner');
  update public.genealogy_subject_requests set status = case when _accept then 'accepted' else 'declined' end,
    response = public.genealogy_text(_response, 2000, 'Response'), decided_by = uid, decided_at = now() where id = _id;
  perform public.genealogy_notify(q.requester_id, 'genealogy_correction', 'Your request was answered', 'The tree owner responded to your request about your record.', '/roots/privacy');
  if _accept and q.kind = 'removal' then
    update public.genealogy_claims set status = 'revoked', decided_at = now(), decided_by = uid where person_id = q.person_id and status = 'confirmed';
    delete from public.persons where id = q.person_id;
  end if;
  perform public.audit('genealogy.subject_request_' || case when _accept then 'accepted' else 'declined' end, q.person_id::text, jsonb_build_object('kind', q.kind));
end $$;

create or replace function public.genealogy_my_subject_requests()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', q.id, 'kind', q.kind, 'status', q.status, 'details', q.details, 'response', q.response, 'created_at', q.created_at,
    'person_id', q.person_id, 'person_name', (select concat_ws(' ', given_name, surname) from public.persons where id = q.person_id))
  from public.genealogy_subject_requests q where q.requester_id = auth.uid() order by q.created_at desc
$$;

create or replace function public.genealogy_owner_requests()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', q.id, 'kind', q.kind, 'status', q.status, 'details', q.details, 'created_at', q.created_at, 'tree_id', q.tree_id,
    'person_id', q.person_id, 'person_name', (select concat_ws(' ', given_name, surname) from public.persons where id = q.person_id),
    'requester', public.genealogy_display_name(q.requester_id))
  from public.genealogy_subject_requests q join public.family_trees t on t.id = q.tree_id
  where t.owner_id = auth.uid() and q.status = 'open' order by q.created_at
$$;

/** Everything awaiting the member: invitations, transfers, account links, link requests, comparisons. */
create or replace function public.genealogy_inbox()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); em text := public.genealogy_my_email();
begin
  return jsonb_build_object(
    'invitations', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'role', i.role, 'can_export', i.can_export, 'message', i.message,
      'created_at', i.created_at, 'tree_name', t.name, 'from', public.genealogy_display_name(i.invited_by))), '[]')
      from public.tree_invitations i join public.family_trees t on t.id = i.tree_id
      where i.status = 'pending' and (i.invitee_id = uid or (i.invitee_id is null and lower(i.email) = em))),
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tree_id', x.tree_id, 'tree_name', t.name, 'note', x.note,
      'from', public.genealogy_display_name(x.from_user), 'created_at', x.created_at)), '[]')
      from public.tree_ownership_transfers x join public.family_trees t on t.id = x.tree_id where x.status = 'pending' and x.to_user = uid),
    'claims_to_confirm', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'created_at', c.created_at, 'tree_name', t.name,
      'from', public.genealogy_display_name(c.invited_by),
      'person', jsonb_build_object('given_name', p.given_name, 'surname', p.surname, 'birth_year', p.birth_year))), '[]')
      from public.genealogy_claims c join public.persons p on p.id = c.person_id join public.family_trees t on t.id = c.tree_id
      where c.status = 'pending_member' and c.user_id = uid),
    'claims_to_approve', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'created_at', c.created_at, 'tree_id', t.id, 'tree_name', t.name, 'note', c.note,
      'member', public.genealogy_display_name(c.user_id),
      'person', jsonb_build_object('id', p.id, 'given_name', p.given_name, 'surname', p.surname, 'birth_year', p.birth_year))), '[]')
      from public.genealogy_claims c join public.persons p on p.id = c.person_id join public.family_trees t on t.id = c.tree_id
      where c.status = 'pending_owner' and t.owner_id = uid),
    'subject_requests', (select coalesce(jsonb_agg(x), '[]') from public.genealogy_owner_requests() x),
    'link_requests', (select count(*) from public.tree_link_requests l join public.family_trees t on t.id = l.target_tree
      where l.status = 'pending' and t.owner_id = uid),
    'comparisons', (select count(*) from public.genealogy_comparisons where recipient_id = uid and status = 'pending'));
end $$;

-- ================================================================ 13. relative discovery
/**
 * Deterministic comparison of two records (no AI). Returns reasons and a strength label — never a
 * percentage — or null when the evidence is too weak. A name is always required; a matching surname
 * alone is weak evidence and can never qualify on its own. Spouse/parent/source evidence from the
 * other family is used only when those records are themselves authorised for discovery.
 */
create or replace function public.genealogy_match(p public.persons, q public.persons, _min_score int default 6, _min_cats int default 3)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare score int := 0; reasons jsonb := '[]'; cats int := 0; name_ev boolean := false; d int;
begin
  if p.given_key is not null and p.given_key = q.given_key and p.surname_key is not null and p.surname_key = q.surname_key then
    score := score + 4; reasons := reasons || '["Matching full name"]'; cats := cats + 1; name_ev := true;
  else
    if p.given_key is not null and p.given_key = q.given_key then
      score := score + 2; reasons := reasons || '["Matching given name"]'; cats := cats + 1; name_ev := true;
    end if;
    if coalesce(p.surname_key = q.surname_key, false) or coalesce(public.genealogy_norm(p.birth_surname) = q.surname_key, false)
       or coalesce(p.surname_key = public.genealogy_norm(q.birth_surname), false) then
      score := score + 1; reasons := reasons || '["Matching surname (weak evidence on its own)"]'; cats := cats + 1;
    end if;
  end if;
  if not name_ev and (public.genealogy_tokens(array_to_string(p.alt_names, ' ')) && q.name_keys
      or public.genealogy_tokens(array_to_string(q.alt_names, ' ')) && p.name_keys) then
    score := score + 2; reasons := reasons || '["Matching alternative or historical spelling"]'; cats := cats + 1; name_ev := true;
  end if;
  if not name_ev then return null; end if;
  if p.birth_year is not null and q.birth_year is not null then
    d := abs(p.birth_year - q.birth_year);
    if d > 10 then return null; end if;
    if d = 0 then score := score + 3; reasons := reasons || '["Same birth year"]'; cats := cats + 1;
    elsif d <= 2 then score := score + 2; reasons := reasons || '["Similar birth year"]'; cats := cats + 1;
    elsif d <= 5 then score := score + 1; reasons := reasons || '["Birth years within five years"]'; cats := cats + 1; end if;
  end if;
  if p.death_year is not null and q.death_year is not null then
    d := abs(p.death_year - q.death_year);
    if d > 10 then return null; end if;
    if d <= 2 then score := score + 2; reasons := reasons || '["Similar year of death"]'; cats := cats + 1; end if;
  end if;
  if public.genealogy_norm(p.ancestral_village) = public.genealogy_norm(q.ancestral_village) then
    score := score + 2; reasons := reasons || '["Matching ancestral village or town"]'; cats := cats + 1;
  end if;
  if public.genealogy_norm(p.ancestral_district) = public.genealogy_norm(q.ancestral_district) then
    score := score + 1; reasons := reasons || '["Matching ancestral district"]'; cats := cats + 1;
  end if;
  if public.genealogy_norm(p.birth_place) = public.genealogy_norm(q.birth_place) then
    score := score + 1; reasons := reasons || '["Matching birthplace"]'; cats := cats + 1;
  end if;
  if p.id is not null and exists (
    select 1 from public.relationships r1 join public.persons s1 on s1.id = case when r1.person_a = p.id then r1.person_b else r1.person_a end,
      public.relationships r2 join public.persons s2 on s2.id = case when r2.person_a = q.id then r2.person_b else r2.person_a end
    where r1.kind = 'spouse_of' and p.id in (r1.person_a, r1.person_b) and r2.kind = 'spouse_of' and q.id in (r2.person_a, r2.person_b)
      and public.genealogy_discoverable(s2) and s1.given_key = s2.given_key and coalesce(s1.surname_key = s2.surname_key, true)) then
    score := score + 3; reasons := reasons || '["Matching recorded spouse"]'; cats := cats + 1;
  end if;
  if p.id is not null and exists (
    select 1 from public.relationships r1 join public.persons s1 on s1.id = r1.person_a, public.relationships r2 join public.persons s2 on s2.id = r2.person_a
    where r1.kind = 'parent_of' and r1.person_b = p.id and r2.kind = 'parent_of' and r2.person_b = q.id
      and public.genealogy_discoverable(s2) and s1.given_key = s2.given_key and coalesce(s1.surname_key = s2.surname_key, true)) then
    score := score + 3; reasons := reasons || '["Matching recorded parent"]'; cats := cats + 1;
  end if;
  if p.id is not null and exists (
    select 1 from public.genealogy_citations c1 join public.genealogy_sources s1 on s1.id = c1.source_id,
      public.genealogy_citations c2 join public.genealogy_sources s2 on s2.id = c2.source_id
    where c1.target_type = 'person' and c1.target_id = p.id and c2.target_type = 'person' and c2.target_id = q.id and s2.shareable
      and (public.genealogy_norm(s1.title) = public.genealogy_norm(s2.title) or public.genealogy_norm(s1.citation) = public.genealogy_norm(s2.citation))) then
    score := score + 2; reasons := reasons || '["Matching authorised historical source"]'; cats := cats + 1;
  end if;
  if score < _min_score or cats < _min_cats then return null; end if;
  return jsonb_build_object('reasons', reasons, 'strength', case when score >= 10 then 'strong' else 'possible' end, 'score', score);
end $$;

/** Creates or refreshes one persistent suggestion; notifies only when it is new (no duplicates for unchanged records). */
create or replace function public.genealogy_suggest_pair(_p uuid, _q uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.persons; q public.persons; m jsonb; owner_ uuid;
begin
  select * into p from public.persons where id = _p;
  select * into q from public.persons where id = _q;
  if p.id is null or q.id is null or p.tree_id = q.tree_id or p.living_status <> 'deceased' or p.restricted or not public.genealogy_discoverable(q) then
    delete from public.genealogy_suggestions where person_id = _p and candidate_id = _q and status = 'new';
    return;
  end if;
  if exists (select 1 from public.genealogy_person_links where person_a = least(_p, _q) and person_b = greatest(_p, _q) and status <> 'revoked') then return; end if;
  m := public.genealogy_match(p, q);
  if m is null then
    delete from public.genealogy_suggestions where person_id = _p and candidate_id = _q and status = 'new';
    return;
  end if;
  if exists (select 1 from public.genealogy_suggestions where person_id = _p and candidate_id = _q) then
    update public.genealogy_suggestions set reasons = m->'reasons', strength = m->>'strength', updated_at = now()
    where person_id = _p and candidate_id = _q and status = 'new' and reasons is distinct from m->'reasons';
  else
    insert into public.genealogy_suggestions (person_id, candidate_id, reasons, strength) values (_p, _q, m->'reasons', m->>'strength');
    select owner_id into owner_ from public.family_trees where id = p.tree_id;
    if not exists (select 1 from public.notifications where user_id = owner_ and kind = 'genealogy_suggestion' and created_at > now() - interval '6 hours') then
      perform public.notify_user(owner_, 'genealogy_suggestion', 'Potential shared ancestor', 'Kita Roots found a historical record that may match one of your ancestors.', '/roots/discover', null);
    end if;
  end if;
end $$;

/** Refreshes persistent suggestions involving one record (both as a member's ancestor and as a discoverable candidate). */
create or replace function public.genealogy_suggest_for(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c uuid; p public.persons;
begin
  select * into p from public.persons where id = _id;
  if not found then return; end if;
  if p.living_status = 'deceased' and not p.restricted and cardinality(p.name_keys) > 0 then
    for c in select q.id from public.persons q where q.discoverable and q.tree_id <> p.tree_id and q.name_keys && p.name_keys limit 50 loop
      perform public.genealogy_suggest_pair(p.id, c);
    end loop;
  end if;
  if public.genealogy_discoverable(p) then
    for c in select q.id from public.persons q where q.living_status = 'deceased' and not q.restricted and q.tree_id <> p.tree_id
      and q.name_keys && p.name_keys limit 200 loop
      perform public.genealogy_suggest_pair(c, p.id);
    end loop;
  else
    delete from public.genealogy_suggestions where candidate_id = p.id and status = 'new';
  end if;
end $$;

create or replace function public.genealogy_person_suggest()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('genealogy.bulk', true) = 'on' then return null; end if;
  perform public.genealogy_suggest_for(new.id);
  return null;
end $$;
create trigger persons_suggest after insert or update on public.persons for each row execute function public.genealogy_person_suggest();

create or replace function public.genealogy_refresh_suggestions(_tree uuid)
returns int language plpgsql security definer set search_path = public as $$
declare p uuid; c uuid; n int := 0;
begin
  perform public.genealogy_require(_tree, 'owner');
  perform public.genealogy_throttle('refresh_suggestions', 10, interval '1 day');
  for p in select id from public.persons where tree_id = _tree and living_status = 'deceased' and not restricted limit 1000 loop
    for c in select q.id from public.persons q join public.persons me on me.id = p
      where q.discoverable and q.tree_id <> _tree and q.name_keys && me.name_keys limit 50 loop
      perform public.genealogy_suggest_pair(p, c);
    end loop;
  end loop;
  select count(*) into n from public.genealogy_suggestions s join public.persons x on x.id = s.person_id where x.tree_id = _tree and s.status = 'new';
  return n;
end $$;

/** Switches the member's community discovery on or off (the master switch for their discoverable ancestors). */
create or replace function public.genealogy_set_discovery(_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p uuid; c uuid;
begin
  update public.user_settings set tree_searchable = coalesce(_on, false) where user_id = uid;
  if not coalesce(_on, false) then
    delete from public.genealogy_suggestions s using public.persons q, public.family_trees t
    where s.candidate_id = q.id and q.tree_id = t.id and t.owner_id = uid and s.status = 'new';
  else
    for p in select q.id from public.persons q join public.family_trees t on t.id = q.tree_id where t.owner_id = uid and q.discoverable limit 500 loop
      for c in select x.id from public.persons x join public.persons me on me.id = p where x.living_status = 'deceased' and not x.restricted
        and x.tree_id <> me.tree_id and x.name_keys && me.name_keys limit 200 loop
        perform public.genealogy_suggest_pair(c, p);
      end loop;
    end loop;
  end if;
  perform public.audit('genealogy.discovery_' || case when _on then 'enabled' else 'disabled' end, uid::text, null);
end $$;

create or replace function public.genealogy_suggestions_list()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'status', s.status, 'strength', s.strength, 'reasons', s.reasons, 'created_at', s.created_at,
    'mine', public.genealogy_person_json(p, 'owner', auth.uid()) || jsonb_build_object('tree_name', t.name),
    'candidate', public.genealogy_public_json(q),
    'family_key', md5(q.tree_id::text || auth.uid()::text),
    'request_status', (select l.status from public.tree_link_requests l where least(l.from_person, l.to_person) = least(p.id, q.id)
      and greatest(l.from_person, l.to_person) = greatest(p.id, q.id) order by l.created_at desc limit 1))
  from public.genealogy_suggestions s join public.persons p on p.id = s.person_id join public.family_trees t on t.id = p.tree_id
  join public.persons q on q.id = s.candidate_id
  where t.owner_id = auth.uid() and s.status in ('new', 'requested') and public.genealogy_discoverable(q)
  order by s.strength = 'strong' desc, s.created_at desc limit 200
$$;

create or replace function public.genealogy_dismiss_suggestion(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.genealogy_suggestions s set status = 'dismissed', updated_at = now()
  from public.persons p join public.family_trees t on t.id = p.tree_id
  where s.id = _id and p.id = s.person_id and t.owner_id = public.genealogy_uid();
  if not found then raise exception 'Suggestion not found' using errcode = 'P0002'; end if;
end $$;

/** Search of explicitly discoverable deceased records only. Rate limited; at most 20 results; a given name is required. */
create or replace function public.genealogy_discover(_q jsonb)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); s public.persons; mine uuid[] := public.genealogy_my_trees(uid); crit int := 0;
begin
  s.given_name := public.genealogy_text(_q->>'given_name', 80, 'Given name');
  s.surname := public.genealogy_text(_q->>'surname', 80, 'Surname');
  s.alt_names := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(_q->'alt_names', '[]')) x), '{}');
  s.birth_year := public.genealogy_int(_q->'birth_year', 1000, 2200, 'Birth year');
  s.death_year := public.genealogy_int(_q->'death_year', 1000, 2200, 'Death year');
  s.ancestral_village := public.genealogy_text(_q->>'village', 160, 'Village');
  s.ancestral_district := public.genealogy_text(_q->>'district', 80, 'District');
  s.birth_place := public.genealogy_text(_q->>'birth_place', 160, 'Birthplace');
  if s.given_name is null and cardinality(s.alt_names) = 0 then
    raise exception 'Add a given name. A surname alone is weak evidence and is never used to suggest relatives.' using errcode = '22023';
  end if;
  crit := (s.surname is not null)::int + (s.birth_year is not null)::int + (s.death_year is not null)::int
    + (s.ancestral_village is not null)::int + (s.ancestral_district is not null)::int + (s.birth_place is not null)::int;
  if crit < 1 then raise exception 'Add at least one more detail: a surname, a year or a place' using errcode = '22023'; end if;
  perform public.genealogy_throttle('discover', 30, interval '1 hour');
  s.given_key := (select t from unnest(string_to_array(public.genealogy_norm(s.given_name), ' ')) with ordinality u(t, i) where t not in ('bin', 'binti') order by i limit 1);
  s.surname_key := public.genealogy_norm(s.surname);
  s.name_keys := public.genealogy_tokens(concat_ws(' ', s.given_name, s.surname, array_to_string(s.alt_names, ' ')));
  return query
    select x.j || jsonb_build_object('reasons', x.m->'reasons', 'strength', x.m->>'strength')
    from (select public.genealogy_public_json(q) j, public.genealogy_match(s, q, 4, 2) m from public.persons q
          where q.discoverable and q.name_keys && s.name_keys and not (q.tree_id = any(mine)) and public.genealogy_discoverable(q) limit 500) x
    where x.m is not null order by (x.m->>'score')::int desc limit 20;
end $$;

-- ================================================================ 14. cross-tree linking
create or replace function public.genealogy_link_finalize(_req uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare l public.tree_link_requests; lid uuid; so uuid; tw uuid; a uuid; b uuid;
begin
  select * into l from public.tree_link_requests where id = _req for update;
  select owner_id into so from public.family_trees where id = l.source_tree;
  select owner_id into tw from public.family_trees where id = l.target_tree;
  -- Each side must have been approved by that side's current owner.
  if l.source_decided_by is distinct from so or l.target_decided_by is distinct from tw then return null; end if;
  a := least(l.from_person, l.to_person); b := greatest(l.from_person, l.to_person);
  insert into public.genealogy_person_links (person_a, person_b, request_id, a_allows, b_allows)
  values (a, b, _req, case when a = l.from_person then l.source_allows else l.target_allows end, case when b = l.from_person then l.source_allows else l.target_allows end)
  returning id into lid;
  update public.tree_link_requests set status = 'approved', approved_by_source = true, approved_by_target = true, updated_at = now() where id = _req;
  update public.genealogy_suggestions set status = 'linked', updated_at = now()
  where (person_id = l.from_person and candidate_id = l.to_person) or (person_id = l.to_person and candidate_id = l.from_person);
  perform public.genealogy_notify(so, 'genealogy_connection', 'Family connection confirmed', 'A family connection request was approved by both families.', '/roots/connections');
  perform public.genealogy_notify(tw, 'genealogy_connection', 'Family connection confirmed', 'A family connection request was approved by both families.', '/roots/connections');
  perform public.audit('genealogy.link_confirmed', lid::text, jsonb_build_object('request', _req));
  return lid;
exception when unique_violation then
  raise exception 'These records are already connected' using errcode = '23505';
end $$;

/**
 * Ask another family to confirm that one of your deceased ancestors and one of their records are the
 * same individual. The target must be discoverable (or in a tree you own). Living people are never
 * linked this way — they connect only by claiming their own records.
 */
create or replace function public.genealogy_link_request(_from uuid, _to uuid, _message text default null, _allow_comparison boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; q public.persons; rid uuid; tw uuid;
begin
  select * into p from public.persons where id = _from;
  select * into q from public.persons where id = _to;
  if p.id is null or public.genealogy_role(p.tree_id, uid) is distinct from 'owner' then
    raise exception 'Choose a record from a family tree you own' using errcode = '42501';
  end if;
  select owner_id into tw from public.family_trees where id = q.tree_id;
  if q.id is null or (tw <> uid and not public.genealogy_discoverable(q)) then
    raise exception 'That record is not available for connection requests' using errcode = 'P0002';
  end if;
  if p.tree_id = q.tree_id then raise exception 'Both records are in the same family tree' using errcode = '23514'; end if;
  if p.living_status <> 'deceased' or q.living_status <> 'deceased' then
    raise exception 'Only deceased ancestors can be linked between families. Living people connect only by claiming their own records.' using errcode = '23514';
  end if;
  if exists (select 1 from public.genealogy_person_links where person_a = least(_from, _to) and person_b = greatest(_from, _to) and status <> 'revoked') then
    raise exception 'These records are already connected' using errcode = '23505';
  end if;
  perform public.genealogy_throttle('link_request', 20, interval '1 day');
  insert into public.tree_link_requests (from_person, to_person, requested_by, source_tree, target_tree, message, thread, source_allows,
    source_decided_by, source_decided_at, approved_by_source)
  values (_from, _to, uid, p.tree_id, q.tree_id, public.genealogy_text(_message, 1000, 'Message'),
    case when nullif(btrim(coalesce(_message, '')), '') is null then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('side', 'source', 'body', public.genealogy_text(_message, 1000, 'Message'), 'at', now())) end,
    coalesce(_allow_comparison, false), uid, now(), true)
  returning id into rid;
  update public.genealogy_suggestions set status = 'requested', updated_at = now() where person_id = _from and candidate_id = _to and status = 'new';
  if tw = uid then
    update public.tree_link_requests set target_allows = coalesce(_allow_comparison, false), target_decided_by = uid, target_decided_at = now() where id = rid;
    perform public.genealogy_link_finalize(rid);
  else
    perform public.genealogy_notify(tw, 'genealogy_link_request', 'Family connection request',
      'Another family thinks one of their ancestors may be the same person as a record in your tree.', '/roots/connections');
  end if;
  perform public.audit('genealogy.link_requested', rid::text, null);
  return rid;
exception when unique_violation then
  raise exception 'A connection request between these records is already open' using errcode = '23505';
end $$;

/** action: approve | decline | request_info. Each side is approved only by that side's current owner. */
create or replace function public.genealogy_link_respond(_id uuid, _action text, _note text default null, _allow_comparison boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); l public.tree_link_requests; so uuid; tw uuid; side text;
begin
  select * into l from public.tree_link_requests where id = _id and status in ('pending', 'info_requested') for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  select owner_id into so from public.family_trees where id = l.source_tree;
  select owner_id into tw from public.family_trees where id = l.target_tree;
  side := case when uid = tw and l.target_decided_by is null then 'target' when uid = so and l.source_decided_by is null then 'source' end;
  if side is null then raise exception 'Only the owner of the other family tree can respond to this request' using errcode = '42501'; end if;
  if _action = 'approve' then
    if side = 'target' then
      update public.tree_link_requests set target_decided_by = uid, target_decided_at = now(), target_allows = coalesce(_allow_comparison, false), updated_at = now() where id = _id;
    else
      update public.tree_link_requests set source_decided_by = uid, source_decided_at = now(), source_allows = coalesce(_allow_comparison, false), updated_at = now() where id = _id;
    end if;
    if public.genealogy_link_finalize(_id) is null then
      perform public.genealogy_notify(case when side = 'target' then so else tw end, 'genealogy_link_request', 'Your approval is needed',
        'A family connection request needs your approval because the tree changed hands.', '/roots/connections');
      return 'awaiting_other_owner';
    end if;
    return 'approved';
  elsif _action = 'decline' then
    update public.tree_link_requests set status = 'declined', updated_at = now(),
      thread = thread || jsonb_build_array(jsonb_build_object('side', side, 'body', coalesce(public.genealogy_text(_note, 1000, 'Note'), 'Declined'), 'at', now())) where id = _id;
    perform public.genealogy_notify(case when side = 'target' then so else tw end, 'genealogy_link_request', 'Family connection declined',
      'The other family declined a connection request.', '/roots/connections');
    perform public.audit('genealogy.link_declined', _id::text, null);
    return 'declined';
  elsif _action = 'request_info' then
    if char_length(coalesce(btrim(_note), '')) < 5 then raise exception 'Please say what information would help' using errcode = '22023'; end if;
    update public.tree_link_requests set status = 'info_requested', updated_at = now(),
      thread = thread || jsonb_build_array(jsonb_build_object('side', side, 'body', public.genealogy_text(_note, 1000, 'Note'), 'at', now())) where id = _id;
    perform public.genealogy_notify(so, 'genealogy_link_request', 'More information requested', 'The other family asked for more information about a connection request.', '/roots/connections');
    return 'info_requested';
  end if;
  raise exception 'Unknown action' using errcode = '22023';
end $$;

create or replace function public.genealogy_link_reply(_id uuid, _message text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); l public.tree_link_requests; tw uuid;
begin
  select * into l from public.tree_link_requests where id = _id and status = 'info_requested' for update;
  if not found or public.genealogy_role(l.source_tree, uid) is distinct from 'owner' then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if char_length(coalesce(btrim(_message), '')) < 2 then raise exception 'Please write a reply' using errcode = '22023'; end if;
  update public.tree_link_requests set status = 'pending', updated_at = now(),
    thread = thread || jsonb_build_array(jsonb_build_object('side', 'source', 'body', public.genealogy_text(_message, 1000, 'Reply'), 'at', now())) where id = _id;
  select owner_id into tw from public.family_trees where id = l.target_tree;
  perform public.genealogy_notify(tw, 'genealogy_link_request', 'Reply to your question', 'The other family replied about a connection request.', '/roots/connections');
end $$;

create or replace function public.genealogy_link_cancel(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.tree_link_requests;
begin
  select * into l from public.tree_link_requests where id = _id and status in ('pending', 'info_requested');
  if not found or public.genealogy_role(l.source_tree, public.genealogy_uid()) is distinct from 'owner' then raise exception 'Request not found' using errcode = 'P0002'; end if;
  update public.tree_link_requests set status = 'cancelled', updated_at = now() where id = _id;
  update public.genealogy_suggestions set status = 'new' where person_id = l.from_person and candidate_id = l.to_person and status = 'requested';
end $$;

create or replace function public.genealogy_link_requests()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', l.id, 'status', l.status, 'thread', l.thread, 'created_at', l.created_at, 'updated_at', l.updated_at,
    'direction', case when st.owner_id = auth.uid() then 'outgoing' else 'incoming' end,
    'needs_my_decision', l.status in ('pending', 'info_requested') and (
      (tt.owner_id = auth.uid() and l.target_decided_by is null) or (st.owner_id = auth.uid() and l.source_decided_by is null)),
    'mine', case when st.owner_id = auth.uid() then public.genealogy_person_json(pf, 'owner', auth.uid()) || jsonb_build_object('tree_name', st.name)
      else public.genealogy_person_json(pt, 'owner', auth.uid()) || jsonb_build_object('tree_name', tt.name) end,
    'theirs', case when st.owner_id = auth.uid() then public.genealogy_public_json(pt)
      else public.genealogy_public_json(pf) || jsonb_build_object('family', st.name, 'requested_by', public.genealogy_display_name(l.requested_by)) end)
  from public.tree_link_requests l
  join public.family_trees st on st.id = l.source_tree join public.family_trees tt on tt.id = l.target_tree
  join public.persons pf on pf.id = l.from_person join public.persons pt on pt.id = l.to_person
  where auth.uid() in (st.owner_id, tt.owner_id) and l.status in ('pending', 'info_requested', 'declined')
  order by l.updated_at desc limit 200
$$;

/** Confirmed (and disputed) connections touching a tree the member belongs to. No access to the other tree is granted. */
create or replace function public.genealogy_connections()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', l.id, 'status', l.status, 'allow_comparison', l.allow_comparison, 'confirmed_at', l.confirmed_at,
    'dispute_note', l.dispute_note, 'disputed_by', l.disputed_by,
    'my_side_allows', case when mine.id = l.person_a then l.a_allows else l.b_allows end,
    'can_manage', mt.owner_id = auth.uid(),
    'mine', public.genealogy_person_json(mine, public.genealogy_role(mt.id), auth.uid()) || jsonb_build_object('tree_name', mt.name),
    'theirs', public.genealogy_public_json(other) || jsonb_build_object('family', ot.name, 'owner_name', public.genealogy_display_name(ot.owner_id),
      'shared_tree', public.genealogy_role(ot.id) is not null))
  from public.genealogy_person_links l
  join public.persons mine on mine.id in (l.person_a, l.person_b)
  join public.family_trees mt on mt.id = mine.tree_id
  join public.persons other on other.id = case when mine.id = l.person_a then l.person_b else l.person_a end
  join public.family_trees ot on ot.id = other.tree_id
  where l.status in ('confirmed', 'disputed') and public.genealogy_role(mt.id) is not null
  order by l.confirmed_at desc limit 300
$$;

create or replace function public.genealogy_my_link_side(_link uuid, _uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.persons p join public.family_trees t on t.id = p.tree_id where p.id = l.person_a and t.owner_id = _uid) then 'a'
    when exists (select 1 from public.persons p join public.family_trees t on t.id = p.tree_id where p.id = l.person_b and t.owner_id = _uid) then 'b' end
  from public.genealogy_person_links l where l.id = _link
$$;

create or replace function public.genealogy_link_other_owner(_link uuid, _side text)
returns uuid language sql stable security definer set search_path = public as $$
  select t.owner_id from public.genealogy_person_links l join public.persons p on p.id = case when _side = 'a' then l.person_b else l.person_a end
  join public.family_trees t on t.id = p.tree_id where l.id = _link
$$;

create or replace function public.genealogy_link_set_comparison(_link uuid, _allow boolean)
returns void language plpgsql security definer set search_path = public as $$
declare side text := public.genealogy_my_link_side(_link, public.genealogy_uid());
begin
  if side is null then raise exception 'Only an owner of one of the connected trees can change this' using errcode = '42501'; end if;
  if side = 'a' then update public.genealogy_person_links set a_allows = coalesce(_allow, false) where id = _link;
  else update public.genealogy_person_links set b_allows = coalesce(_allow, false) where id = _link; end if;
  perform public.audit('genealogy.link_comparison_' || case when _allow then 'allowed' else 'withdrawn' end, _link::text, null);
end $$;

create or replace function public.genealogy_link_revoke(_link uuid, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); side text := public.genealogy_my_link_side(_link, uid);
begin
  if side is null then raise exception 'Only an owner of one of the connected trees can revoke this connection' using errcode = '42501'; end if;
  update public.genealogy_person_links set status = 'revoked', revoked_at = now(), revoked_by = uid where id = _link and status <> 'revoked';
  if not found then raise exception 'Connection not found' using errcode = 'P0002'; end if;
  update public.genealogy_suggestions s set status = 'dismissed' from public.genealogy_person_links l
  where l.id = _link and ((s.person_id = l.person_a and s.candidate_id = l.person_b) or (s.person_id = l.person_b and s.candidate_id = l.person_a));
  perform public.genealogy_notify(public.genealogy_link_other_owner(_link, side), 'genealogy_connection', 'Family connection revoked',
    'The other family revoked a connection with your tree. Your own records are unchanged.', '/roots/connections');
  perform public.audit('genealogy.link_revoked', _link::text, jsonb_build_object('note', _note));
end $$;

/** Disputed connections stay visible to both owners but are excluded from every relationship calculation. */
create or replace function public.genealogy_link_dispute(_link uuid, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); side text := public.genealogy_my_link_side(_link, uid);
begin
  if side is null then raise exception 'Only an owner of one of the connected trees can dispute this connection' using errcode = '42501'; end if;
  if char_length(coalesce(btrim(_note), '')) < 5 then raise exception 'Please explain why this connection is disputed' using errcode = '22023'; end if;
  update public.genealogy_person_links set status = 'disputed', dispute_note = public.genealogy_text(_note, 2000, 'Note'), disputed_by = 'owner', disputed_by_user = uid
  where id = _link and status = 'confirmed';
  if not found then raise exception 'Connection not found' using errcode = 'P0002'; end if;
  perform public.genealogy_notify(public.genealogy_link_other_owner(_link, side), 'genealogy_dispute', 'Family connection disputed',
    'The other family disputed a connection with your tree. It is excluded from relationship calculations until resolved.', '/roots/connections');
  perform public.audit('genealogy.link_disputed', _link::text, jsonb_build_object('note', _note));
end $$;

/** The owner who disputed a connection may restore it; a moderator dispute can only be resolved by moderators. */
create or replace function public.genealogy_link_restore(_link uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid();
begin
  update public.genealogy_person_links set status = 'confirmed', dispute_note = null, disputed_by = null, disputed_by_user = null
  where id = _link and status = 'disputed' and disputed_by = 'owner' and disputed_by_user = uid;
  if not found then raise exception 'Only the owner who disputed this connection can restore it' using errcode = '42501'; end if;
  perform public.audit('genealogy.link_restored', _link::text, null);
end $$;

/** Trees the member belongs to and the trees directly connected to them — never the wider network. */
create or replace function public.genealogy_network()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); mine uuid[] := public.genealogy_my_trees(uid);
begin
  return jsonb_build_object(
    'trees', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', public.genealogy_role(t.id), 'mine', true,
      'people', public.genealogy_visible_count(t.id, public.genealogy_role(t.id), uid), 'network_participation', t.network_participation)), '[]')
      from public.family_trees t where t.id = any(mine)),
    'linked', (select coalesce(jsonb_agg(x), '[]') from (
      select jsonb_build_object('id', ot.id, 'name', ot.name, 'owner_name', public.genealogy_display_name(ot.owner_id), 'mine', false,
        'network_participation', ot.network_participation) x
      from public.family_trees ot where not (ot.id = any(mine)) and exists (
        select 1 from public.genealogy_person_links l join public.persons a on a.id = l.person_a join public.persons b on b.id = l.person_b
        where l.status in ('confirmed', 'disputed') and ((a.tree_id = ot.id and b.tree_id = any(mine)) or (b.tree_id = ot.id and a.tree_id = any(mine))))) q),
    'edges', (select coalesce(jsonb_agg(jsonb_build_object('a', e.ta, 'b', e.tb, 'confirmed', e.c, 'disputed', e.d)), '[]') from (
      select least(a.tree_id, b.tree_id) ta, greatest(a.tree_id, b.tree_id) tb, count(*) filter (where l.status = 'confirmed') c, count(*) filter (where l.status = 'disputed') d
      from public.genealogy_person_links l join public.persons a on a.id = l.person_a join public.persons b on b.id = l.person_b
      where l.status in ('confirmed', 'disputed') and (a.tree_id = any(mine) or b.tree_id = any(mine))
      group by 1, 2) e));
end $$;

-- ================================================================ 15. relationship calculator
/**
 * Calculates the recorded relationship between two records the caller can see. Authorised trees: the
 * caller's own trees plus trees whose owners opted in to network participation (reached only through
 * confirmed, comparison-authorised connections). Names are disclosed only for records in the caller's
 * own trees; records from other families appear as "a recorded ancestor in a connected family tree".
 */
create or replace function public.genealogy_calculate(_a uuid, _b uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); pa public.persons; pb public.persons; ra text; rb text; mine uuid[] := public.genealogy_my_trees(uid); res jsonb;
begin
  select * into pa from public.persons where id = _a;
  select * into pb from public.persons where id = _b;
  ra := public.genealogy_role(pa.tree_id, uid); rb := public.genealogy_role(pb.tree_id, uid);
  if pa.id is null or pb.id is null or not public.genealogy_visible(pa, ra, uid) or not public.genealogy_visible(pb, rb, uid) then
    raise exception 'Family member not found' using errcode = 'P0002';
  end if;
  perform public.genealogy_throttle('calculate', 120, interval '1 hour');
  res := public.genealogy_relate(array[_a], array[_b], mine);
  return public.genealogy_present(res, mine, case when pb.restricted and not public.genealogy_full_access(pb, rb, uid) then null else pb.gender end, true,
      array[public.genealogy_person_json(pa, ra, uid)->>'given_name', public.genealogy_person_json(pb, rb, uid)->>'given_name'])
    || jsonb_build_object('a', public.genealogy_person_json(pa, ra, uid), 'b', public.genealogy_person_json(pb, rb, uid),
      'same_tree', pa.tree_id = pb.tree_id, 'computed_at', now());
end $$;

-- ================================================================ 16. "How are we related?"
/** A member's own confirmed records inside the trees authorised for one comparison. */
create or replace function public.genealogy_member_start(_uid uuid, _trees uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}') from public.persons p join public.family_trees t on t.id = p.tree_id
  where p.linked_user_id = _uid and (t.id = any(_trees) or (t.network_participation and t.status = 'active'))
$$;

create or replace function public.genealogy_member_gender(_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select gender from public.persons where linked_user_id = _uid and gender is not null limit 1
$$;

/** Request by exact email. The response is identical whether or not the address belongs to a member. */
create or replace function public.genealogy_compare_request(_email text, _share_path boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); target uuid;
begin
  perform public.genealogy_throttle('compare_request', 10, interval '1 day');
  target := public.genealogy_user_by_email(_email);
  if target is null or target = uid then return; end if;
  if exists (select 1 from public.genealogy_comparisons where least(requester_id, recipient_id) = least(uid, target)
     and greatest(requester_id, recipient_id) = greatest(uid, target) and status in ('pending', 'accepted')) then return; end if;
  insert into public.genealogy_comparisons (requester_id, recipient_id, requester_shares_path) values (uid, target, coalesce(_share_path, false));
  perform public.genealogy_notify(target, 'genealogy_comparison', 'How are we related?', 'A member asked to compare family records with you.', '/roots/related');
end $$;

create or replace function public.genealogy_compare_respond(_id uuid, _accept boolean, _share_path boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_comparisons;
begin
  select * into c from public.genealogy_comparisons where id = _id and recipient_id = uid and status = 'pending' for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  update public.genealogy_comparisons set status = case when _accept then 'accepted' else 'declined' end, recipient_shares_path = coalesce(_share_path, false),
    responded_at = now() where id = _id;
  perform public.genealogy_notify(c.requester_id, 'genealogy_comparison', case when _accept then 'Comparison accepted' else 'Comparison declined' end,
    case when _accept then 'A member agreed to compare family records with you.' else 'A member declined your comparison request.' end, '/roots/related');
  perform public.audit('genealogy.comparison_' || case when _accept then 'accepted' else 'declined' end, _id::text, null);
end $$;

create or replace function public.genealogy_compare_set_share(_id uuid, _share boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid();
begin
  update public.genealogy_comparisons set requester_shares_path = case when requester_id = uid then coalesce(_share, false) else requester_shares_path end,
    recipient_shares_path = case when recipient_id = uid then coalesce(_share, false) else recipient_shares_path end
  where id = _id and uid in (requester_id, recipient_id) and status in ('pending', 'accepted');
  if not found then raise exception 'Comparison not found' using errcode = 'P0002'; end if;
end $$;

/** Either member withdraws consent at any time; no further comparison can run. */
create or replace function public.genealogy_compare_revoke(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_comparisons;
begin
  select * into c from public.genealogy_comparisons where id = _id and uid in (requester_id, recipient_id) and status in ('pending', 'accepted') for update;
  if not found then raise exception 'Comparison not found' using errcode = 'P0002'; end if;
  update public.genealogy_comparisons set status = case when c.status = 'pending' and uid = c.requester_id then 'cancelled' else 'revoked' end,
    result = null, result_version = null, computed_at = null where id = _id;
  if c.status = 'accepted' then
    perform public.genealogy_notify(case when uid = c.requester_id then c.recipient_id else c.requester_id end, 'genealogy_comparison', 'Comparison consent withdrawn',
      'A member withdrew consent for a family relationship comparison.', '/roots/related');
  end if;
  perform public.audit('genealogy.comparison_revoked', _id::text, null);
end $$;

create or replace function public.genealogy_compare_result(_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_comparisons; other uuid; trees uuid[]; sa uuid[]; sb uuid[]; raw jsonb; key text;
  detail boolean; disclose uuid[]; ver bigint := public.genealogy_version();
begin
  select * into c from public.genealogy_comparisons where id = _id and uid in (requester_id, recipient_id);
  if not found then raise exception 'Comparison not found' using errcode = 'P0002'; end if;
  if c.status = 'pending' then return jsonb_build_object('status', 'consent_required', 'explanation', 'Waiting for both members to consent.'); end if;
  if c.status <> 'accepted' then return jsonb_build_object('status', 'unavailable', 'explanation', 'This comparison is no longer available because consent was declined or withdrawn.'); end if;
  other := case when uid = c.requester_id then c.recipient_id else c.requester_id end;
  trees := public.genealogy_owned_trees(c.requester_id) || public.genealogy_owned_trees(c.recipient_id);
  sa := public.genealogy_member_start(uid, trees); sb := public.genealogy_member_start(other, trees);
  if cardinality(sa) = 0 or cardinality(sb) = 0 then
    return jsonb_build_object('status', 'link_required', 'you_linked', cardinality(sa) > 0, 'they_linked', cardinality(sb) > 0,
      'explanation', 'Both members need a confirmed link between their account and their own record in a family tree that takes part in comparisons.');
  end if;
  perform public.genealogy_throttle('compare_run', 60, interval '1 hour');
  key := case when uid = c.requester_id then 'r' else 'p' end;
  if c.result_version = ver and c.result ? key then
    raw := c.result->key;
  else
    raw := public.genealogy_relate(sa, sb, trees);
    update public.genealogy_comparisons set result = case when result_version = ver then coalesce(result, '{}') else '{}' end || jsonb_build_object(key, raw),
      result_version = ver, computed_at = now() where id = _id;
  end if;
  detail := c.requester_shares_path and c.recipient_shares_path;
  disclose := public.genealogy_my_trees(uid) || case when detail then public.genealogy_owned_trees(other) else '{}' end;
  return public.genealogy_present(raw, disclose, public.genealogy_member_gender(other), detail, null)
    || jsonb_build_object('path_shared', detail, 'computed_at', now(), 'graph_version', ver);
end $$;

create or replace function public.genealogy_comparisons_list()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'status', c.status, 'direction', case when c.requester_id = auth.uid() then 'outgoing' else 'incoming' end,
    'other_name', public.genealogy_display_name(case when c.requester_id = auth.uid() then c.recipient_id else c.requester_id end),
    'i_share_path', case when c.requester_id = auth.uid() then c.requester_shares_path else c.recipient_shares_path end,
    'they_share_path', case when c.requester_id = auth.uid() then c.recipient_shares_path else c.requester_shares_path end,
    'created_at', c.created_at, 'responded_at', c.responded_at, 'computed_at', c.computed_at)
  from public.genealogy_comparisons c where auth.uid() in (c.requester_id, c.recipient_id) and c.status in ('pending', 'accepted', 'declined')
  order by c.created_at desc
$$;

-- ================================================================ 17. Kita Matrimony shared-ancestor check
/** Turning the preference off also withdraws every introduction-specific consent. */
create or replace function public.matrimony_set_ancestor_check(_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any');
begin
  update public.matrimony_profiles set allow_ancestor_check = coalesce(_on, false), updated_at = now() where user_id = p.user_id;
  if not coalesce(_on, false) then delete from public.matrimony_ancestor_consents where user_id = p.user_id; end if;
  perform public.matrimony_sync(p.user_id);
end $$;

create or replace function public.matrimony_ancestor_consent(_intro uuid, _on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); x public.matrimony_introductions; other uuid;
begin
  select * into x from public.matrimony_introductions where id = _intro and uid in (user_a, user_b) and status = 'active';
  if not found then raise exception 'Introduction not found' using errcode = 'P0002'; end if;
  other := case when x.user_a = uid then x.user_b else x.user_a end;
  if not coalesce(_on, false) then
    delete from public.matrimony_ancestor_consents where introduction_id = _intro and user_id = uid;
    return;
  end if;
  if not coalesce((select allow_ancestor_check from public.matrimony_profiles where user_id = uid), false) then
    raise exception 'Turn on the shared ancestor check in your Kita Matrimony settings first' using errcode = '55000';
  end if;
  if not public.matrimony_can_message(uid) or not public.matrimony_can_message(other) or public.matrimony_blocked(uid, other) then
    raise exception 'This check is unavailable for this introduction' using errcode = '55000';
  end if;
  insert into public.matrimony_ancestor_consents (introduction_id, user_id) values (_intro, uid) on conflict do nothing;
  if found and not exists (select 1 from public.matrimony_ancestor_consents where introduction_id = _intro and user_id = other) then
    perform public.notify_user(other, 'matrimony_ancestor', 'Shared ancestor check', 'Your introduction asked to run a shared ancestor check.', '/matches?tab=introductions', null);
  end if;
end $$;

/**
 * Shared-ancestor check for an active, mutually accepted introduction. Uses the same engine as Kita
 * Roots, biological ancestry only (adoptive, marital and step relationships are never treated as
 * shared ancestry), over the two members' own trees plus network-participating trees reachable
 * through confirmed, comparison-authorised connections. Returns a category and generation distance
 * only — no names, dates, records or paths. Never affects compatibility or matching.
 */
create or replace function public.matrimony_ancestor_check(_intro uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); x public.matrimony_introductions; other uuid; me_ok boolean; they_ok boolean; base jsonb; trees uuid[];
  sa uuid[]; sb uuid[]; raw jsonb; rel jsonb; lbl jsonb; outcome text;
  disclaimer text := 'Genealogy records can be incomplete or inaccurate. This is not genetic testing, medical advice or a marriage-eligibility certificate, and it never guarantees that two people are unrelated.';
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into x from public.matrimony_introductions where id = _intro and uid in (user_a, user_b);
  if not found then raise exception 'Introduction not found' using errcode = 'P0002'; end if;
  other := case when x.user_a = uid then x.user_b else x.user_a end;
  me_ok := coalesce((select allow_ancestor_check from public.matrimony_profiles where user_id = uid), false)
    and exists (select 1 from public.matrimony_ancestor_consents where introduction_id = _intro and user_id = uid);
  they_ok := coalesce((select allow_ancestor_check from public.matrimony_profiles where user_id = other), false)
    and exists (select 1 from public.matrimony_ancestor_consents where introduction_id = _intro and user_id = other);
  base := jsonb_build_object('available', true, 'i_allow', coalesce((select allow_ancestor_check from public.matrimony_profiles where user_id = uid), false),
    'i_consented', me_ok, 'they_consented', they_ok, 'disclaimer', disclaimer,
    -- Phase 4 response key kept for compatibility.
    'both_consented', me_ok and they_ok);
  if x.status <> 'active' or not public.matrimony_can_message(uid) or not public.matrimony_can_message(other) or public.matrimony_blocked(uid, other) then
    return base || jsonb_build_object('available', false, 'outcome', 'unavailable',
      'explanation', 'The check is unavailable because the introduction or either member’s eligibility has changed.');
  end if;
  if not (me_ok and they_ok) then
    return base || jsonb_build_object('outcome', 'consent_required',
      'explanation', case when not me_ok then 'Both of you must consent to this specific check.' else 'Waiting for the other member to consent.' end);
  end if;
  trees := public.genealogy_owned_trees(uid) || public.genealogy_owned_trees(other);
  sa := public.genealogy_member_start(uid, trees); sb := public.genealogy_member_start(other, trees);
  if cardinality(sa) = 0 or cardinality(sb) = 0 then
    return base || jsonb_build_object('outcome', 'insufficient', 'reason', 'link_required', 'you_linked', cardinality(sa) > 0, 'they_linked', cardinality(sb) > 0,
      'explanation', 'Both of you need a confirmed link between your account and your own record in Kita Roots.');
  end if;
  perform public.genealogy_throttle('matrimony_ancestor', 30, interval '1 hour');
  raw := public.genealogy_engine(sa, sb, trees, false, 10);
  if raw->>'status' in ('related', 'potential') then
    select e into rel from jsonb_array_elements(raw->'relationships') e where raw->>'status' = 'potential' or (e->>'confirmed')::boolean limit 1;
    lbl := public.genealogy_label((rel->>'ga')::int, (rel->>'gb')::int, rel->>'half', null);
    outcome := case when raw->>'status' = 'related' then 'shared_ancestor' else 'potential' end;
    return base || jsonb_build_object('outcome', outcome, 'category', lbl->>'pair', 'code', lbl->>'code',
      'generations', jsonb_build_object('you', (rel->>'ga')::int, 'them', (rel->>'gb')::int),
      'explanation', case when outcome = 'shared_ancestor'
        then 'A shared biological ancestor is recorded ' || (rel->>'ga') || ' generation' || case when (rel->>'ga')::int = 1 then '' else 's' end
          || ' above you and ' || (rel->>'gb') || ' above them. The recorded relationship is: ' || (lbl->>'pair') || '.'
        else 'Unconfirmed family records suggest a possible shared ancestor. It needs confirmation by the families involved before it can be relied on.' end,
      'conflicting', raw->'conflicting');
  end if;
  return base || jsonb_build_object('outcome', case when raw->>'status' = 'not_found' then 'none_found' else 'insufficient' end, 'conflicting', raw->'conflicting',
    'explanation', case when raw->>'status' = 'not_found'
      then 'No shared ancestor was found within the confirmed records available. This does not mean you are unrelated.'
      else 'There is not enough confirmed (or undisputed) genealogy information to reach a conclusion.' end);
end $$;

-- ================================================================ 18. dashboard
create or replace function public.genealogy_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); mine uuid[] := public.genealogy_my_trees(uid); owned uuid[] := public.genealogy_owned_trees(uid); vis uuid[];
begin
  select coalesce(array_agg(p.id), '{}') into vis from public.persons p where p.tree_id = any(mine) and public.genealogy_visible(p, public.genealogy_role(p.tree_id, uid), uid);
  return jsonb_build_object(
    'stats', jsonb_build_object(
      'members', cardinality(vis),
      'generations', coalesce((with recursive d(node, depth) as (
          select p.id, 1 from public.persons p where p.id = any(vis)
            and not exists (select 1 from public.relationships r where r.kind = 'parent_of' and r.person_b = p.id and r.person_a = any(vis))
          union
          select r.person_b, d.depth + 1 from d join public.relationships r on r.kind = 'parent_of' and r.person_a = d.node
          where r.person_b = any(vis) and d.depth < 40)
        select max(depth) from d), 0),
      'confirmed_relationships', (select count(*) from public.relationships r where r.person_a = any(vis) and r.person_b = any(vis)
        and r.status in ('family_confirmed', 'document_supported')),
      'connected_trees', (select count(distinct case when a.tree_id = any(mine) then b.tree_id else a.tree_id end) from public.genealogy_person_links l
        join public.persons a on a.id = l.person_a join public.persons b on b.id = l.person_b
        where l.status = 'confirmed' and (a.tree_id = any(mine) or b.tree_id = any(mine)) and not (a.tree_id = any(mine) and b.tree_id = any(mine))),
      'historical_records', (select count(*) from public.genealogy_archive_items i where i.tree_id = any(mine) and public.genealogy_item_visible(i, public.genealogy_role(i.tree_id, uid), uid))
        + (select count(*) from public.genealogy_sources s where s.tree_id = any(mine))
        + (select count(*) from public.genealogy_events e where e.tree_id = any(mine) and public.genealogy_event_visible(e, public.genealogy_role(e.tree_id, uid), uid)),
      'collaborators', (select count(distinct c.user_id) from public.tree_collaborators c where c.tree_id = any(owned))),
    'trees', (select coalesce(jsonb_agg(x), '[]') from public.genealogy_trees() x),
    'recent', (select coalesce(jsonb_agg(q.j), '[]') from (select public.genealogy_person_json(p, public.genealogy_role(p.tree_id, uid), uid)
        || jsonb_build_object('tree_name', (select name from public.family_trees where id = p.tree_id)) j
      from public.persons p where p.id = any(vis) order by p.created_at desc limit 6) q),
    'pending', jsonb_build_object(
      'invitations', (select count(*) from public.tree_invitations i where i.status = 'pending' and (i.invitee_id = uid or (i.invitee_id is null and lower(i.email) = public.genealogy_my_email())))
        + (select count(*) from public.tree_ownership_transfers where status = 'pending' and to_user = uid)
        + (select count(*) from public.genealogy_claims c where c.status = 'pending_member' and c.user_id = uid)
        + (select count(*) from public.genealogy_claims c join public.family_trees t on t.id = c.tree_id where c.status = 'pending_owner' and t.owner_id = uid),
      'connection_requests', (select count(*) from public.tree_link_requests l join public.family_trees st on st.id = l.source_tree join public.family_trees tt on tt.id = l.target_tree
        where l.status in ('pending', 'info_requested') and uid in (st.owner_id, tt.owner_id)),
      'suggestions', (select count(*) from public.genealogy_suggestions s join public.persons p on p.id = s.person_id join public.family_trees t on t.id = p.tree_id
        join public.persons q on q.id = s.candidate_id where t.owner_id = uid and s.status = 'new' and public.genealogy_discoverable(q)),
      'comparisons', (select count(*) from public.genealogy_comparisons where recipient_id = uid and status = 'pending')),
    'confirmed_connections', (select count(*) from public.genealogy_person_links l join public.persons a on a.id = l.person_a join public.persons b on b.id = l.person_b
      where l.status = 'confirmed' and (a.tree_id = any(mine) or b.tree_id = any(mine))),
    'linked_records', (select count(*) from public.persons where linked_user_id = uid),
    'discovery_on', coalesce((select tree_searchable from public.user_settings where user_id = uid), false));
end $$;

/** Count of trees the member owns or collaborates on (Profile statistics). */
create or replace function public.genealogy_tree_count()
returns int language sql stable security definer set search_path = public as $$
  select cardinality(public.genealogy_my_trees(auth.uid()))
$$;

-- ================================================================ 19. heritage archive & storage
/** Viewers see an item only if it is shared with all collaborators and depicts no hidden person. */
create or replace function public.genealogy_item_visible(i public.genealogy_archive_items, _role text, _uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(_role is not null and (_role in ('owner', 'editor') or i.contributed_by = _uid or (i.visibility = 'collaborators'
    and not exists (select 1 from public.genealogy_archive_links l join public.persons p on p.id = l.target_id
      where l.item_id = i.id and l.target_type = 'person' and (not public.genealogy_visible(p, _role, _uid)
        or (p.living_status <> 'deceased' and p.living_consent = 'basic_only' and p.linked_user_id is distinct from _uid))))), false)
$$;

create or replace function public.genealogy_item_json(i public.genealogy_archive_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'tree_id', i.tree_id, 'kind', i.kind, 'album', i.album, 'title', i.title, 'description', i.description, 'body', i.body,
    'file_path', i.file_path, 'mime', i.mime, 'size_bytes', i.size_bytes, 'year', i.year, 'year_to', i.year_to, 'qual', i.qual, 'place', i.place,
    'visibility', i.visibility, 'depicts_living', i.depicts_living, 'consent_basis', i.consent_basis, 'created_at', i.created_at,
    'contributor', case when i.contributed_by is null then 'Former member' else public.genealogy_display_name(i.contributed_by) end,
    'mine', i.contributed_by = auth.uid(),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('type', l.target_type, 'id', l.target_id)), '[]') from public.genealogy_archive_links l where l.item_id = i.id))
$$;

create or replace function public.genealogy_archive(_tree uuid)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_require(_tree, 'viewer');
begin
  return query select public.genealogy_item_json(i) from public.genealogy_archive_items i
  where i.tree_id = _tree and public.genealogy_item_visible(i, r, uid) order by i.year nulls last, i.created_at desc;
end $$;

create or replace function public.genealogy_archive_mime(_path text)
returns text language sql immutable as $$
  select case substring(_path from '\.([a-z0-9]+)$') when 'jpg' then 'image/jpeg' when 'png' then 'image/png' when 'webp' then 'image/webp'
    when 'pdf' then 'application/pdf' when 'mp3' then 'audio/mpeg' when 'm4a' then 'audio/mp4' when 'webm' then 'audio/webm' when 'ogg' then 'audio/ogg' end
$$;

create or replace function public.genealogy_set_archive_links(_item uuid, _tree uuid, _links jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  delete from public.genealogy_archive_links where item_id = _item;
  for e in select * from jsonb_array_elements(coalesce(_links, '[]')) limit 50 loop
    if public.genealogy_target_tree(e->>'type', (e->>'id')::uuid) is distinct from _tree then
      raise exception 'Archive items can only be linked to people, events and places in the same tree' using errcode = '23514';
    end if;
    insert into public.genealogy_archive_links (item_id, target_type, target_id) values (_item, e->>'type', (e->>'id')::uuid) on conflict do nothing;
  end loop;
end $$;

/**
 * Registers an uploaded file (or a written memory) in the archive. The file must already be in the
 * private genealogy-archive bucket under <tree-id>/<uuid>.<ext>; the type is checked against an
 * allow-list (images, PDF, audio). Items depicting living people need a recorded consent basis.
 */
create or replace function public.genealogy_add_archive_item(_tree uuid, _d jsonb, _links jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); fpath text := nullif(_d->>'file_path', ''); mime text; iid uuid; k text := coalesce(nullif(_d->>'kind', ''), 'photo');
begin
  perform public.genealogy_require(_tree, 'editor');
  perform public.genealogy_throttle('archive_add', 200, interval '1 day');
  if fpath is not null then
    if fpath !~ ('^' || _tree::text || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp3|m4a|webm|ogg)$') then
      raise exception 'Unsupported file. Upload a JPEG, PNG, WebP, PDF or audio recording (MP3, M4A, WebM, Ogg).' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'genealogy-archive' and o.name = fpath) then
      raise exception 'The file upload was not found. Please try again.' using errcode = 'P0002';
    end if;
    if exists (select 1 from public.genealogy_archive_items where file_path = fpath) or exists (select 1 from public.genealogy_file_cleanup where path = fpath) then
      raise exception 'This file is already in the archive' using errcode = '23505';
    end if;
    mime := public.genealogy_archive_mime(fpath);
    if k = 'photo' and mime not like 'image/%' then raise exception 'Photographs must be JPEG, PNG or WebP images' using errcode = '22023'; end if;
    if k = 'oral_history' and mime not like 'audio/%' then raise exception 'Oral history recordings must be audio files' using errcode = '22023'; end if;
  elsif k in ('photo', 'oral_history') then
    raise exception 'Please choose a file to upload' using errcode = '23502';
  elsif public.genealogy_text(_d->>'body', 20000, 'Text') is null and public.genealogy_text(_d->>'description', 4000, 'Description') is null then
    raise exception 'Write the memory or biography text' using errcode = '23502';
  end if;
  if coalesce((_d->>'depicts_living')::boolean, false) and coalesce(_d->>'consent_basis', '') not in ('consented', 'self', 'guardian') then
    raise exception 'Confirm that the living people shown have agreed (or a guardian has, for children) before adding this item' using errcode = '23514';
  end if;
  insert into public.genealogy_archive_items (tree_id, kind, album, title, description, body, file_path, mime, size_bytes, year, year_to, qual, place,
    visibility, depicts_living, consent_basis, contributed_by)
  values (_tree, k, public.genealogy_text(_d->>'album', 80, 'Album'), coalesce(public.genealogy_text(_d->>'title', 160, 'Title'), 'Untitled'),
    public.genealogy_text(_d->>'description', 4000, 'Description'), public.genealogy_text(_d->>'body', 20000, 'Text'), fpath, mime,
    case when fpath is not null then public.genealogy_int(_d->'size_bytes', 1, 15728640, 'File size') end,
    public.genealogy_int(_d->'year', 1000, 2200, 'Year'), public.genealogy_int(_d->'year_to', 1000, 2200, 'Year range'), nullif(_d->>'qual', ''),
    public.genealogy_text(_d->>'place', 160, 'Place'), coalesce(nullif(_d->>'visibility', ''), 'collaborators'),
    coalesce((_d->>'depicts_living')::boolean, false), nullif(_d->>'consent_basis', ''), uid)
  returning id into iid;
  perform public.genealogy_set_archive_links(iid, _tree, _links);
  return public.genealogy_item_json((select i from public.genealogy_archive_items i where i.id = iid));
end $$;

create or replace function public.genealogy_update_archive_item(_id uuid, _d jsonb, _links jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.genealogy_archive_items;
begin
  select * into i from public.genealogy_archive_items where id = _id;
  if not found then raise exception 'Archive item not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(i.tree_id, 'editor');
  if coalesce((_d->>'depicts_living')::boolean, i.depicts_living) and coalesce(nullif(_d->>'consent_basis', ''), i.consent_basis, '') not in ('consented', 'self', 'guardian') then
    raise exception 'Confirm that the living people shown have agreed before sharing this item' using errcode = '23514';
  end if;
  update public.genealogy_archive_items set title = coalesce(public.genealogy_text(_d->>'title', 160, 'Title'), title),
    album = case when _d ? 'album' then public.genealogy_text(_d->>'album', 80, 'Album') else album end,
    description = case when _d ? 'description' then public.genealogy_text(_d->>'description', 4000, 'Description') else description end,
    body = case when _d ? 'body' then public.genealogy_text(_d->>'body', 20000, 'Text') else body end,
    year = case when _d ? 'year' then public.genealogy_int(_d->'year', 1000, 2200, 'Year') else year end,
    qual = case when _d ? 'qual' then nullif(_d->>'qual', '') else qual end,
    place = case when _d ? 'place' then public.genealogy_text(_d->>'place', 160, 'Place') else place end,
    visibility = coalesce(nullif(_d->>'visibility', ''), visibility),
    depicts_living = coalesce((_d->>'depicts_living')::boolean, depicts_living), consent_basis = coalesce(nullif(_d->>'consent_basis', ''), consent_basis),
    updated_at = now()
  where id = _id;
  if _links is not null then perform public.genealogy_set_archive_links(_id, i.tree_id, _links); end if;
  return public.genealogy_item_json((select x from public.genealogy_archive_items x where x.id = _id));
end $$;

/** Removes an item; its file is queued and the path returned so the app can delete it and confirm. */
create or replace function public.genealogy_remove_archive_item(_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); i public.genealogy_archive_items;
begin
  select * into i from public.genealogy_archive_items where id = _id;
  if not found then raise exception 'Archive item not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(i.tree_id, 'editor');
  if i.file_path is not null then
    insert into public.genealogy_file_cleanup (path, tree_id, queued_by) values (i.file_path, i.tree_id, uid) on conflict (path) do nothing;
  end if;
  delete from public.genealogy_archive_items where id = _id;
  perform public.audit('genealogy.archive_removed', _id::text, null);
  return i.file_path;
end $$;

/** Marks a queued file deleted only once the storage object is really gone; otherwise counts the attempt. */
create or replace function public.genealogy_file_cleanup_confirm(_path text)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.genealogy_file_cleanup;
begin
  select * into c from public.genealogy_file_cleanup where path = _path;
  if not found then return not exists (select 1 from storage.objects where bucket_id = 'genealogy-archive' and name = _path); end if;
  if not (c.queued_by = auth.uid() or public.genealogy_role(c.tree_id) in ('owner', 'editor') or public.is_staff()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'genealogy-archive' and name = _path) then
    update public.genealogy_file_cleanup set attempts = attempts + 1, last_attempt_at = now() where path = _path;
    return false;
  end if;
  update public.genealogy_file_cleanup set confirmed_at = coalesce(confirmed_at, now()), last_attempt_at = now() where path = _path;
  return true;
end $$;

create or replace function public.genealogy_cleanup_pending()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('path', c.path, 'queued_at', c.queued_at, 'attempts', c.attempts)
  from public.genealogy_file_cleanup c
  where c.confirmed_at is null and (c.queued_by = auth.uid() or public.genealogy_role(c.tree_id) in ('owner', 'editor'))
  order by c.queued_at limit 200
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('genealogy-archive', 'genealogy-archive', false, 15728640,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.genealogy_can_upload(_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select _name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp3|m4a|webm|ogg)$' and exists (
    select 1 from public.family_trees t where t.id::text = split_part(_name, '/', 1) and t.status = 'active'
      and public.genealogy_role(t.id) in ('owner', 'editor'))
$$;

/** Unregistered upload (e.g. registration failed): only the tree's owner/editors may see or remove it. */
create or replace function public.genealogy_file_orphan(_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.genealogy_archive_items where file_path = _name)
    and not exists (select 1 from public.family_trees where cover_path = _name)
    and not exists (select 1 from public.genealogy_file_cleanup where path = _name)
    and exists (select 1 from public.family_trees t where t.id::text = split_part(_name, '/', 1) and public.genealogy_role(t.id) in ('owner', 'editor'))
$$;

create or replace function public.genealogy_file_readable(_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.genealogy_archive_items i where i.file_path = _name and public.genealogy_item_visible(i, public.genealogy_role(i.tree_id), auth.uid()))
    or exists (select 1 from public.family_trees t where t.cover_path = _name and public.genealogy_role(t.id) is not null)
    or exists (select 1 from public.persons p join public.genealogy_archive_items i on i.id = p.photo_item
      where i.file_path = _name and public.genealogy_visible(p, public.genealogy_role(p.tree_id), auth.uid())
        and coalesce((public.genealogy_person_json(p, public.genealogy_role(p.tree_id), auth.uid())->>'photo_item'), '') <> '')
    or exists (select 1 from public.genealogy_file_cleanup c where c.path = _name and c.confirmed_at is null
      and (c.queued_by = auth.uid() or public.genealogy_role(c.tree_id) in ('owner', 'editor') or public.is_staff()))
    or (public.is_staff() and exists (select 1 from public.genealogy_reports r join public.genealogy_archive_items i on i.id = r.target_id
      where r.target_type = 'archive' and r.status = 'open' and i.file_path = _name and r.reporter_id is distinct from auth.uid()))
    or public.genealogy_file_orphan(_name)
$$;

create or replace function public.genealogy_file_deletable(_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.genealogy_file_cleanup c where c.path = _name and c.confirmed_at is null
      and (c.queued_by = auth.uid() or public.genealogy_role(c.tree_id) in ('owner', 'editor') or public.is_staff()))
    or public.genealogy_file_orphan(_name)
$$;

create policy "genealogy archive insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'genealogy-archive' and public.genealogy_can_upload(name));
create policy "genealogy archive read" on storage.objects for select to authenticated
  using (bucket_id = 'genealogy-archive' and public.genealogy_file_readable(name));
create policy "genealogy archive delete" on storage.objects for delete to authenticated
  using (bucket_id = 'genealogy-archive' and public.genealogy_file_deletable(name));

-- ================================================================ 20. GEDCOM import & export
/**
 * Imports a GEDCOM file parsed in the browser (untrusted data: every field is re-validated here).
 * Runs as one transaction: any malformed reference, duplicate relationship conflict or ancestry
 * cycle aborts the whole import. Duplicates are never merged silently — the member explicitly maps
 * an imported individual to an existing record ("existing") or imports it as a new record.
 * Imported people are private, "unknown" living status unless a death is recorded, basic details only,
 * and never discoverable. Account claims, consent and verification are never imported.
 */
create or replace function public.genealogy_import(_tree uuid, _name text, _payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); t uuid := _tree; r text; e jsonb; map jsonb := '{}'; smap jsonb := '{}'; pid uuid; a uuid; b uuid; d jsonb; ref text;
  np int := 0; reused int := 0; nr int := 0; skipped int := 0; ns int := 0; nc int := 0; sid uuid;
begin
  perform public.genealogy_throttle('import', 10, interval '1 day');
  if jsonb_typeof(_payload->'persons') is distinct from 'array' or jsonb_array_length(_payload->'persons') = 0 then
    raise exception 'The file contains no individuals' using errcode = '22023';
  end if;
  if jsonb_array_length(_payload->'persons') > 3000 then raise exception 'Imports are limited to 3,000 individuals per file' using errcode = '54000'; end if;
  if jsonb_array_length(coalesce(_payload->'relationships', '[]')) > 8000 then raise exception 'Imports are limited to 8,000 relationships per file' using errcode = '54000'; end if;
  if jsonb_array_length(coalesce(_payload->'sources', '[]')) > 2000 then raise exception 'Imports are limited to 2,000 sources per file' using errcode = '54000'; end if;
  begin
    if t is null then
      insert into public.family_trees (owner_id, name, description, is_private)
      values (uid, coalesce(public.genealogy_text(_name, 120, 'Tree name'), 'Imported family tree'), 'Imported from a GEDCOM file', true) returning id into t;
      r := 'owner';
    else
      r := public.genealogy_require(t, 'editor');
    end if;
    perform set_config('genealogy.bulk', 'on', true);
    for e in select * from jsonb_array_elements(_payload->'persons') loop
      ref := e->>'ref';
      if ref is null or ref !~ '^[A-Za-z0-9_@:.-]{1,40}$' or map ? ref then
        raise exception 'invalid or duplicate individual reference "%"', coalesce(left(ref, 40), '(missing)');
      end if;
      if nullif(e->>'existing', '') is not null then
        pid := (e->>'existing')::uuid;
        if not exists (select 1 from public.persons where id = pid and tree_id = t) then raise exception 'a duplicate was matched to a person outside this tree'; end if;
        reused := reused + 1;
      else
        d := jsonb_build_object('living_status', case when coalesce((e->>'deceased')::boolean, false) then 'deceased' else 'unknown' end, 'living_consent', 'basic_only');
        d := d || (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(e) x(k, v) where k in ('given_name', 'middle_names', 'surname', 'birth_surname',
          'alt_names', 'gender', 'birth_year', 'birth_month', 'birth_day', 'birth_qual', 'birth_year_to', 'birth_place', 'death_year', 'death_month', 'death_day',
          'death_qual', 'death_year_to', 'death_place', 'burial_place', 'occupation', 'education', 'notes'));
        if coalesce(btrim(d->>'given_name'), '') = '' then d := d || '{"given_name": "Unknown"}'; end if;
        pid := public.genealogy_new_person(t, d, r, uid);
        np := np + 1;
      end if;
      map := map || jsonb_build_object(ref, pid);
    end loop;
    for e in select * from jsonb_array_elements(coalesce(_payload->'relationships', '[]')) loop
      a := (map->>(e->>'a'))::uuid; b := (map->>(e->>'b'))::uuid;
      if a is null or b is null then raise exception 'a family refers to an individual that is not in the file (%)', coalesce(e->>'a', e->>'b'); end if;
      if e->>'kind' not in ('parent_of', 'spouse_of') then raise exception 'unsupported relationship type'; end if;
      if (e->>'kind' = 'parent_of' and exists (select 1 from public.relationships where kind = 'parent_of' and person_a = a and person_b = b))
         or (e->>'kind' = 'spouse_of' and exists (select 1 from public.relationships where kind = 'spouse_of' and least(person_a, person_b) = least(a, b) and greatest(person_a, person_b) = greatest(a, b))) then
        skipped := skipped + 1;
        continue;
      end if;
      perform public.genealogy_insert_relationship(t, a, b, e->>'kind', case when e->>'kind' = 'parent_of' then coalesce(nullif(e->>'subtype', ''), 'biological')
        else coalesce(nullif(e->>'subtype', ''), 'spouse') end, 'unconfirmed', '{}', uid);
      nr := nr + 1;
    end loop;
    for e in select * from jsonb_array_elements(coalesce(_payload->'sources', '[]')) loop
      insert into public.genealogy_sources (tree_id, kind, title, citation, created_by)
      values (t, case when e->>'kind' in ('family_record', 'photograph', 'birth_record', 'marriage_record', 'death_record', 'letter', 'cemetery_record',
        'oral_history', 'community_archive') then e->>'kind' else 'other' end,
        coalesce(left(public.genealogy_text(e->>'title', 400, 'Source title'), 200), 'Imported source'), left(public.genealogy_text(e->>'citation', 4000, 'Citation'), 2000), uid)
      returning id into sid;
      smap := smap || jsonb_build_object(e->>'ref', sid);
      ns := ns + 1;
    end loop;
    for e in select * from jsonb_array_elements(coalesce(_payload->'citations', '[]')) loop
      if smap ? (e->>'source') and map ? (e->>'person') then
        insert into public.genealogy_citations (source_id, target_type, target_id, note, created_by)
        values ((smap->>(e->>'source'))::uuid, 'person', (map->>(e->>'person'))::uuid, left(public.genealogy_text(e->>'note', 2000, 'Note'), 1000), uid)
        on conflict do nothing;
        nc := nc + 1;
      end if;
    end loop;
    perform set_config('genealogy.bulk', 'off', true);
  exception when others then
    raise exception 'Import stopped: %. Nothing was imported.', sqlerrm using errcode = '22023';
  end;
  for pid in select (value)::uuid from jsonb_each_text(map) limit 500 loop
    perform public.genealogy_suggest_for(pid);
  end loop;
  update public.family_trees set updated_at = now() where id = t;
  perform public.audit('genealogy.imported', t::text, jsonb_build_object('persons', np, 'relationships', nr, 'sources', ns));
  return jsonb_build_object('tree_id', t, 'persons', np, 'reused', reused, 'relationships', nr, 'skipped', skipped, 'sources', ns, 'citations', nc);
end $$;

/**
 * Export of one tree for the owner or a collaborator the owner authorised. Connected trees are never
 * included. Living people are exported with names only (children as "Private"); _deceased_only omits
 * them and every relationship that touches them.
 */
create or replace function public.genealogy_export(_tree uuid, _deceased_only boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_require(_tree, 'viewer'); ids uuid[]; t public.family_trees;
begin
  if r <> 'owner' and not exists (select 1 from public.tree_collaborators where tree_id = _tree and user_id = uid and can_export) then
    raise exception 'Exporting this tree needs the owner’s permission' using errcode = '42501';
  end if;
  perform public.genealogy_throttle('export', 10, interval '1 hour');
  select * into t from public.family_trees where id = _tree;
  select coalesce(array_agg(p.id), '{}') into ids from public.persons p
  where p.tree_id = _tree and public.genealogy_visible(p, r, uid) and (not coalesce(_deceased_only, false) or p.living_status = 'deceased');
  perform public.audit('genealogy.exported', _tree::text, jsonb_build_object('deceased_only', coalesce(_deceased_only, false), 'people', cardinality(ids)));
  return jsonb_build_object('tree', jsonb_build_object('name', t.name, 'description', t.description), 'exported_at', now(), 'deceased_only', coalesce(_deceased_only, false),
    'persons', (select coalesce(jsonb_agg(case
        when p.living_status = 'deceased' and (not p.restricted or r = 'owner') then
          (public.genealogy_person_json(p, r, uid) - 'biography' - 'photo_item' - 'living_consent' - 'restricted_by' - 'is_minor' - 'claimed' - 'is_me' - 'full')
        when public.genealogy_minor(p) or p.restricted then jsonb_build_object('id', p.id, 'given_name', 'Private', 'living_status', 'living', 'private', true)
        else jsonb_build_object('id', p.id, 'given_name', p.given_name, 'surname', p.surname, 'gender', p.gender, 'living_status', 'living', 'private', true) end), '[]')
      from public.persons p where p.id = any(ids)),
    'relationships', (select coalesce(jsonb_agg(jsonb_build_object('a', x.person_a, 'b', x.person_b, 'kind', x.kind, 'subtype', x.subtype, 'status', x.status,
        'start_year', x.start_year, 'end_year', x.end_year)), '[]')
      from public.relationships x where x.tree_id = _tree and x.person_a = any(ids) and x.person_b = any(ids) and x.kind in ('parent_of', 'spouse_of')),
    'unsupported', jsonb_build_object('sibling_or_other', (select count(*) from public.relationships x where x.tree_id = _tree and x.person_a = any(ids)
      and x.person_b = any(ids) and x.kind in ('sibling_of', 'other'))),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'citation', s.citation, 'kind', s.kind)), '[]')
      from public.genealogy_sources s where s.tree_id = _tree),
    'citations', (select coalesce(jsonb_agg(jsonb_build_object('source', c.source_id, 'person', c.target_id, 'note', c.note)), '[]')
      from public.genealogy_citations c join public.genealogy_sources s on s.id = c.source_id
      where s.tree_id = _tree and c.target_type = 'person' and c.target_id = any(ids)
        and exists (select 1 from public.persons p where p.id = c.target_id and p.living_status = 'deceased')));
end $$;

-- ================================================================ 21. reports & moderation
create or replace function public.genealogy_report(_type text, _target uuid, _kind text, _details text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); snap jsonb; t uuid; r text; p public.persons; x public.relationships; i public.genealogy_archive_items; rid uuid; ok boolean := false;
begin
  perform public.genealogy_throttle('report', 10, interval '1 day');
  if _type = 'person' then
    select * into p from public.persons where id = _target; t := p.tree_id; r := public.genealogy_role(t, uid);
    if p.id is not null and public.genealogy_visible(p, r, uid) then ok := true; snap := public.genealogy_person_json(p, r, uid) - 'biography' - 'notes';
    elsif p.id is not null and (public.genealogy_discoverable(p) or p.linked_user_id = uid) then ok := true; snap := public.genealogy_public_json(p); end if;
  elsif _type = 'relationship' then
    select * into x from public.relationships where id = _target; t := x.tree_id; r := public.genealogy_role(t, uid);
    if x.id is not null and r is not null then ok := true; snap := public.genealogy_relationship_json(x) || jsonb_build_object(
      'a_name', (select public.genealogy_person_json(q, r, uid)->>'given_name' from public.persons q where q.id = x.person_a),
      'b_name', (select public.genealogy_person_json(q, r, uid)->>'given_name' from public.persons q where q.id = x.person_b)); end if;
  elsif _type = 'link' then
    select pa.tree_id into t from public.genealogy_person_links l join public.persons pa on pa.id = l.person_a where l.id = _target;
    if public.genealogy_my_link_side(_target, uid) is not null or exists (select 1 from public.genealogy_person_links l join public.persons a on a.id in (l.person_a, l.person_b)
       where l.id = _target and public.genealogy_role(a.tree_id, uid) is not null) then
      ok := true;
      select jsonb_build_object('status', l.status, 'a', public.genealogy_public_json(a), 'b', public.genealogy_public_json(b)) into snap
      from public.genealogy_person_links l join public.persons a on a.id = l.person_a join public.persons b on b.id = l.person_b where l.id = _target;
    end if;
  elsif _type = 'claim' then
    select c.tree_id into t from public.genealogy_claims c where c.id = _target;
    if exists (select 1 from public.genealogy_claims c where c.id = _target and (c.user_id = uid or public.genealogy_role(c.tree_id, uid) is not null)) then
      ok := true;
      select jsonb_build_object('status', c.status, 'person', concat_ws(' ', p2.given_name, p2.surname), 'member', public.genealogy_display_name(c.user_id)) into snap
      from public.genealogy_claims c join public.persons p2 on p2.id = c.person_id where c.id = _target;
    end if;
  elsif _type = 'archive' then
    select * into i from public.genealogy_archive_items where id = _target; t := i.tree_id;
    if i.id is not null and public.genealogy_item_visible(i, public.genealogy_role(t, uid), uid) then
      ok := true; snap := jsonb_build_object('kind', i.kind, 'title', i.title, 'description', i.description, 'file_path', i.file_path, 'mime', i.mime);
    end if;
  elsif _type = 'tree' then
    t := _target;
    if public.genealogy_role(t, uid) is not null then ok := true; snap := (select jsonb_build_object('name', name, 'description', description) from public.family_trees where id = t); end if;
  end if;
  if not ok then raise exception 'Item not found' using errcode = 'P0002'; end if;
  insert into public.genealogy_reports (reporter_id, kind, target_type, target_id, tree_id, details, snapshot)
  values (uid, _kind, _type, _target, t, public.genealogy_text(_details, 2000, 'Details'), snap) returning id into rid;
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct ur.user_id, 'genealogy_moderation', 'Kita Roots report', 'A Kita Roots report needs review.', '/roots/moderation'
  from public.user_roles ur where ur.role in ('moderator', 'admin') and ur.user_id <> uid;
  return rid;
end $$;

create or replace function public.genealogy_require_moderator()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only platform moderators can review Kita Roots reports' using errcode = '42501'; end if;
end $$;

/** Retention: report snapshots and details are erased 180 days after a report is closed. */
create or replace function public.genealogy_retention_sweep()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.genealogy_reports set snapshot = null, details = null where status <> 'open' and resolved_at < now() - interval '180 days' and (snapshot is not null or details is not null);
  get diagnostics n = row_count;
  delete from public.genealogy_file_cleanup where confirmed_at < now() - interval '90 days';
  return n;
end $$;

/** Moderators see only the report snapshot and the minimal live state needed to act — never the tree. */
create or replace function public.genealogy_mod_reports(_status text default 'open')
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.genealogy_require_moderator();
  perform public.genealogy_retention_sweep();
  return query select jsonb_build_object('id', r.id, 'kind', r.kind, 'target_type', r.target_type, 'target_id', r.target_id, 'details', r.details,
    'snapshot', r.snapshot, 'status', r.status, 'action', r.action, 'resolution', r.resolution, 'created_at', r.created_at, 'resolved_at', r.resolved_at,
    'own_report', r.reporter_id = auth.uid(),
    'state', case r.target_type
      when 'person' then (select jsonb_build_object('exists', true, 'restricted', p.restricted, 'restricted_by', p.restricted_by, 'discoverable', p.discoverable)
        from public.persons p where p.id = r.target_id)
      when 'link' then (select jsonb_build_object('exists', true, 'status', l.status) from public.genealogy_person_links l where l.id = r.target_id)
      when 'relationship' then (select jsonb_build_object('exists', true, 'status', x.status) from public.relationships x where x.id = r.target_id)
      when 'claim' then (select jsonb_build_object('exists', true, 'status', c.status) from public.genealogy_claims c where c.id = r.target_id)
      when 'archive' then (select jsonb_build_object('exists', true) from public.genealogy_archive_items i where i.id = r.target_id)
      else '{}'::jsonb end)
  from public.genealogy_reports r where (_status = 'all' or r.status = _status or (_status = 'closed' and r.status <> 'open'))
  order by r.created_at desc limit 200;
end $$;

/** Actions: dismiss | restrict_record | unrestrict_record | hide_from_discovery | dispute_relationship | dispute_link | revoke_claim | remove_archive_item. */
create or replace function public.genealogy_mod_resolve(_id uuid, _action text, _note text)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r public.genealogy_reports; owner_ uuid; path text;
begin
  perform public.genealogy_require_moderator();
  select * into r from public.genealogy_reports where id = _id and status = 'open' for update;
  if not found then raise exception 'Report not found' using errcode = 'P0002'; end if;
  if r.reporter_id = uid then raise exception 'Another moderator must review a report you filed' using errcode = '42501'; end if;
  if char_length(coalesce(btrim(_note), '')) < 5 then raise exception 'Please record a short reason' using errcode = '22023'; end if;
  if _action = 'restrict_record' and r.target_type = 'person' then
    update public.persons set restricted = true, restricted_by = 'moderator', discoverable = false where id = r.target_id;
  elsif _action = 'unrestrict_record' and r.target_type = 'person' then
    update public.persons set restricted = false, restricted_by = null where id = r.target_id and restricted_by = 'moderator';
  elsif _action = 'hide_from_discovery' and r.target_type = 'person' then
    update public.persons set discoverable = false where id = r.target_id;
  elsif _action = 'dispute_relationship' and r.target_type = 'relationship' then
    perform set_config('genealogy.note', 'Moderator: ' || _note, true);
    update public.relationships set status = 'disputed', dispute_note = 'Disputed by a moderator: ' || public.genealogy_text(_note, 1500, 'Note') where id = r.target_id;
  elsif _action = 'dispute_link' and r.target_type = 'link' then
    update public.genealogy_person_links set status = 'disputed', disputed_by = 'moderator', disputed_by_user = uid,
      dispute_note = 'Disputed by a moderator: ' || public.genealogy_text(_note, 1500, 'Note') where id = r.target_id and status <> 'revoked';
  elsif _action = 'revoke_claim' and r.target_type = 'claim' then
    update public.persons p set linked_user_id = null from public.genealogy_claims c where c.id = r.target_id and p.id = c.person_id and p.linked_user_id = c.user_id;
    update public.genealogy_claims set status = 'revoked', decided_by = uid, decided_at = now() where id = r.target_id and status in ('pending_owner', 'pending_member', 'confirmed');
  elsif _action = 'remove_archive_item' and r.target_type = 'archive' then
    select file_path into path from public.genealogy_archive_items where id = r.target_id;
    if path is not null then insert into public.genealogy_file_cleanup (path, tree_id, queued_by) values (path, r.tree_id, uid) on conflict (path) do nothing; end if;
    delete from public.genealogy_archive_items where id = r.target_id;
  elsif _action <> 'dismiss' then
    raise exception 'That action does not apply to this report' using errcode = '22023';
  end if;
  update public.genealogy_reports set status = case when _action = 'dismiss' then 'dismissed' else 'resolved' end, action = _action,
    resolution = public.genealogy_text(_note, 2000, 'Reason'), resolved_by = uid, resolved_at = now() where id = _id;
  if _action <> 'dismiss' and r.tree_id is not null then
    select owner_id into owner_ from public.family_trees where id = r.tree_id;
    perform public.genealogy_notify(owner_, 'genealogy_moderation', 'A moderator reviewed your family tree', 'A Kita Roots moderator acted on a report about your family tree.', '/roots');
  end if;
  perform public.audit('genealogy.mod_' || _action, r.target_id::text, jsonb_build_object('report', _id, 'note', _note));
  return path;
end $$;

create or replace function public.genealogy_mod_audit(_limit int default 100)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.genealogy_require_moderator();
  return query select jsonb_build_object('id', a.id, 'action', a.action, 'target', a.target, 'meta', a.meta - 'reason', 'created_at', a.created_at,
    'actor', case when a.actor_id is null then 'System' else public.genealogy_display_name(a.actor_id) end)
  from public.audit_logs a where a.action like 'genealogy.%' order by a.created_at desc limit least(coalesce(_limit, 100), 500);
end $$;

create or replace function public.genealogy_mod_cleanup()
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.genealogy_require_moderator();
  return query select jsonb_build_object('path', c.path, 'queued_at', c.queued_at, 'attempts', c.attempts, 'last_attempt_at', c.last_attempt_at)
  from public.genealogy_file_cleanup c where c.confirmed_at is null order by c.queued_at limit 200;
end $$;

create or replace function public.genealogy_mod_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.genealogy_require_moderator();
  return jsonb_build_object('open', (select count(*) from public.genealogy_reports where status = 'open'),
    'closed', (select count(*) from public.genealogy_reports where status <> 'open'),
    'cleanup', (select count(*) from public.genealogy_file_cleanup where confirmed_at is null));
end $$;

-- ================================================================ 22. account lifecycle
/** Why the account cannot be deleted yet, or null. Keeps the Phase 3.2 organisation safeguard. */
create or replace function public.account_deletion_check()
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (
      select 1 from public.associations a where a.owner_id = auth.uid() and (
        exists (select 1 from public.association_members m where m.association_id = a.id and m.user_id <> auth.uid() and m.status = 'active')
        or exists (select 1 from public.events e where e.association_id = a.id and e.status in ('pending', 'approved'))))
    then 'You own an organisation with members or active events. Transfer ownership before deleting your account.'
    when exists (select 1 from public.family_trees t where t.owner_id = auth.uid() and exists (select 1 from public.tree_collaborators c where c.tree_id = t.id))
    then 'You own a family tree shared with collaborators. Transfer its ownership or delete that tree in Kita Roots before deleting your account.'
  end
$$;

/** Before account deletion: queue every file of the member's own trees; returns the paths for the app to delete. */
create or replace function public.genealogy_prepare_account_deletion()
returns text[] language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); t uuid; paths text[] := '{}';
begin
  for t in select id from public.family_trees where owner_id = uid loop
    paths := paths || public.genealogy_queue_tree_files(t, uid);
  end loop;
  return paths;
end $$;

/**
 * Removes the departing member's genealogy footprint: their own (unshared) trees, account links,
 * comparison consents and invitations. Records they contributed to other members' trees stay with
 * those trees (shared family history) with the contributor reference anonymised.
 */
create or replace function public.genealogy_purge_account(_uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid; x record;
begin
  for t in select id from public.family_trees where owner_id = _uid loop
    perform public.genealogy_remove_tree(t, _uid, 'account_deleted');
  end loop;
  for x in select distinct ft.owner_id from public.genealogy_claims c join public.family_trees ft on ft.id = c.tree_id
    where c.user_id = _uid and c.status = 'confirmed' and ft.owner_id <> _uid loop
    perform public.notify_user(x.owner_id, 'genealogy_claim', 'Account link removed', 'A member linked to a record in your family tree deleted their account.', '/roots', null);
  end loop;
  update public.persons set linked_user_id = null, living_consent = case when living_consent = 'self' then 'basic_only' else living_consent end where linked_user_id = _uid;
  delete from public.genealogy_claims where user_id = _uid;
  for x in select case when requester_id = _uid then recipient_id else requester_id end other from public.genealogy_comparisons
    where _uid in (requester_id, recipient_id) and status = 'accepted' loop
    perform public.notify_user(x.other, 'genealogy_comparison', 'Comparison no longer available', 'A relationship comparison ended because the other member left Kita Melayu.', '/roots/related', null);
  end loop;
  delete from public.genealogy_comparisons where _uid in (requester_id, recipient_id);
  delete from public.tree_invitations where invitee_id = _uid or invited_by = _uid;
  update public.genealogy_file_cleanup set queued_by = null where queued_by = _uid;
end $$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid(); blocker text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  blocker := public.account_deletion_check();
  if blocker is not null then raise exception '%', blocker using errcode = '55000'; end if;
  insert into public.audit_logs (actor_id, action, target) values (null, 'account.deleted', uid::text);
  perform public.matrimony_purge(uid, true);
  perform public.genealogy_purge_account(uid);
  -- Organisations with no other members and no active events are removed with their owner.
  delete from public.associations where owner_id = uid;
  delete from auth.users where id = uid;
end $$;

-- ================================================================ 23. RLS & privileges
-- Phase 1 policies exposed every non-private tree (and its relationships) to everyone, and let owners
-- set linked_user_id without the account holder's consent. They are replaced by function-only access.
drop policy if exists "trees view" on public.family_trees;
drop policy if exists "trees owner" on public.family_trees;
drop policy if exists "collab owner manage" on public.tree_collaborators;
drop policy if exists "persons view" on public.persons;
drop policy if exists "persons edit" on public.persons;
drop policy if exists "relationships view" on public.relationships;
drop policy if exists "relationships edit" on public.relationships;
drop policy if exists "link requests parties" on public.tree_link_requests;
drop policy if exists "link requests create" on public.tree_link_requests;

alter table public.genealogy_state enable row level security;
alter table public.genealogy_rate_events enable row level security;
alter table public.genealogy_person_links enable row level security;
alter table public.genealogy_claims enable row level security;
alter table public.tree_invitations enable row level security;
alter table public.tree_ownership_transfers enable row level security;
alter table public.genealogy_sources enable row level security;
alter table public.genealogy_citations enable row level security;
alter table public.genealogy_revisions enable row level security;
alter table public.genealogy_places enable row level security;
alter table public.genealogy_events enable row level security;
alter table public.genealogy_event_people enable row level security;
alter table public.genealogy_archive_items enable row level security;
alter table public.genealogy_archive_links enable row level security;
alter table public.genealogy_file_cleanup enable row level security;
alter table public.genealogy_suggestions enable row level security;
alter table public.genealogy_comparisons enable row level security;
alter table public.matrimony_ancestor_consents enable row level security;
alter table public.genealogy_reports enable row level security;
alter table public.genealogy_subject_requests enable row level security;
alter table public.genealogy_layout_prefs enable row level security;

revoke all on public.family_trees, public.tree_collaborators, public.persons, public.relationships, public.tree_link_requests,
  public.genealogy_state, public.genealogy_rate_events, public.genealogy_person_links, public.genealogy_claims, public.tree_invitations,
  public.tree_ownership_transfers, public.genealogy_sources, public.genealogy_citations, public.genealogy_revisions, public.genealogy_places,
  public.genealogy_events, public.genealogy_event_people, public.genealogy_archive_items, public.genealogy_archive_links, public.genealogy_file_cleanup,
  public.genealogy_suggestions, public.genealogy_comparisons, public.matrimony_ancestor_consents, public.genealogy_reports,
  public.genealogy_subject_requests, public.genealogy_layout_prefs
from anon, authenticated;

do $$
declare f text;
begin
  -- Internal: the engine, helpers and triggers are callable only from other trusted functions.
  foreach f in array array[
    'genealogy_bump()', 'genealogy_version()', 'genealogy_throttle(text, integer, interval)', 'genealogy_lock()',
    'genealogy_text(text, integer, text)', 'genealogy_int(jsonb, integer, integer, text)', 'genealogy_norm(text)', 'genealogy_tokens(text)',
    'genealogy_person_prepare()', 'genealogy_is_ancestor(uuid, uuid)', 'genealogy_relationship_guard()', 'genealogy_link_guard()',
    'genealogy_collab_sync()', 'genealogy_revision_log()', 'genealogy_target_cleanup()', 'genealogy_role(uuid, uuid)', 'genealogy_require(uuid, text)',
    'can_view_tree(uuid)', 'genealogy_my_trees(uuid)', 'genealogy_owned_trees(uuid)', 'genealogy_minor(public.persons)',
    'genealogy_full_access(public.persons, text, uuid)', 'genealogy_visible(public.persons, text, uuid)', 'genealogy_person_json(public.persons, text, uuid)',
    'genealogy_discoverable(public.persons)', 'genealogy_public_json(public.persons)', 'genealogy_notify(uuid, text, text, text, text)',
    'genealogy_display_name(uuid)', 'genealogy_user_by_email(text)', 'genealogy_walk(uuid[], uuid[], boolean, integer)', 'genealogy_cluster(uuid, uuid[])', 'genealogy_cluster_members(uuid, uuid[])',
    'genealogy_other_parent(uuid, uuid, uuid[])', 'genealogy_path_at(jsonb, jsonb, integer)', 'genealogy_label(integer, integer, text, text)',
    'genealogy_engine(uuid[], uuid[], uuid[], boolean, integer)', 'genealogy_relate(uuid[], uuid[], uuid[], boolean)', 'genealogy_path_node(uuid, uuid[])',
    'genealogy_path_json(jsonb, uuid[])', 'genealogy_explain(jsonb, jsonb, boolean, text, text, text, text, text)',
    'genealogy_present(jsonb, uuid[], text, boolean, text[])', 'genealogy_tree_json(public.family_trees, text)', 'genealogy_visible_count(uuid, text, uuid)',
    'genealogy_queue_tree_files(uuid, uuid)', 'genealogy_remove_tree(uuid, uuid, text)', 'genealogy_relationship_json(public.relationships)',
    'genealogy_apply_person(public.persons, jsonb, text, uuid)', 'genealogy_write_person(public.persons)', 'genealogy_new_person(uuid, jsonb, text, uuid)',
    'genealogy_insert_relationship(uuid, uuid, uuid, text, text, text, jsonb, uuid)', 'genealogy_target_tree(text, uuid)',
    'genealogy_event_visible(public.genealogy_events, text, uuid)', 'genealogy_place_visible(public.genealogy_places, text, uuid)',
    'genealogy_my_email()', 'genealogy_check_claim(uuid, uuid)', 'genealogy_confirm_claim(uuid, uuid)', 'genealogy_owner_requests()',
    'genealogy_match(public.persons, public.persons, integer, integer)', 'genealogy_suggest_pair(uuid, uuid)', 'genealogy_suggest_for(uuid)',
    'genealogy_person_suggest()', 'genealogy_link_finalize(uuid)', 'genealogy_my_link_side(uuid, uuid)', 'genealogy_link_other_owner(uuid, text)',
    'genealogy_member_start(uuid, uuid[])', 'genealogy_member_gender(uuid)', 'genealogy_item_visible(public.genealogy_archive_items, text, uuid)',
    'genealogy_item_json(public.genealogy_archive_items)', 'genealogy_set_archive_links(uuid, uuid, jsonb)', 'genealogy_require_moderator()',
    'genealogy_purge_account(uuid)', 'genealogy_retention_sweep()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- Member-facing functions: signed-in members only; each checks authorisation itself.
  foreach f in array array[
    'genealogy_create_tree(jsonb)', 'genealogy_update_tree(uuid, jsonb)', 'genealogy_set_archived(uuid, boolean)', 'genealogy_delete_tree(uuid, text)',
    'genealogy_trees()', 'genealogy_tree(uuid)', 'genealogy_save_layout(uuid, jsonb)', 'genealogy_save_person(uuid, uuid, jsonb, integer)',
    'genealogy_delete_person(uuid, integer)', 'genealogy_person(uuid)',
    'genealogy_add_relative(uuid, text, jsonb, uuid, text, text, uuid, uuid[], jsonb)', 'genealogy_update_relationship(uuid, jsonb, integer)',
    'genealogy_delete_relationship(uuid, text)', 'genealogy_history(uuid)', 'genealogy_tree_history(uuid)',
    'genealogy_save_source(uuid, uuid, jsonb)', 'genealogy_cite(uuid, text, uuid, text)', 'genealogy_uncite(uuid)', 'genealogy_delete_source(uuid)',
    'genealogy_sources(uuid)', 'genealogy_save_event(uuid, uuid, jsonb, uuid[])', 'genealogy_delete_event(uuid)', 'genealogy_events(uuid)',
    'genealogy_save_place(uuid, uuid, jsonb)', 'genealogy_delete_place(uuid)', 'genealogy_places(uuid)',
    'genealogy_invite(uuid, text, text, boolean, text)', 'genealogy_cancel_invitation(uuid)', 'genealogy_respond_invitation(uuid, boolean)',
    'genealogy_collaborators(uuid)', 'genealogy_set_collaborator(uuid, uuid, text, boolean)', 'genealogy_remove_collaborator(uuid, uuid)',
    'genealogy_transfer_request(uuid, uuid, text)', 'genealogy_transfer_cancel(uuid)', 'genealogy_transfer_respond(uuid, boolean)',
    'genealogy_claim(uuid, text)', 'genealogy_invite_claim(uuid, text)', 'genealogy_claim_respond(uuid, boolean)', 'genealogy_claim_revoke(uuid)',
    'genealogy_my_claims()', 'genealogy_subject_request(uuid, text, text)', 'genealogy_subject_unrestrict(uuid)',
    'genealogy_resolve_subject_request(uuid, boolean, text)', 'genealogy_my_subject_requests()', 'genealogy_inbox()',
    'genealogy_refresh_suggestions(uuid)', 'genealogy_set_discovery(boolean)', 'genealogy_suggestions_list()', 'genealogy_dismiss_suggestion(uuid)',
    'genealogy_discover(jsonb)', 'genealogy_link_request(uuid, uuid, text, boolean)', 'genealogy_link_respond(uuid, text, text, boolean)',
    'genealogy_link_reply(uuid, text)', 'genealogy_link_cancel(uuid)', 'genealogy_link_requests()', 'genealogy_connections()',
    'genealogy_link_set_comparison(uuid, boolean)', 'genealogy_link_revoke(uuid, text)', 'genealogy_link_dispute(uuid, text)', 'genealogy_link_restore(uuid)',
    'genealogy_network()', 'genealogy_calculate(uuid, uuid)', 'genealogy_compare_request(text, boolean)', 'genealogy_compare_respond(uuid, boolean, boolean)',
    'genealogy_compare_set_share(uuid, boolean)', 'genealogy_compare_revoke(uuid)', 'genealogy_compare_result(uuid)', 'genealogy_comparisons_list()',
    'matrimony_set_ancestor_check(boolean)', 'matrimony_ancestor_consent(uuid, boolean)', 'matrimony_ancestor_check(uuid)',
    'genealogy_dashboard()', 'genealogy_tree_count()', 'genealogy_archive(uuid)', 'genealogy_add_archive_item(uuid, jsonb, jsonb)',
    'genealogy_update_archive_item(uuid, jsonb, jsonb)', 'genealogy_remove_archive_item(uuid)', 'genealogy_file_cleanup_confirm(text)',
    'genealogy_cleanup_pending()', 'genealogy_import(uuid, text, jsonb)', 'genealogy_export(uuid, boolean)',
    'genealogy_report(text, uuid, text, text)', 'genealogy_mod_reports(text)', 'genealogy_mod_resolve(uuid, text, text)', 'genealogy_mod_audit(integer)',
    'genealogy_mod_cleanup()', 'genealogy_mod_counts()', 'account_deletion_check()', 'genealogy_prepare_account_deletion()', 'delete_my_account()',
    -- Storage policy helpers (called by RLS as the signed-in member).
    'genealogy_can_upload(text)', 'genealogy_file_readable(text)', 'genealogy_file_deletable(text)', 'genealogy_file_orphan(text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.genealogy_uid() from public, anon;
grant execute on function public.genealogy_uid() to authenticated;
revoke all on function public.genealogy_archive_mime(text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['genealogy_nth(integer)', 'genealogy_ordinal(integer)', 'genealogy_removed(integer)', 'genealogy_greats(integer, text)',
    'genealogy_g(text, text, text, text)', 'genealogy_up(integer, text, boolean)', 'genealogy_down(integer, text)', 'genealogy_cap(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- ================================================================ 24. existing data
-- Account links created by the Phase 1 schema never had the account holder's consent. A self-link by
-- the tree owner is kept (they are both the owner and the account holder); any other link becomes a
-- pending request that the account holder must confirm.
select set_config('genealogy.bulk', 'on', true);
with ranked as (
  select p.id, p.tree_id, p.linked_user_id, t.owner_id, row_number() over (partition by p.tree_id, p.linked_user_id order by p.id) rn
  from public.persons p join public.family_trees t on t.id = p.tree_id where p.linked_user_id is not null
)
insert into public.genealogy_claims (person_id, tree_id, user_id, initiated_by, status, invited_by, decided_by, decided_at)
select id, tree_id, linked_user_id, case when linked_user_id = owner_id then 'member' else 'owner' end,
  case when linked_user_id = owner_id then 'confirmed' else 'pending_member' end, owner_id,
  case when linked_user_id = owner_id then owner_id end, case when linked_user_id = owner_id then now() end
from ranked where rn = 1;
update public.persons p set linked_user_id = null
where p.linked_user_id is not null and not exists (select 1 from public.genealogy_claims c where c.person_id = p.id and c.status = 'confirmed');
insert into public.notifications (user_id, kind, title, body, link)
select distinct user_id, 'genealogy_claim', 'Is this you?', 'A family tree owner asked you to confirm a record about yourself.', '/roots/invitations'
from public.genealogy_claims where status = 'pending_member';
insert into public.notifications (user_id, kind, title, body, link)
select distinct owner_id, 'genealogy_tree', 'Kita Roots is here', 'Your family trees are private. Review sharing, collaborators and records in Kita Roots.', '/roots'
from public.family_trees;
select set_config('genealogy.bulk', 'off', true);

notify pgrst, 'reload schema';
