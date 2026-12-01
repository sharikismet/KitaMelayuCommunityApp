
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
