-- Kita Melayu — foundation schema
-- Private by default. Authorization is enforced here via Row Level Security,
-- never only in the client. Run with the Supabase CLI: `supabase db push`.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- roles
create type public.app_role as enum ('member', 'verified_rep', 'moderator', 'admin');
create type public.review_status as enum ('pending', 'approved', 'rejected', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  headline text,
  district text,
  bio text,
  avatar_path text,
  is_public boolean not null default true,
  show_district boolean not null default true,
  locale text not null default 'en' check (locale in ('en', 'slm', 'ms', 'si', 'ta')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references auth.users (id),
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- SECURITY DEFINER helper so policies can check roles without recursion.
create or replace function public.has_role(_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = _role)
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('moderator') or public.has_role('admin')
$$;

-- ------------------------------------------------------------ matrimony
-- Kept entirely separate from community profiles.
create table public.matrimony_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  date_of_birth date not null check (date_of_birth <= (current_date - interval '18 years')),
  first_name text not null,
  about text,
  is_visible boolean not null default false,
  hide_photos boolean not null default true,
  family_involvement boolean not null default false,
  guardian_user_id uuid references auth.users (id),
  allow_ancestor_check boolean not null default false,
  answers jsonb not null default '{}'::jsonb,
  preferences jsonb not null default '{}'::jsonb,
  deactivated_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.match_interests (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (from_user, to_user),
  check (from_user <> to_user)
);
create index on public.match_interests (to_user, status);

create table public.blocks (
  blocker uuid not null references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create or replace function public.is_mutual_match(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.match_interests
    where status = 'accepted'
      and ((from_user = a and to_user = b) or (from_user = b and to_user = a))
  ) and not exists (
    select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a)
  )
$$;

-- ------------------------------------------------------------- messaging
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('matrimony', 'community')),
  created_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (conversation_id, user_id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at desc);

-- --------------------------------------------------------------- janazah
create table public.janazah_announcements (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid not null references auth.users (id),
  deceased_name text not null,
  photo_path text,
  photo_approved boolean not null default false,
  date_of_death date not null,
  prayer_time timestamptz,
  mosque text,
  burial_time timestamptz,
  cemetery text,
  district text not null,
  family_contact text not null,
  status public.review_status not null default 'pending',
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.janazah_announcements (status, district, date_of_death desc);

-- ---------------------------------------------------------------- events
create table public.associations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  verified boolean not null default false,
  owner_id uuid not null references auth.users (id)
);
create table public.events (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations (id) on delete cascade,
  title text not null,
  category text not null,
  starts_at timestamptz not null,
  venue text,
  description text,
  status public.review_status not null default 'pending',
  created_at timestamptz not null default now()
);
create index on public.events (status, starts_at);
create table public.event_rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  ticket_code text not null default encode(gen_random_bytes(12), 'hex'),
  checked_in_at timestamptz,
  primary key (event_id, user_id)
);

-- ----------------------------------------------------------------- social
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  image_path text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.posts (created_at desc);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  target_type text not null,
  target_id uuid not null,
  reason text not null,
  status public.review_status not null default 'pending',
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------ genealogy
-- Relationships are explicit rows, never inferred from canvas positions.
create table public.family_trees (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  is_private boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.tree_collaborators (
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  can_edit boolean not null default false,
  primary key (tree_id, user_id)
);
create table public.persons (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  given_name text not null,
  surname text,
  birth_year int,
  death_year int,
  is_living boolean not null default true,
  ancestral_place text,
  linked_user_id uuid references auth.users (id)
);
create index on public.persons (tree_id);
create index on public.persons (lower(surname));
create table public.relationships (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.family_trees (id) on delete cascade,
  person_a uuid not null references public.persons (id) on delete cascade,
  person_b uuid not null references public.persons (id) on delete cascade,
  kind text not null check (kind in ('parent_of', 'spouse_of')),
  confirmed boolean not null default false,
  check (person_a <> person_b)
);
-- Cross-tree links require consent from both tree owners.
create table public.tree_link_requests (
  id uuid primary key default gen_random_uuid(),
  from_person uuid not null references public.persons (id) on delete cascade,
  to_person uuid not null references public.persons (id) on delete cascade,
  requested_by uuid not null references auth.users (id),
  approved_by_source boolean not null default false,
  approved_by_target boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.can_view_tree(_tree uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.family_trees t where t.id = _tree and (t.owner_id = auth.uid() or not t.is_private))
      or exists (select 1 from public.tree_collaborators c where c.tree_id = _tree and c.user_id = auth.uid())
$$;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id),
  action text not null,
  target text,
  meta jsonb,
  created_at timestamptz not null default now()
);

-- ===================================================================== RLS
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.matrimony_profiles enable row level security;
alter table public.match_interests enable row level security;
alter table public.blocks enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.janazah_announcements enable row level security;
alter table public.associations enable row level security;
alter table public.events enable row level security;
alter table public.event_rsvps enable row level security;
alter table public.posts enable row level security;
alter table public.reports enable row level security;
alter table public.family_trees enable row level security;
alter table public.tree_collaborators enable row level security;
alter table public.persons enable row level security;
alter table public.relationships enable row level security;
alter table public.tree_link_requests enable row level security;
alter table public.audit_logs enable row level security;

-- profiles
create policy "public profiles readable" on public.profiles for select using (is_public or id = auth.uid() or public.is_staff());
create policy "own profile insert" on public.profiles for insert with check (id = auth.uid());
create policy "own profile update" on public.profiles for update using (id = auth.uid());

