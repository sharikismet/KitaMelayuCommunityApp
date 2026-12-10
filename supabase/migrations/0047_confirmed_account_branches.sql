-- Confirmed account identity is the cross-tree anchor. Do not copy another tree's
-- people, auto-merge on names, or grant access to any private genealogy table.
create table public.genealogy_account_branch_consent (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false
);
alter table public.genealogy_account_branch_consent enable row level security;
revoke all on public.genealogy_account_branch_consent from public,anon,authenticated;

create or replace function public.genealogy_branch_consent()
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce((select enabled from public.genealogy_account_branch_consent where user_id=public.genealogy_uid()),false)
$$;
create or replace function public.genealogy_set_branch_consent(_on boolean)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid();
begin
  if coalesce(_on,false) and public.platform_account_status(uid) is distinct from 'active' then
    raise exception 'Account not available' using errcode='42501';
  end if;
  insert into public.genealogy_account_branch_consent(user_id,enabled) values(uid,coalesce(_on,false))
  on conflict(user_id) do update set enabled=excluded.enabled;
end $$;

create or replace function public.genealogy_shared_branch(_tree uuid,_viewer uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(public.platform_account_status(_viewer)='active',false) and exists(select 1 from public.family_trees t join public.user_settings s on s.user_id=t.owner_id
    where t.id=_tree and t.status='active' and t.directory_visible and s.tree_searchable
      and public.platform_account_status(t.owner_id)='active' and not public.community_blocked(_viewer,t.owner_id))
$$;

create or replace function public.genealogy_shared_living(p public.persons,_viewer uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(p.living_status='living' and not p.restricted and not public.genealogy_minor(p)
    and not p.is_minor and p.linked_user_id is not null
    and public.genealogy_shared_branch(p.tree_id,_viewer)
    and not public.community_blocked(_viewer,p.linked_user_id)
    and exists(select 1 from public.genealogy_account_branch_consent c
      join public.profiles m on m.id=c.user_id join auth.users u on u.id=c.user_id
      where c.user_id=p.linked_user_id and c.enabled and m.is_public and m.connection_discoverable
      and u.email_confirmed_at is not null and public.platform_account_status(m.id)='active')
    and exists(select 1 from public.genealogy_claims c where c.person_id=p.id and c.tree_id=p.tree_id
      and c.user_id=p.linked_user_id and c.status='confirmed'),false)
$$;

create or replace function public.genealogy_shared_branch_person(p public.persons,_viewer uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public.genealogy_shared_branch(p.tree_id,_viewer)
    and (public.genealogy_directory_record(p) or public.genealogy_shared_living(p,_viewer))
$$;

create or replace function public.genealogy_shared_branch_summary(p public.persons)
returns jsonb language sql stable security definer set search_path=public as $$
  select case when p.living_status='deceased' then public.genealogy_directory_summary(p)
    else jsonb_build_object('id',p.id,'given_name',p.given_name,'middle_names',p.middle_names,
    'surname',p.surname,'birth_surname',p.birth_surname,'living_status','living') end
$$;

create or replace function public.genealogy_branch_directory_rows(_term text,_viewer uuid)
returns setof jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',t.id,'name',t.name,'contact_member_id',public.genealogy_branch_contact(t.owner_id,_viewer),
    'has_historical_records',exists(select 1 from public.persons p where p.tree_id=t.id and public.genealogy_directory_record(p)),
    'has_shared_people',exists(select 1 from public.persons p where p.tree_id=t.id and public.genealogy_shared_branch_person(p,_viewer)))
  from public.family_trees t
  where public.genealogy_shared_branch(t.id,_viewer)
    and (strpos(' '||public.genealogy_norm(t.name)||' ',' '||_term||' ')>0
      or exists(select 1 from public.persons p where p.tree_id=t.id and public.genealogy_shared_branch_person(p,_viewer)
        and (strpos(public.genealogy_norm(p.surname),_term)=1 or strpos(public.genealogy_norm(p.birth_surname),_term)=1)))
  order by t.name,t.id limit 40
$$;

create or replace function public.genealogy_directory_search(_surname text)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); term text:=public.genealogy_norm(left(btrim(coalesce(_surname,'')),80));
begin
  if term is null or char_length(term)<2 then raise exception 'Enter at least two surname letters' using errcode='22023'; end if;
  perform public.genealogy_throttle('directory_search',60,interval '1 hour');
  return query select public.genealogy_shared_branch_summary(p)||jsonb_build_object('directory_tree_id',t.id,'family',t.name)
    from public.persons p join public.family_trees t on t.id=p.tree_id
    where public.genealogy_shared_branch_person(p,uid)
      and (strpos(public.genealogy_norm(p.surname),term)=1 or strpos(public.genealogy_norm(p.birth_surname),term)=1
        or strpos(' '||public.genealogy_norm(t.name)||' ',' '||term||' ')>0)
    order by p.surname,p.given_name,p.id limit 40;
end $$;

create or replace function public.genealogy_directory_preview(_tree uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); t public.family_trees; people uuid[];
begin
  perform public.genealogy_throttle('directory_preview',60,interval '1 hour');
  if not public.genealogy_shared_branch(_tree,uid) then raise exception 'Shared family branch not found' using errcode='P0002'; end if;
  select * into t from public.family_trees where id=_tree;
  select coalesce(array_agg(x.id),'{}') into people from
    (select p.id from public.persons p where p.tree_id=_tree and public.genealogy_shared_branch_person(p,uid)
     order by p.birth_year nulls last,p.given_name,p.id limit 200) x;
  return jsonb_build_object('id',t.id,'name',t.name,'contact_member_id',public.genealogy_branch_contact(t.owner_id,uid),
    'persons',(select coalesce(jsonb_agg(public.genealogy_shared_branch_summary(p) order by p.birth_year nulls last,p.given_name,p.id),'[]') from public.persons p where p.id=any(people)),
    'relationships',(select coalesce(jsonb_agg(jsonb_build_object('a',r.person_a,'b',r.person_b,'kind',r.kind,'subtype',r.subtype,'status',r.status)),'[]') from public.relationships r
      where r.tree_id=_tree and r.person_a=any(people) and r.person_b=any(people) and r.status in ('family_confirmed','document_supported')));
end $$;

-- Direct branch references derived at read time from two confirmed account claims.
-- Both owners' directory choices and the subject's own sharing choice are required.
create or replace function public.genealogy_account_branches(_tree uuid)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); r text:=public.genealogy_require(_tree,'viewer');
begin
  if not public.genealogy_shared_branch(_tree,uid) then return; end if;
  return query
    select jsonb_build_object('person_id',a.id,'tree_id',t.id,'tree_name',t.name,'other_person_id',b.id,
      'can_open_full',public.genealogy_role(t.id,uid) is not null)
    from public.persons a join public.persons b on b.linked_user_id=a.linked_user_id and b.tree_id<>a.tree_id
    join public.family_trees t on t.id=b.tree_id
    where a.tree_id=_tree and public.genealogy_visible(a,r,uid)
      and public.genealogy_shared_living(a,uid) and public.genealogy_shared_living(b,uid)
    order by a.id,t.name,t.id limit 100;
