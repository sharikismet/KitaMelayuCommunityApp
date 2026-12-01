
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