-- roles: only admins manage; users may read their own
create policy "read own roles" on public.user_roles for select using (user_id = auth.uid() or public.has_role('admin'));
create policy "admins manage roles" on public.user_roles for all using (public.has_role('admin')) with check (public.has_role('admin'));

-- matrimony: owner, or other verified adults when visible and not blocked
create policy "matrimony owner" on public.matrimony_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "matrimony discoverable" on public.matrimony_profiles for select using (
  is_visible and deactivated_at is null
  and exists (select 1 from public.matrimony_profiles me where me.user_id = auth.uid() and me.deactivated_at is null)
  and not exists (select 1 from public.blocks b where (b.blocker = user_id and b.blocked = auth.uid()) or (b.blocker = auth.uid() and b.blocked = user_id))
);
create policy "guardian view" on public.matrimony_profiles for select using (family_involvement and guardian_user_id = auth.uid());

create policy "interests parties read" on public.match_interests for select using (auth.uid() in (from_user, to_user));
create policy "interests send" on public.match_interests for insert with check (from_user = auth.uid() and status = 'pending');
create policy "interests respond" on public.match_interests for update using (to_user = auth.uid() or from_user = auth.uid());

create policy "blocks own" on public.blocks for all using (blocker = auth.uid()) with check (blocker = auth.uid());

-- messaging: members only; matrimony threads require mutual acceptance
create policy "conversation members read" on public.conversations for select using (
  exists (select 1 from public.conversation_members m where m.conversation_id = id and m.user_id = auth.uid())
);
create policy "members read membership" on public.conversation_members for select using (user_id = auth.uid());
create policy "messages read" on public.messages for select using (
  exists (select 1 from public.conversation_members m where m.conversation_id = messages.conversation_id and m.user_id = auth.uid())
);
create policy "messages send" on public.messages for insert with check (
  sender_id = auth.uid()
  and exists (select 1 from public.conversation_members m where m.conversation_id = messages.conversation_id and m.user_id = auth.uid())
  and (
    (select kind from public.conversations c where c.id = messages.conversation_id) = 'community'
    or exists (
      select 1 from public.conversation_members o
      where o.conversation_id = messages.conversation_id and o.user_id <> auth.uid()
        and public.is_mutual_match(auth.uid(), o.user_id)
    )
  )
);

-- janazah: published notices public; submissions pending until staff approve
create policy "janazah published public" on public.janazah_announcements for select using (status = 'approved' or submitted_by = auth.uid() or public.is_staff());
create policy "janazah submit" on public.janazah_announcements for insert with check (submitted_by = auth.uid() and status = 'pending');
create policy "janazah staff review" on public.janazah_announcements for update using (public.is_staff() or public.has_role('verified_rep'));

-- events
create policy "associations public" on public.associations for select using (true);
create policy "associations owner" on public.associations for update using (owner_id = auth.uid() or public.is_staff());
create policy "events public" on public.events for select using (status = 'approved' or public.is_staff()
  or exists (select 1 from public.associations a where a.id = association_id and a.owner_id = auth.uid()));
create policy "events verified orgs create" on public.events for insert with check (
  exists (select 1 from public.associations a where a.id = association_id and a.owner_id = auth.uid() and a.verified)
);
create policy "rsvp own" on public.event_rsvps for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- social
create policy "posts readable" on public.posts for select using (not hidden or author_id = auth.uid() or public.is_staff());
create policy "posts create" on public.posts for insert with check (author_id = auth.uid());
create policy "posts own update" on public.posts for update using (author_id = auth.uid() or public.is_staff());
create policy "reports create" on public.reports for insert with check (reporter_id = auth.uid());
create policy "reports staff" on public.reports for select using (public.is_staff() or reporter_id = auth.uid());

-- genealogy: private by default; living people hidden from non-collaborators
create policy "trees view" on public.family_trees for select using (public.can_view_tree(id));
create policy "trees owner" on public.family_trees for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "collab owner manage" on public.tree_collaborators for all using (
  exists (select 1 from public.family_trees t where t.id = tree_id and t.owner_id = auth.uid())
);
create policy "persons view" on public.persons for select using (
  public.can_view_tree(tree_id)
  and (not is_living
    or exists (select 1 from public.family_trees t where t.id = tree_id and t.owner_id = auth.uid())
    or exists (select 1 from public.tree_collaborators c where c.tree_id = persons.tree_id and c.user_id = auth.uid()))
);
create policy "persons edit" on public.persons for all using (
  exists (select 1 from public.family_trees t where t.id = tree_id and t.owner_id = auth.uid())
  or exists (select 1 from public.tree_collaborators c where c.tree_id = persons.tree_id and c.user_id = auth.uid() and c.can_edit)
);
create policy "relationships view" on public.relationships for select using (public.can_view_tree(tree_id));
create policy "relationships edit" on public.relationships for all using (
  exists (select 1 from public.family_trees t where t.id = tree_id and t.owner_id = auth.uid())
  or exists (select 1 from public.tree_collaborators c where c.tree_id = relationships.tree_id and c.user_id = auth.uid() and c.can_edit)
);
create policy "link requests parties" on public.tree_link_requests for select using (requested_by = auth.uid() or public.is_staff());
create policy "link requests create" on public.tree_link_requests for insert with check (requested_by = auth.uid());

create policy "audit staff only" on public.audit_logs for select using (public.has_role('admin'));

-- Create a profile row for every new auth user.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', 'Member'));
  insert into public.user_roles (user_id, role) values (new.id, 'member');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
