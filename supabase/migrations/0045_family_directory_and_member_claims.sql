-- Family Roots directory: explicit opt-in, deceased historical records only.
-- Do not relax the private genealogy tables or any existing collaboration/claim policy.
alter table public.family_trees add column if not exists directory_visible boolean not null default false;

create or replace function public.genealogy_directory_record(p public.persons)
returns boolean language sql stable security definer set search_path=public as $$
  select public.genealogy_discoverable(p)
    and not coalesce(p.is_minor,false)
    and (p.birth_year is null or p.death_year is null or p.death_year-p.birth_year>=18)
    and exists(select 1 from public.family_trees t where t.id=p.tree_id and t.directory_visible
      and not public.community_blocked(auth.uid(),t.owner_id))
$$;

create or replace function public.genealogy_directory_summary(p public.persons)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',p.id,'given_name',p.given_name,'middle_names',p.middle_names,'surname',p.surname,
    'birth_surname',p.birth_surname,'birth_year',p.birth_year,'death_year',p.death_year,
    'ancestral_village',p.ancestral_village,'ancestral_district',p.ancestral_district,'living_status','deceased')
$$;

create or replace function public.genealogy_directory_state(_tree uuid)
returns boolean language plpgsql stable security definer set search_path=public as $$
begin
  perform public.genealogy_require(_tree,'owner');
  return coalesce((select directory_visible from public.family_trees where id=_tree),false);
end $$;

create or replace function public.genealogy_set_directory(_tree uuid,_visible boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.genealogy_require(_tree,'owner');
  update public.family_trees set directory_visible=coalesce(_visible,false),updated_at=now() where id=_tree;
  perform public.audit('genealogy.directory_'||case when coalesce(_visible,false) then 'enabled' else 'disabled' end,_tree::text,null);
end $$;

-- Surname browsing is deliberately distinct from identity matching; never treat a surname as evidence.
create or replace function public.genealogy_directory_search(_surname text)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); term text:=public.genealogy_norm(left(btrim(coalesce(_surname,'')),80));
begin
  if term is null or char_length(term)<2 then raise exception 'Enter at least two surname letters' using errcode='22023'; end if;
  perform public.genealogy_throttle('directory_search',60,interval '1 hour');
  return query select public.genealogy_directory_summary(p)||jsonb_build_object('directory_tree_id',t.id,'family',t.name)
    from public.persons p join public.family_trees t on t.id=p.tree_id
    where public.genealogy_directory_record(p)
      and (strpos(public.genealogy_norm(p.surname),term)=1 or strpos(public.genealogy_norm(p.birth_surname),term)=1)
    order by p.surname,p.given_name,p.id limit 40;
end $$;

-- A separately authorized, bounded preview. No private person, file, count, owner ID or hidden relationship.
create or replace function public.genealogy_directory_preview(_tree uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); t public.family_trees; people uuid[];
begin
  perform public.genealogy_throttle('directory_preview',60,interval '1 hour');
  select * into t from public.family_trees where id=_tree and directory_visible and status='active'
    and not public.community_blocked(uid,owner_id);
  if not found then raise exception 'Shared historical tree not found' using errcode='P0002'; end if;
  select coalesce(array_agg(x.id),'{}') into people from
    (select p.id from public.persons p where p.tree_id=_tree and public.genealogy_directory_record(p)
     order by p.birth_year nulls last,p.given_name,p.id limit 200) x;
  if cardinality(people)=0 then raise exception 'Shared historical tree not found' using errcode='P0002'; end if;
  return jsonb_build_object('id',t.id,'name',t.name,
    'persons',(select coalesce(jsonb_agg(public.genealogy_directory_summary(p) order by p.birth_year nulls last,p.given_name,p.id),'[]') from public.persons p where p.id=any(people)),
    'relationships',(select coalesce(jsonb_agg(jsonb_build_object('a',r.person_a,'b',r.person_b,'kind',r.kind,'subtype',r.subtype,'status',r.status)),'[]') from public.relationships r
      where r.tree_id=_tree and r.person_a=any(people) and r.person_b=any(people) and r.status in ('family_confirmed','document_supported')));
