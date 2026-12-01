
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
