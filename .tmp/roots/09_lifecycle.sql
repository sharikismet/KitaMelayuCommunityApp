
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
