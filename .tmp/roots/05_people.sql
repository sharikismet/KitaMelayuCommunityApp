
-- ================================================================ 11. collaboration
/** Invites by email. The response never reveals whether the address belongs to a member. */
create or replace function public.genealogy_invite(_tree uuid, _email text, _role text, _can_export boolean default false, _message text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); invitee uuid; e text := lower(btrim(coalesce(_email, '')));
begin
  perform public.genealogy_require(_tree, 'owner');
  if _role not in ('editor', 'viewer') then raise exception 'Choose editor or viewer' using errcode = '22023'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  perform public.genealogy_throttle('invite', 30, interval '1 day');
  invitee := public.genealogy_user_by_email(e);
  if invitee = uid or exists (select 1 from public.tree_collaborators where tree_id = _tree and user_id = invitee) then return; end if;
  insert into public.tree_invitations (tree_id, email, invitee_id, role, can_export, message, invited_by)
  values (_tree, e, invitee, _role, coalesce(_can_export, false) and _role = 'editor', public.genealogy_text(_message, 500, 'Message'), uid)
  on conflict (tree_id, lower(email)) where status = 'pending' do update set role = excluded.role, can_export = excluded.can_export, message = excluded.message;
  if invitee is not null then
    perform public.genealogy_notify(invitee, 'genealogy_invitation', 'Family tree invitation', 'You have been invited to collaborate on a family tree.', '/roots/invitations');
  end if;
  perform public.audit('genealogy.collaborator_invited', _tree::text, jsonb_build_object('role', _role));
end $$;

create or replace function public.genealogy_cancel_invitation(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select tree_id into t from public.tree_invitations where id = _id and status = 'pending';
  if t is null then raise exception 'Invitation not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(t, 'owner');
  update public.tree_invitations set status = 'cancelled', responded_at = now() where id = _id;
end $$;

create or replace function public.genealogy_my_email()
returns text language sql stable security definer set search_path = public, auth as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;

create or replace function public.genealogy_respond_invitation(_id uuid, _accept boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); i public.tree_invitations;
begin
  select * into i from public.tree_invitations where id = _id and status = 'pending'
    and (invitee_id = uid or (invitee_id is null and lower(email) = public.genealogy_my_email())) for update;
  if not found then raise exception 'Invitation not found' using errcode = 'P0002'; end if;
  update public.tree_invitations set status = case when _accept then 'accepted' else 'declined' end, responded_at = now(), invitee_id = uid where id = _id;
  if _accept then
    insert into public.tree_collaborators (tree_id, user_id, role, can_export, added_by) values (i.tree_id, uid, i.role, i.can_export, i.invited_by)
    on conflict (tree_id, user_id) do update set role = excluded.role, can_export = excluded.can_export;
    perform public.audit('genealogy.collaborator_joined', i.tree_id::text, jsonb_build_object('role', i.role));
  end if;
  perform public.genealogy_notify(i.invited_by, 'genealogy_invitation', case when _accept then 'Invitation accepted' else 'Invitation declined' end,
    case when _accept then 'A member accepted your family tree invitation.' else 'A member declined your family tree invitation.' end, '/roots/trees/' || i.tree_id || '/settings');
  return i.tree_id;
end $$;

create or replace function public.genealogy_collaborators(_tree uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r text := public.genealogy_require(_tree, 'viewer');
begin
  return jsonb_build_object(
    'owner', (select jsonb_build_object('user_id', owner_id, 'name', public.genealogy_display_name(owner_id)) from public.family_trees where id = _tree),
    'collaborators', (select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', public.genealogy_display_name(c.user_id), 'role', c.role,
      'can_export', c.can_export, 'since', c.created_at) order by c.created_at), '[]') from public.tree_collaborators c where c.tree_id = _tree),
    'invitations', case when r = 'owner' then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'can_export', i.can_export,
      'created_at', i.created_at) order by i.created_at desc), '[]') from public.tree_invitations i where i.tree_id = _tree and i.status = 'pending') else '[]'::jsonb end,
    'transfer', (select jsonb_build_object('id', x.id, 'to_user', x.to_user, 'to_name', public.genealogy_display_name(x.to_user), 'created_at', x.created_at)
      from public.tree_ownership_transfers x where x.tree_id = _tree and x.status = 'pending'));
