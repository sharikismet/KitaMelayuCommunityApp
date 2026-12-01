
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