end $$;

-- Exact, case/whitespace-normalised full-name candidates. No fuzzy match or identity assertion.
create or replace function public.genealogy_exact_name(_name text)
returns text language sql immutable set search_path=public as $$
  select regexp_replace(lower(btrim(coalesce(_name,''))),'\s+',' ','g')
$$;

create or replace function public.genealogy_member_name_candidate(_p public.persons,_candidate uuid,_caller uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select _candidate<>_caller and _p.living_status<>'deceased' and not public.genealogy_minor(_p)
    and not _p.restricted and _p.linked_user_id is null
    and nullif(btrim(_p.given_name),'') is not null
    and exists(select 1 from public.profiles m join auth.users u on u.id=m.id
      where m.id=_candidate and m.is_public and m.connection_discoverable and u.email_confirmed_at is not null
        and not public.community_blocked(_caller,m.id)
        and ((nullif(btrim(_p.surname),'') is not null and public.genealogy_exact_name(m.full_name)=public.genealogy_exact_name(concat_ws(' ',_p.given_name,_p.middle_names,_p.surname)))
          or (nullif(btrim(_p.birth_surname),'') is not null and public.genealogy_exact_name(m.full_name)=public.genealogy_exact_name(concat_ws(' ',_p.given_name,_p.middle_names,_p.birth_surname)))))
$$;

create or replace function public.genealogy_member_candidates(_person uuid)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); p public.persons;
begin
  select * into p from public.persons where id=_person;
  if not found then raise exception 'Family member not found' using errcode='P0002'; end if;
  perform public.genealogy_require(p.tree_id,'owner');
  perform public.genealogy_throttle('member_candidates',60,interval '1 hour');
  return query select jsonb_build_object('id',m.id,'name',m.full_name)
    from public.profiles m where public.genealogy_member_name_candidate(p,m.id,uid)
    order by m.full_name,m.id limit 10;
end $$;

create or replace function public.genealogy_invite_claim_member(_person uuid,_member uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); p public.persons;
begin
  select * into p from public.persons where id=_person for update;
  if not found then raise exception 'Family member not found' using errcode='P0002'; end if;
  perform public.genealogy_require(p.tree_id,'owner');
  perform public.genealogy_throttle('claim_invite',20,interval '1 day');
  if not coalesce(public.genealogy_member_name_candidate(p,_member,uid),false) then
    raise exception 'This member is no longer an available name match' using errcode='P0002';
  end if;
  if exists(select 1 from public.genealogy_claims where person_id=_person and status in ('pending_owner','pending_member','confirmed')) then
    raise exception 'This record already has an account link or pending request' using errcode='55000';
  end if;
  insert into public.genealogy_claims(person_id,tree_id,user_id,initiated_by,status,invited_by)
    values(_person,p.tree_id,_member,'owner','pending_member',uid);
  perform public.genealogy_notify(_member,'genealogy_claim','Is this you?','A family tree owner asked you to confirm a record about yourself.','/roots/invitations');
end $$;

revoke all on function public.genealogy_directory_record(public.persons),public.genealogy_directory_summary(public.persons),
  public.genealogy_exact_name(text),public.genealogy_member_name_candidate(public.persons,uuid,uuid) from public,anon,authenticated;
revoke all on function public.genealogy_directory_state(uuid),public.genealogy_set_directory(uuid,boolean),
  public.genealogy_directory_search(text),public.genealogy_directory_preview(uuid),
  public.genealogy_member_candidates(uuid),public.genealogy_invite_claim_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.genealogy_directory_state(uuid),public.genealogy_set_directory(uuid,boolean),
  public.genealogy_directory_search(text),public.genealogy_directory_preview(uuid),
  public.genealogy_member_candidates(uuid),public.genealogy_invite_claim_member(uuid,uuid) to authenticated;