end $$;

/** Only the owner can change roles; editors and viewers can never grant themselves more access. */
create or replace function public.genealogy_set_collaborator(_tree uuid, _user uuid, _role text, _can_export boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.genealogy_require(_tree, 'owner');
  if _role not in ('editor', 'viewer') then raise exception 'Choose editor or viewer' using errcode = '22023'; end if;
  update public.tree_collaborators set role = _role, can_export = coalesce(_can_export, false) and _role = 'editor' where tree_id = _tree and user_id = _user;
  if not found then raise exception 'Collaborator not found' using errcode = 'P0002'; end if;
  perform public.genealogy_notify(_user, 'genealogy_permissions', 'Your family tree access changed', 'The owner changed your access to a family tree.', '/roots/trees/' || _tree);
  perform public.audit('genealogy.collaborator_role_changed', _tree::text, jsonb_build_object('user', _user, 'role', _role, 'can_export', _can_export));
end $$;

/** The owner removes a collaborator, or a collaborator leaves. */
create or replace function public.genealogy_remove_collaborator(_tree uuid, _user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); r text := public.genealogy_role(_tree, uid);
begin
  if r is null or (r <> 'owner' and _user <> uid) then raise exception 'Only the tree owner can remove collaborators' using errcode = '42501'; end if;
  delete from public.tree_collaborators where tree_id = _tree and user_id = _user;
  if not found then raise exception 'Collaborator not found' using errcode = 'P0002'; end if;
  update public.tree_ownership_transfers set status = 'cancelled', responded_at = now() where tree_id = _tree and to_user = _user and status = 'pending';
  delete from public.genealogy_layout_prefs where tree_id = _tree and user_id = _user;
  if _user <> uid then
    perform public.genealogy_notify(_user, 'genealogy_permissions', 'Family tree access removed', 'Your access to a family tree was removed by its owner.', '/roots');
  end if;
  perform public.audit(case when _user = uid then 'genealogy.collaborator_left' else 'genealogy.collaborator_removed' end, _tree::text, jsonb_build_object('user', _user));
end $$;

-- ---------------------------------------------------------------- ownership transfer
create or replace function public.genealogy_transfer_request(_tree uuid, _to uuid, _note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); xid uuid;
begin
  perform public.genealogy_require(_tree, 'owner');
  if not exists (select 1 from public.tree_collaborators where tree_id = _tree and user_id = _to) then
    raise exception 'Ownership can only be transferred to an existing collaborator' using errcode = '23514';
  end if;
  insert into public.tree_ownership_transfers (tree_id, from_user, to_user, note) values (_tree, uid, _to, public.genealogy_text(_note, 500, 'Note')) returning id into xid;
  perform public.genealogy_notify(_to, 'genealogy_transfer', 'Family tree ownership offered', 'You have been asked to become the owner of a family tree.', '/roots/invitations');
  perform public.audit('genealogy.ownership_transfer_requested', _tree::text, jsonb_build_object('to', _to));
  return xid;
exception when unique_violation then
  raise exception 'An ownership transfer is already pending for this tree' using errcode = '23505';
end $$;

create or replace function public.genealogy_transfer_cancel(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select tree_id into t from public.tree_ownership_transfers where id = _id and status = 'pending';
  if t is null then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(t, 'owner');
  update public.tree_ownership_transfers set status = 'cancelled', responded_at = now() where id = _id;
  perform public.audit('genealogy.ownership_transfer_cancelled', t::text, null);
end $$;

/** The recipient accepts; the previous owner stays on as an editor (they may leave afterwards). */
create or replace function public.genealogy_transfer_respond(_id uuid, _accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); x public.tree_ownership_transfers; cur uuid;
begin
  select * into x from public.tree_ownership_transfers where id = _id and status = 'pending' and to_user = uid for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  select owner_id into cur from public.family_trees where id = x.tree_id for update;
  if cur is distinct from x.from_user or not exists (select 1 from public.tree_collaborators where tree_id = x.tree_id and user_id = uid) then
    update public.tree_ownership_transfers set status = 'cancelled', responded_at = now() where id = _id;
    raise exception 'This transfer is no longer valid' using errcode = '55000';
  end if;
  update public.tree_ownership_transfers set status = case when _accept then 'accepted' else 'declined' end, responded_at = now() where id = _id;
  if _accept then
    delete from public.tree_collaborators where tree_id = x.tree_id and user_id = uid;
    update public.family_trees set owner_id = uid, updated_at = now() where id = x.tree_id;
    insert into public.tree_collaborators (tree_id, user_id, role, can_export, added_by) values (x.tree_id, x.from_user, 'editor', false, uid)
    on conflict (tree_id, user_id) do update set role = 'editor';
    -- Pending link approvals were given by the previous owner; they must be re-approved.
    update public.tree_link_requests set source_decided_by = null, source_decided_at = null where source_tree = x.tree_id and status in ('pending', 'info_requested');
    update public.tree_link_requests set target_decided_by = null, target_decided_at = null where target_tree = x.tree_id and status in ('pending', 'info_requested');
  end if;
  perform public.genealogy_notify(x.from_user, 'genealogy_transfer', case when _accept then 'Ownership transfer accepted' else 'Ownership transfer declined' end,
    case when _accept then 'The new owner accepted your family tree. You remain an editor.' else 'The member declined to take ownership of your family tree.' end, '/roots/trees/' || x.tree_id);
  perform public.audit(case when _accept then 'genealogy.ownership_transferred' else 'genealogy.ownership_transfer_declined' end, x.tree_id::text,
    jsonb_build_object('from', x.from_user, 'to', uid));
end $$;

-- ================================================================ 12. account-to-person links (claims)
/** Rejects a claim that would make one account two people in the same tree, or its own ancestor. */
create or replace function public.genealogy_check_claim(_uid uuid, _person uuid)
returns void language plpgsql security definer set search_path = public as $$
declare other uuid; t uuid;
begin
  perform public.genealogy_lock();
  select tree_id into t from public.persons where id = _person;
  if exists (select 1 from public.persons where tree_id = t and linked_user_id = _uid and id <> _person) then
    raise exception 'This account is already linked to another record in this tree' using errcode = '23505';
  end if;
  for other in select id from public.persons where linked_user_id = _uid and id <> _person loop
    if public.genealogy_is_ancestor(other, _person) or public.genealogy_is_ancestor(_person, other) then
      raise exception 'This record conflicts with another record already linked to this account (one would be the other’s ancestor)' using errcode = '23514';
    end if;
  end loop;
end $$;

create or replace function public.genealogy_confirm_claim(_claim uuid, _actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.genealogy_claims;
begin
  select * into c from public.genealogy_claims where id = _claim;
  perform public.genealogy_check_claim(c.user_id, c.person_id);
  if (select linked_user_id from public.persons where id = c.person_id) is not null then
    raise exception 'This record is already linked to an account' using errcode = '23505';
  end if;
  update public.genealogy_claims set status = 'confirmed', decided_by = _actor, decided_at = now() where id = _claim;
  update public.persons set linked_user_id = c.user_id where id = c.person_id;
  perform public.audit('genealogy.claim_confirmed', c.person_id::text, jsonb_build_object('claim', _claim));
end $$;

/** A member asks to be linked to a record they can see. Needs the tree owner's approval (automatic when they are the owner). */
create or replace function public.genealogy_claim(_person uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; r text; cid uuid; owner_ uuid;
begin
  select * into p from public.persons where id = _person;
  r := public.genealogy_role(p.tree_id, uid);
  if p.id is null or not public.genealogy_visible(p, r, uid) then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  perform public.genealogy_throttle('claim', 10, interval '1 day');
  if p.living_status = 'deceased' then raise exception 'A deceased person’s record cannot be linked to an account' using errcode = '23514'; end if;
  if exists (select 1 from public.genealogy_claims where person_id = _person and status in ('pending_owner', 'pending_member', 'confirmed')) then
    raise exception 'This record already has a linking request or is linked to an account. If you believe it is about you, report it so it can be resolved.' using errcode = '23505';
  end if;
  insert into public.genealogy_claims (person_id, tree_id, user_id, initiated_by, status, note)
  values (_person, p.tree_id, uid, 'member', 'pending_owner', public.genealogy_text(_note, 500, 'Note')) returning id into cid;
  if r = 'owner' then
    perform public.genealogy_confirm_claim(cid, uid);
  else
    select owner_id into owner_ from public.family_trees where id = p.tree_id;
    perform public.genealogy_notify(owner_, 'genealogy_claim', 'Account-linking request', 'A member asked to link their account to a record in your family tree.', '/roots/invitations');
  end if;
  return jsonb_build_object('id', cid, 'status', (select status from public.genealogy_claims where id = cid));
exception when unique_violation then
  raise exception 'This record or your account already has a linking request in this tree' using errcode = '23505';
end $$;

/** The owner invites a member (by email) to confirm that a record is them. Never reveals whether the address exists. */
create or replace function public.genealogy_invite_claim(_person uuid, _email text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; invitee uuid;
begin
  select * into p from public.persons where id = _person;
  if p.id is null then raise exception 'Family member not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(p.tree_id, 'owner');
  perform public.genealogy_throttle('claim_invite', 20, interval '1 day');
  if p.living_status = 'deceased' then raise exception 'A deceased person’s record cannot be linked to an account' using errcode = '23514'; end if;
  if public.genealogy_minor(p) then raise exception 'Records of children cannot be linked to an account' using errcode = '23514'; end if;
  invitee := public.genealogy_user_by_email(_email);
  if invitee is null or exists (select 1 from public.genealogy_claims where person_id = _person and status in ('pending_owner', 'pending_member', 'confirmed')) then return; end if;
  if invitee = uid then
    perform public.genealogy_claim(_person, null);
    return;
  end if;
  begin
    insert into public.genealogy_claims (person_id, tree_id, user_id, initiated_by, status, invited_by) values (_person, p.tree_id, invitee, 'owner', 'pending_member', uid);
  exception when unique_violation then return;
  end;
  perform public.genealogy_notify(invitee, 'genealogy_claim', 'Is this you?', 'A family tree owner asked you to confirm a record about yourself.', '/roots/invitations');
end $$;

create or replace function public.genealogy_claim_respond(_id uuid, _accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_claims; owner_ uuid;
begin
  select * into c from public.genealogy_claims where id = _id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  select owner_id into owner_ from public.family_trees where id = c.tree_id;
  if c.status = 'pending_owner' and owner_ = uid then
    if _accept then perform public.genealogy_confirm_claim(_id, uid);
    else update public.genealogy_claims set status = 'declined', decided_by = uid, decided_at = now() where id = _id; end if;
    perform public.genealogy_notify(c.user_id, 'genealogy_claim', case when _accept then 'Account link approved' else 'Account link declined' end,
      case when _accept then 'A tree owner approved your request to link your account to a family record.' else 'A tree owner declined your account-linking request.' end, '/roots/privacy');
  elsif c.status = 'pending_member' and c.user_id = uid then
    if _accept then perform public.genealogy_confirm_claim(_id, uid);
    else update public.genealogy_claims set status = 'declined', decided_by = uid, decided_at = now() where id = _id; end if;
    perform public.genealogy_notify(owner_, 'genealogy_claim', case when _accept then 'Record confirmed by the member' else 'Record link declined' end,
      case when _accept then 'A member confirmed that a record in your family tree is them.' else 'A member declined to link a record in your family tree.' end, '/roots/trees/' || c.tree_id);
  else
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
end $$;

/** The account holder or the tree owner removes a link (or cancels a pending request). */
create or replace function public.genealogy_claim_revoke(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); c public.genealogy_claims; owner_ uuid;
begin
  select * into c from public.genealogy_claims where id = _id and status in ('pending_owner', 'pending_member', 'confirmed') for update;
  if not found then raise exception 'Link not found' using errcode = 'P0002'; end if;
  select owner_id into owner_ from public.family_trees where id = c.tree_id;
  if uid not in (c.user_id, owner_) then raise exception 'Only the account holder or the tree owner can remove this link' using errcode = '42501'; end if;
  update public.genealogy_claims set status = case when c.status = 'confirmed' then 'revoked' else 'cancelled' end, decided_by = uid, decided_at = now() where id = _id;
  update public.persons set linked_user_id = null, living_consent = case when living_consent = 'self' then 'basic_only' else living_consent end
  where id = c.person_id and linked_user_id = c.user_id;
  perform public.genealogy_notify(case when uid = c.user_id then owner_ else c.user_id end, 'genealogy_claim', 'Account link removed',
    'An account link to a family record was removed.', '/roots');
  perform public.audit('genealogy.claim_revoked', c.person_id::text, jsonb_build_object('claim', _id));
end $$;

create or replace function public.genealogy_my_claims()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'status', c.status, 'initiated_by', c.initiated_by, 'created_at', c.created_at,
    'person', jsonb_build_object('id', p.id, 'given_name', p.given_name, 'surname', p.surname, 'birth_year', p.birth_year),
    'tree', jsonb_build_object('id', t.id, 'name', t.name, 'role', public.genealogy_role(t.id), 'owner_name', public.genealogy_display_name(t.owner_id)))
  from public.genealogy_claims c join public.persons p on p.id = c.person_id join public.family_trees t on t.id = c.tree_id
  where c.user_id = auth.uid() and c.status in ('pending_owner', 'pending_member', 'confirmed')
  order by c.created_at desc
$$;

-- ---------------------------------------------------------------- subject requests
/** A person linked to a record asks for correction, removal or restriction. Restriction applies immediately. */
create or replace function public.genealogy_subject_request(_person uuid, _kind text, _details text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); p public.persons; qid uuid; owner_ uuid;
begin
  select * into p from public.persons where id = _person and linked_user_id = uid;
  if not found then raise exception 'You can make this request only about a record linked to your own account. Otherwise, report the record.' using errcode = '42501'; end if;
  if _kind not in ('correction', 'removal', 'restriction') then raise exception 'Unknown request' using errcode = '22023'; end if;
  perform public.genealogy_throttle('subject_request', 10, interval '1 day');
  insert into public.genealogy_subject_requests (person_id, tree_id, requester_id, kind, details, status)
  values (_person, p.tree_id, uid, _kind, public.genealogy_text(_details, 2000, 'Details'), case when _kind = 'restriction' then 'accepted' else 'open' end) returning id into qid;
  if _kind = 'restriction' then
    update public.persons set restricted = true, restricted_by = 'subject', discoverable = false where id = _person;
    update public.genealogy_subject_requests set decided_at = now() where id = qid;
  end if;
  select owner_id into owner_ from public.family_trees where id = p.tree_id;
  perform public.genealogy_notify(owner_, 'genealogy_correction', 'Request about a family record',
    'A person recorded in your family tree made a request about their record.', '/roots/trees/' || p.tree_id || '/people/' || _person);
  perform public.audit('genealogy.subject_' || _kind, _person::text, null);
  return qid;
end $$;

create or replace function public.genealogy_subject_unrestrict(_person uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.persons set restricted = false, restricted_by = null where id = _person and linked_user_id = public.genealogy_uid() and restricted_by = 'subject';
  if not found then raise exception 'No restriction you requested was found on this record' using errcode = 'P0002'; end if;
  perform public.audit('genealogy.subject_unrestricted', _person::text, null);
end $$;

create or replace function public.genealogy_resolve_subject_request(_id uuid, _accept boolean, _response text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); q public.genealogy_subject_requests;
begin
  select * into q from public.genealogy_subject_requests where id = _id and status = 'open' for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  perform public.genealogy_require(q.tree_id, 'owner');
  update public.genealogy_subject_requests set status = case when _accept then 'accepted' else 'declined' end,
    response = public.genealogy_text(_response, 2000, 'Response'), decided_by = uid, decided_at = now() where id = _id;
  perform public.genealogy_notify(q.requester_id, 'genealogy_correction', 'Your request was answered', 'The tree owner responded to your request about your record.', '/roots/privacy');
  if _accept and q.kind = 'removal' then
    update public.genealogy_claims set status = 'revoked', decided_at = now(), decided_by = uid where person_id = q.person_id and status = 'confirmed';
    delete from public.persons where id = q.person_id;
  end if;
  perform public.audit('genealogy.subject_request_' || case when _accept then 'accepted' else 'declined' end, q.person_id::text, jsonb_build_object('kind', q.kind));
end $$;

create or replace function public.genealogy_my_subject_requests()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', q.id, 'kind', q.kind, 'status', q.status, 'details', q.details, 'response', q.response, 'created_at', q.created_at,
    'person_id', q.person_id, 'person_name', (select concat_ws(' ', given_name, surname) from public.persons where id = q.person_id))
  from public.genealogy_subject_requests q where q.requester_id = auth.uid() order by q.created_at desc
$$;

create or replace function public.genealogy_owner_requests()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', q.id, 'kind', q.kind, 'status', q.status, 'details', q.details, 'created_at', q.created_at, 'tree_id', q.tree_id,
    'person_id', q.person_id, 'person_name', (select concat_ws(' ', given_name, surname) from public.persons where id = q.person_id),
    'requester', public.genealogy_display_name(q.requester_id))
  from public.genealogy_subject_requests q join public.family_trees t on t.id = q.tree_id
  where t.owner_id = auth.uid() and q.status = 'open' order by q.created_at
$$;

/** Everything awaiting the member: invitations, transfers, account links, link requests, comparisons. */
create or replace function public.genealogy_inbox()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := public.genealogy_uid(); em text := public.genealogy_my_email();
begin
  return jsonb_build_object(
    'invitations', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'role', i.role, 'can_export', i.can_export, 'message', i.message,
      'created_at', i.created_at, 'tree_name', t.name, 'from', public.genealogy_display_name(i.invited_by))), '[]')
      from public.tree_invitations i join public.family_trees t on t.id = i.tree_id
      where i.status = 'pending' and (i.invitee_id = uid or (i.invitee_id is null and lower(i.email) = em))),
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tree_id', x.tree_id, 'tree_name', t.name, 'note', x.note,
      'from', public.genealogy_display_name(x.from_user), 'created_at', x.created_at)), '[]')
      from public.tree_ownership_transfers x join public.family_trees t on t.id = x.tree_id where x.status = 'pending' and x.to_user = uid),
    'claims_to_confirm', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'created_at', c.created_at, 'tree_name', t.name,
      'from', public.genealogy_display_name(c.invited_by),
      'person', jsonb_build_object('given_name', p.given_name, 'surname', p.surname, 'birth_year', p.birth_year))), '[]')
      from public.genealogy_claims c join public.persons p on p.id = c.person_id join public.family_trees t on t.id = c.tree_id
      where c.status = 'pending_member' and c.user_id = uid),
    'claims_to_approve', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'created_at', c.created_at, 'tree_id', t.id, 'tree_name', t.name, 'note', c.note,
      'member', public.genealogy_display_name(c.user_id),
      'person', jsonb_build_object('id', p.id, 'given_name', p.given_name, 'surname', p.surname, 'birth_year', p.birth_year))), '[]')
      from public.genealogy_claims c join public.persons p on p.id = c.person_id join public.family_trees t on t.id = c.tree_id
      where c.status = 'pending_owner' and t.owner_id = uid),
    'subject_requests', (select coalesce(jsonb_agg(x), '[]') from public.genealogy_owner_requests() x),
    'link_requests', (select count(*) from public.tree_link_requests l join public.family_trees t on t.id = l.target_tree
      where l.status = 'pending' and t.owner_id = uid),
    'comparisons', (select count(*) from public.genealogy_comparisons where recipient_id = uid and status = 'pending'));
end $$;