end $$;

-- Select an actual discoverable account by ID, not by a spelling comparison.
-- Confirmation remains mandatory; no account ID is stored on the person until accepted.
create or replace function public.genealogy_selected_member_allowed(_member uuid,_caller uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(public.platform_account_status(_caller)='active',false) and exists(select 1 from public.profiles m join auth.users u on u.id=m.id
    where m.id=_member and m.id<>_caller and m.is_public and m.connection_discoverable
      and u.email_confirmed_at is not null and public.platform_account_status(m.id)='active'
      and not public.community_blocked(_caller,m.id))
$$;

create or replace function public.genealogy_invite_selected_member(_person uuid,_member uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); p public.persons;
begin
  perform public.genealogy_lock();
  select * into p from public.persons where id=_person for update;
  if not found then raise exception 'Family member not found' using errcode='P0002'; end if;
  perform public.genealogy_require(p.tree_id,'owner');
  perform public.genealogy_require(p.tree_id,'editor');
  if not public.genealogy_selected_member_allowed(_member,uid) or p.living_status='deceased'
    or public.genealogy_minor(p) or p.restricted then raise exception 'Account or family record not available' using errcode='42501'; end if;
  if exists(select 1 from public.genealogy_claims c where c.tree_id=p.tree_id and c.user_id=_member and c.person_id=_person
    and c.status in ('pending_owner','pending_member','confirmed')) then return; end if;
  if exists(select 1 from public.genealogy_claims c where c.tree_id=p.tree_id and c.user_id=_member
    and c.status in ('pending_owner','pending_member','confirmed')) then
    raise exception 'This account already has a record in this tree. Use Connect existing instead.' using errcode='23505';
  end if;
  if p.linked_user_id is not null or exists(select 1 from public.genealogy_claims c where c.person_id=_person
    and c.status in ('pending_owner','pending_member','confirmed')) then
    raise exception 'This record already has an account link or pending request' using errcode='23505';
  end if;
  perform public.genealogy_throttle('claim_invite',20,interval '1 day');
  insert into public.genealogy_claims(person_id,tree_id,user_id,initiated_by,status,invited_by)
    values(_person,p.tree_id,_member,'owner','pending_member',uid);
  perform public.genealogy_notify(_member,'genealogy_claim','Is this you?','A family tree owner asked you to confirm a record about yourself.','/roots/invitations');
end $$;

create or replace function public.genealogy_add_member_record(_tree uuid,_member uuid,_person jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); p uuid; saved jsonb;
begin
  perform public.genealogy_require(_tree,'owner');
  perform public.genealogy_require(_tree,'editor');
  if not public.genealogy_selected_member_allowed(_member,uid) then raise exception 'Member not available' using errcode='P0002'; end if;
  perform public.genealogy_lock();
  select c.person_id into p from public.genealogy_claims c where c.tree_id=_tree and c.user_id=_member
    and c.status in ('pending_owner','pending_member','confirmed');
  if p is not null then
    if exists(select 1 from public.persons x where x.id=p and (x.restricted or x.living_status='deceased' or public.genealogy_minor(x))) then
      raise exception 'Existing record is protected or unavailable' using errcode='42501';
    end if;
    return public.genealogy_person_json((select x from public.persons x where x.id=p),'owner',uid);
  end if;
  if _person is null or jsonb_typeof(_person)<>'object' then raise exception 'Enter a family member name' using errcode='22023'; end if;
  -- Selected account is an adult living member, but never infer consent to additional details.
  saved:=public.genealogy_save_person(_tree,null,_person||'{"living_status":"living","living_consent":"basic_only","discoverable":false,"restricted":false,"is_minor":false}'::jsonb,null);
  perform public.genealogy_invite_selected_member((saved->>'id')::uuid,_member);
  return saved;
end $$;

create or replace function public.genealogy_add_member_relative(_anchor uuid,_member uuid,_relation text,_person jsonb,
  _subtype text,_status text default 'unconfirmed',_co_parent uuid default null,_shared_parents uuid[] default null,_d jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public as $$
declare t uuid; p jsonb;
begin
  select tree_id into t from public.persons where id=_anchor;
  if t is null then raise exception 'Family member not found' using errcode='P0002'; end if;
  p:=public.genealogy_add_member_record(t,_member,_person);
  return public.genealogy_add_relative(_anchor,_relation,null,(p->>'id')::uuid,_subtype,_status,_co_parent,_shared_parents,_d);
end $$;

revoke all on function public.genealogy_shared_branch(uuid,uuid),public.genealogy_shared_living(public.persons,uuid),
  public.genealogy_shared_branch_person(public.persons,uuid),public.genealogy_shared_branch_summary(public.persons),
  public.genealogy_selected_member_allowed(uuid,uuid) from public,anon,authenticated;
revoke all on function public.genealogy_branch_consent(),public.genealogy_set_branch_consent(boolean),
  public.genealogy_account_branches(uuid),public.genealogy_invite_selected_member(uuid,uuid),
  public.genealogy_add_member_record(uuid,uuid,jsonb),public.genealogy_add_member_relative(uuid,uuid,text,jsonb,text,text,uuid,uuid[],jsonb)
  from public,anon,authenticated;
grant execute on function public.genealogy_branch_consent(),public.genealogy_set_branch_consent(boolean),
  public.genealogy_account_branches(uuid),public.genealogy_invite_selected_member(uuid,uuid),
  public.genealogy_add_member_record(uuid,uuid,jsonb),public.genealogy_add_member_relative(uuid,uuid,text,jsonb,text,text,uuid,uuid[],jsonb)
  to authenticated;
