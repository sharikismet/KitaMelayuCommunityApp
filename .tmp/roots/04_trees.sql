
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
