-- Staging safety lock: disable unsafe client paths until narrowly scoped APIs
-- and multi-user authorization tests exist. Do NOT treat this as final RLS.
begin;

-- Public profiles and family trees must not expose private rows by default.
alter table public.profiles alter column is_public set default false;
alter table public.profiles alter column show_district set default false;
drop policy "public profiles readable" on public.profiles;
create policy "profiles owner or staff read" on public.profiles for select
  using (id = auth.uid() or public.is_staff());

-- The old discovery policy recursively queried its own table and exposed DOB,
-- questionnaire answers and preferences. Replace with a safe projection later.
drop policy "matrimony discoverable" on public.matrimony_profiles;
drop policy "guardian view" on public.matrimony_profiles;
-- Disable all client matchmaking mutation and discovery until verified adult
-- onboarding and recipient-only acceptance are implemented.
revoke insert, update, delete on public.matrimony_profiles from anon, authenticated;
revoke insert, update, delete on public.match_interests from anon, authenticated;
drop policy "interests respond" on public.match_interests;
drop policy "interests send" on public.match_interests;

-- Prevent arbitrary match-state queries and untested chat creation/sending.
revoke execute on function public.is_mutual_match(uuid, uuid) from public, anon, authenticated;
revoke select, insert, update, delete on public.messages, public.conversations,
  public.conversation_members from anon, authenticated;

-- Public approved notices currently include private family contact details.
-- Expose a deliberately selected set of columns via a later reviewed API.
revoke select, insert, update, delete on public.janazah_announcements from anon, authenticated;

-- Association owners must not self-verify, and RSVP holders must not self check-in.
revoke insert, update, delete on public.associations, public.events,
  public.event_rsvps from anon, authenticated;

-- Only owners and invited collaborators can see trees. No surname search yet.
create or replace function public.can_view_tree(_tree uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.family_trees t where t.id = _tree and t.owner_id = auth.uid())
      or exists (select 1 from public.tree_collaborators c where c.tree_id = _tree and c.user_id = auth.uid())
$$;

-- Cross-tree consent and same-tree relationship integrity are not yet enforced.
revoke insert, update, delete on public.tree_link_requests, public.relationships,
  public.tree_collaborators from anon, authenticated;
-- Until consent/deletion workflows exist, don't accept living-relative records.
revoke insert, update, delete on public.persons from anon, authenticated;

commit;
