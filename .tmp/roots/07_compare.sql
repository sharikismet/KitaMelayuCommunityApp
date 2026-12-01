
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
