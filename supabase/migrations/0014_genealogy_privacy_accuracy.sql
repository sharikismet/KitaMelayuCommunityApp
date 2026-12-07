-- Phase 9.1: conservative half-relationship classification and restricted-record traversal.

create or replace function public.genealogy_walk(_start uuid[], _trees uuid[], _adoptive boolean, _max_gen int)
returns table (node uuid, gen int, confirmed boolean, virtual boolean, path uuid[], gens int[], steps text[])
language sql stable security definer set search_path = public as $$
  with recursive allowed as (
    select t.id from public.family_trees t where t.id = any(_trees) or (t.network_participation and t.status = 'active')
  ),
  walk as (
    select p.id as node, 0 as gen, true as confirmed, false as virtual, array[p.id] as path, array[0] as gens, array[]::text[] as steps
    from public.persons p where p.id = any(_start) and not p.restricted and p.tree_id in (select id from allowed)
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
      where p1.id = w.node and not p2.restricted and p2.tree_id in (select id from allowed)
    ) s
    where not w.virtual and s.gen <= _max_gen and cardinality(w.path) < 48 and not (s.node = any(w.path))
  )
  select node, gen, confirmed, virtual, path, gens, steps from walk
$$;

create or replace function public.genealogy_cluster_members(_node uuid, _trees uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  with recursive allowed as (
    select t.id from public.family_trees t where t.id = any(_trees) or (t.network_participation and t.status = 'active')
  ),
  c(node) as (
    select p.id from public.persons p where p.id = _node and not p.restricted and p.tree_id in (select id from allowed)
    union
    select x.node from c cross join lateral (
      select case when l.person_a = c.node then l.person_b else l.person_a end as node from public.genealogy_person_links l
      where l.status = 'confirmed' and l.allow_comparison and c.node in (l.person_a, l.person_b)
      union all
      select p2.id from public.persons p1 join public.persons p2 on p2.linked_user_id = p1.linked_user_id and p2.id <> p1.id where p1.id = c.node
    ) x
    where exists (select 1 from public.persons p where p.id = x.node and not p.restricted and p.tree_id in (select id from allowed))
  )
  select array_agg(node) from c
$$;

create or replace function public.genealogy_member_start(_uid uuid, _trees uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}') from public.persons p join public.family_trees t on t.id = p.tree_id
  where p.linked_user_id = _uid and not p.restricted and (t.id = any(_trees) or (t.network_participation and t.status = 'active'))
$$;

-- Separate records in different trees do not establish distinct identities.
-- Infer half relationships only from confirmed distinct other parents within
-- a common authorised tree; explicit recorded half-sibling edges remain valid.
create or replace function public.genealogy_distinct_other_parents(_a uuid, _b uuid, _ca uuid, _trees uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.relationships a
    join public.relationships b on b.tree_id = a.tree_id
    join public.persons pa on pa.id = a.person_a
    join public.persons pb on pb.id = b.person_a
    join public.family_trees t on t.id = a.tree_id
    where a.kind = 'parent_of' and b.kind = 'parent_of'
      and a.subtype = 'biological' and b.subtype = 'biological'
      and a.status in ('family_confirmed','document_supported')
      and b.status in ('family_confirmed','document_supported')
      and a.person_b = any(public.genealogy_cluster_members(_a,_trees))
      and b.person_b = any(public.genealogy_cluster_members(_b,_trees))
      and not pa.restricted and not pb.restricted
      and (t.id = any(_trees) or (t.network_participation and t.status = 'active'))
      and public.genealogy_cluster(a.person_a,_trees) <> _ca
      and public.genealogy_cluster(b.person_a,_trees) <> _ca
      and public.genealogy_cluster(a.person_a,_trees) <> public.genealogy_cluster(b.person_a,_trees)
  )
$$;
revoke all on function public.genealogy_distinct_other_parents(uuid,uuid,uuid,uuid[]) from public,anon,authenticated;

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
    'blocked', exists (select 1 from public.persons p where p.id = any(_a || _b) and p.restricted)
      or exists (select 1 from walked w join public.relationships r on r.kind = 'parent_of' and r.person_b = w.node join public.persons p on p.id = r.person_a where p.restricted and r.status <> 'disputed' and (r.subtype = 'biological' or (_adoptive and r.subtype = 'adoptive')))
      or exists (select 1 from walked w join public.genealogy_person_links l on l.status = 'confirmed' and w.node in (l.person_a, l.person_b)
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
        and public.genealogy_distinct_other_parents(
          public.genealogy_path_at(g.rep->'pa', g.rep->'gsa', g.ga - 1),
          public.genealogy_path_at(g.rep->'pb', g.rep->'gsb', g.gb - 1),
          (g.rep->>'cl')::uuid, _trees) then 'half'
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

-- Invalidate cached comparisons created under the previous calculation rules.
update public.genealogy_state set version = version + 1 where id = 1;
