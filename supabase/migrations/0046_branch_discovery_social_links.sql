-- Extend the consented Family Roots directory to family branch names, and
-- add voluntary member social links. Private genealogy tables stay inaccessible.
create or replace function public.genealogy_branch_contact(_owner uuid,_viewer uuid)
returns uuid language sql stable security definer set search_path=public as $$
  select p.id from public.profiles p where p.id=_owner and p.is_public and p.connection_discoverable
    and public.platform_account_status(p.id)='active' and not public.community_blocked(_viewer,p.id)
$$;

create or replace function public.genealogy_branch_directory_rows(_term text,_viewer uuid)
returns setof jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',t.id,'name',t.name,'contact_member_id',public.genealogy_branch_contact(t.owner_id,_viewer),
    'has_historical_records',exists(select 1 from public.persons p where p.tree_id=t.id and public.genealogy_directory_record(p)))
  from public.family_trees t join public.user_settings s on s.user_id=t.owner_id
  where t.status='active' and t.directory_visible and s.tree_searchable
    and public.platform_account_status(t.owner_id)='active'
    and not public.community_blocked(_viewer,t.owner_id)
    and (strpos(' '||public.genealogy_norm(t.name)||' ',' '||_term||' ')>0
      or exists(select 1 from public.persons p where p.tree_id=t.id and public.genealogy_directory_record(p)
        and (strpos(public.genealogy_norm(p.surname),_term)=1 or strpos(public.genealogy_norm(p.birth_surname),_term)=1)))
  order by t.name,t.id limit 40
$$;

create or replace function public.genealogy_directory_branches(_surname text)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); term text:=public.genealogy_norm(left(btrim(coalesce(_surname,'')),80));
begin
  if term is null or char_length(term)<2 then raise exception 'Enter at least two surname letters' using errcode='22023'; end if;
  perform public.genealogy_throttle('directory_branches',60,interval '1 hour');
  return query select * from public.genealogy_branch_directory_rows(term,uid);
end $$;

-- Search a caller-owned tree, including living relatives' recorded maiden names.
-- Return only opted-in branch labels, never the other tree's unshared relatives.
create or replace function public.genealogy_branch_matches(_tree uuid,_person uuid default null)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid();
begin
  perform public.genealogy_require(_tree,'owner');
  perform public.genealogy_throttle('branch_matches',60,interval '1 hour');
  return query
    with names as (
      select distinct n.surname, public.genealogy_norm(n.surname) term
      from public.persons p cross join lateral (values(p.surname),(p.birth_surname)) n(surname)
      where p.tree_id=_tree and not p.restricted and (_person is null or p.id=_person)
        and char_length(public.genealogy_norm(n.surname))>=2
      order by n.surname limit 30
    )
    select distinct b.value||jsonb_build_object('matched_surname',n.surname)
    from names n cross join lateral public.genealogy_branch_directory_rows(n.term,uid) b(value)
    where b.value->>'id'<>_tree::text limit 60;
end $$;

-- A shared branch can have zero historical records. The label is explicitly shared;
-- no hidden names, relationship edges, private counts or documents are returned.
create or replace function public.genealogy_directory_preview(_tree uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.genealogy_uid(); t public.family_trees; people uuid[];
begin
  perform public.genealogy_throttle('directory_preview',60,interval '1 hour');
  select * into t from public.family_trees where id=_tree and directory_visible and status='active'
    and public.platform_account_status(owner_id)='active'
    and not public.community_blocked(uid,owner_id)
    and exists(select 1 from public.user_settings s where s.user_id=family_trees.owner_id and s.tree_searchable);
  if not found then raise exception 'Shared historical tree not found' using errcode='P0002'; end if;
  select coalesce(array_agg(x.id),'{}') into people from
    (select p.id from public.persons p where p.tree_id=_tree and public.genealogy_directory_record(p)
     order by p.birth_year nulls last,p.given_name,p.id limit 200) x;
  return jsonb_build_object('id',t.id,'name',t.name,'contact_member_id',public.genealogy_branch_contact(t.owner_id,uid),
    'persons',(select coalesce(jsonb_agg(public.genealogy_directory_summary(p) order by p.birth_year nulls last,p.given_name,p.id),'[]') from public.persons p where p.id=any(people)),
    'relationships',(select coalesce(jsonb_agg(jsonb_build_object('a',r.person_a,'b',r.person_b,'kind',r.kind,'subtype',r.subtype,'status',r.status)),'[]') from public.relationships r
      where r.tree_id=_tree and r.person_a=any(people) and r.person_b=any(people) and r.status in ('family_confirmed','document_supported')));
end $$;

-- Separate private storage, not a broadly readable profiles column.
create table public.member_social_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  links jsonb not null default '{}'::jsonb
);
alter table public.member_social_links enable row level security;
revoke all on public.member_social_links from public,anon,authenticated;

create or replace function public.community_social_links(_user uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  if _user is null or public.platform_account_status(uid)<>'active' then return '{}'::jsonb; end if;
  if uid<>_user and (public.platform_account_status(_user)<>'active' or public.community_blocked(uid,_user)
    or not exists(select 1 from public.profiles p where p.id=_user and p.is_public and p.connection_discoverable)) then
    return '{}'::jsonb;
  end if;
  return coalesce((select links from public.member_social_links where user_id=_user),'{}'::jsonb);
end $$;

create or replace function public.community_save_social_links(_links jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); pair record; result jsonb:='{}'::jsonb; host text; url text;
begin
  if public.platform_account_status(uid)<>'active' then raise exception 'Account not available' using errcode='42501'; end if;
  if _links is null or jsonb_typeof(_links)<>'object' then raise exception 'Invalid social links' using errcode='22023'; end if;
  for pair in select * from jsonb_each_text(_links) loop
    host:=case pair.key when 'facebook' then 'facebook\.com' when 'instagram' then 'instagram\.com'
      when 'linkedin' then 'linkedin\.com' when 'tiktok' then 'tiktok\.com' else null end;
    url:=btrim(coalesce(pair.value,''));
    if host is null then raise exception 'Unknown social platform' using errcode='22023'; end if;
    if url='' then continue; end if;
    if char_length(url)>500 or url !~ ('^https://(www\.)?'||host||'/[^[:space:]]+$') then
      raise exception 'Enter a valid HTTPS social profile URL' using errcode='22023';
    end if;
    result:=result||jsonb_build_object(pair.key,url);
  end loop;
  insert into public.member_social_links(user_id,links) values(uid,result)
    on conflict(user_id) do update set links=excluded.links;
  return result;
end $$;

revoke all on function public.genealogy_branch_contact(uuid,uuid),public.genealogy_branch_directory_rows(text,uuid)
  from public,anon,authenticated;
revoke all on function public.genealogy_directory_branches(text),public.genealogy_branch_matches(uuid,uuid),
  public.community_social_links(uuid),public.community_save_social_links(jsonb) from public,anon,authenticated;
grant execute on function public.genealogy_directory_branches(text),public.genealogy_branch_matches(uuid,uuid),
  public.community_social_links(uuid),public.community_save_social_links(jsonb) to authenticated;
