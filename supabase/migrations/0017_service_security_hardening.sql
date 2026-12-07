-- Phase 9.1: independent service review, publisher ownership, safe link validation and authorised search.

create or replace function public.service_validate(_module text,_data jsonb)
returns void language plpgsql stable as $$
declare d jsonb:=coalesce(_data,'{}'); schedule jsonb; field text; url text;
begin
  foreach field in array array['website','external_url','map_url','source_url'] loop
    url:=nullif(btrim(d->>field),'');
    if url is not null and (url !~* '^https?://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$' or url ~ '[[:cntrl:]]' or strpos(url,chr(92))>0) then
      raise exception 'External links must be valid HTTP or HTTPS URLs' using errcode='22023';
    end if;
  end loop;
  if _module='businesses' and coalesce(nullif(d->>'contact_email',''),nullif(d->>'contact_phone',''),nullif(d->>'website',''),'')='' then
    raise exception 'A business contact method is required' using errcode='22023';
  elsif _module='jobs' then
    if coalesce(d->>'external_url','')='' then raise exception 'A safe external application link is required' using errcode='22023'; end if;
    if nullif(d->>'expires_at','') is null or nullif(d->>'expires_at','')::timestamptz<=now() then raise exception 'Opportunity expiry must be in the future' using errcode='22023'; end if;
  elsif _module='heritage' and coalesce(d->>'evidence_kind','') not in ('documented','oral_history','personal_recollection') then
    raise exception 'Classify this as documented evidence, oral history or personal recollection' using errcode='22023';
  elsif _module='language' and coalesce(d->>'source_label','')='' then
    raise exception 'Sri Lankan Malay contributions require a source or contributor attribution' using errcode='22023';
  elsif _module='recipes' and (jsonb_array_length(coalesce(d->'ingredients','[]'))=0 or jsonb_array_length(coalesce(d->'instructions','[]'))=0) then
    raise exception 'Ingredients and preparation instructions are required' using errcode='22023';
  elsif _module='mosques' then
    schedule:=d->'prayer_schedule';
    if schedule is not null and schedule<>'{}'::jsonb and coalesce(d->>'prayer_source','')='' then
      raise exception 'Prayer schedules require an identified reliable source or calculation method' using errcode='22023';
    end if;
  elsif _module='assistance' and coalesce(d->>'external_instructions','')='' then
    raise exception 'External contribution or volunteer instructions are required; Kita Melayu does not process funds' using errcode='22023';
  end if;
end $$;

create or replace function public.services_save_entry(_module text,_id uuid,_data jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid:=_id; e public.service_entries; org uuid:=nullif(_data->>'organisation_id','')::uuid; status text:='pending';
begin
  perform public.service_require_available(_module);
  perform public.service_validate(_module,_data);
  if org is not null and not public.service_org_publisher(org) then raise exception 'Organisation publishing permission required' using errcode='42501'; end if;
  if _module='jobs' and not (public.platform_staff() or public.service_org_publisher(org) or exists(
    select 1 from public.service_entries b where b.module='businesses' and b.status='approved' and b.owner_id=auth.uid())) then
    raise exception 'Jobs may be published only by approved employers or authorised organisations' using errcode='42501';
  end if;
  if _module='sports' and not (public.platform_staff() or public.service_org_publisher(org)) then raise exception 'Only authorised organisation organisers may manage sports listings' using errcode='42501'; end if;
  if _id is null then
    insert into public.service_entries(module,kind,title,summary,body,category,district,location,map_url,website,contact_email,contact_phone,
      external_url,source_url,source_label,evidence_kind,organisation_id,owner_id,status,starts_at,ends_at,expires_at,data)
    values(_module,left(coalesce(_data->>'kind','listing'),40),btrim(_data->>'title'),btrim(_data->>'summary'),coalesce(_data->>'body',''),
      nullif(_data->>'category',''),nullif(_data->>'district',''),nullif(_data->>'location',''),nullif(_data->>'map_url',''),
      nullif(_data->>'website',''),nullif(_data->>'contact_email',''),nullif(_data->>'contact_phone',''),nullif(_data->>'external_url',''),
      nullif(_data->>'source_url',''),nullif(_data->>'source_label',''),nullif(_data->>'evidence_kind',''),org,auth.uid(),status,
      nullif(_data->>'starts_at','')::timestamptz,nullif(_data->>'ends_at','')::timestamptz,nullif(_data->>'expires_at','')::timestamptz,_data) returning id into rid;
  else
    select * into e from public.service_entries where id=_id for update;
    if not found or not public.service_can_manage(_id) then raise exception 'Not authorised' using errcode='42501'; end if;
    if e.module<>_module then raise exception 'Module mismatch' using errcode='22023'; end if;
    update public.service_entries set kind=left(coalesce(_data->>'kind',kind),40),title=btrim(_data->>'title'),summary=btrim(_data->>'summary'),
      body=coalesce(_data->>'body',''),category=nullif(_data->>'category',''),district=nullif(_data->>'district',''),location=nullif(_data->>'location',''),
      map_url=nullif(_data->>'map_url',''),website=nullif(_data->>'website',''),contact_email=nullif(_data->>'contact_email',''),
      contact_phone=nullif(_data->>'contact_phone',''),external_url=nullif(_data->>'external_url',''),source_url=nullif(_data->>'source_url',''),
      source_label=nullif(_data->>'source_label',''),evidence_kind=nullif(_data->>'evidence_kind',''),organisation_id=org,status='pending',
      verified=false,starts_at=nullif(_data->>'starts_at','')::timestamptz,ends_at=nullif(_data->>'ends_at','')::timestamptz,
      expires_at=nullif(_data->>'expires_at','')::timestamptz,data=_data,updated_at=now() where id=_id;
  end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'service.submitted',rid::text,jsonb_build_object('module',_module));
  return rid;
end $$;

create or replace function public.services_mod_review(_id uuid,_decision text,_note text)
returns void language plpgsql security definer set search_path=public as $$
declare e public.service_entries;
begin
  perform public.platform_require_staff();
  if _decision not in ('approve','reject','archive') or char_length(btrim(coalesce(_note,'')))<3 then raise exception 'Decision and review note required' using errcode='22023'; end if;
  select * into e from public.service_entries where id=_id for update;
  if not found then raise exception 'Entry not found' using errcode='P0002'; end if;
  if _decision='approve' and (e.owner_id=auth.uid() or public.service_org_publisher(e.organisation_id)) then raise exception 'An independent reviewer must approve this listing' using errcode='42501'; end if;
  if e.module='assistance' and _decision='approve' and not (public.has_role('moderator') or public.has_role('admin')) then raise exception 'Fundraising approval requires a moderator or administrator' using errcode='42501'; end if;
  update public.service_entries set status=case _decision when 'approve' then 'approved' when 'archive' then 'archived' else 'rejected' end,
    verified=case when _decision='approve' and module in ('businesses','mosques','assistance') then true else verified end,
    review_note=btrim(_note),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=_id;
  perform public.notify_user(e.owner_id,'service_review','Submission '||case when _decision='approve' then 'approved' else _decision||'d' end,e.title,'/'||e.module||'/'||e.id,null);
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'service.'||_decision,_id::text,jsonb_build_object('module',e.module,'note',btrim(_note)));
end $$;

create or replace function public.services_mod_claim(_id uuid,_approve boolean,_note text)
returns void language plpgsql security definer set search_path=public as $$
declare c public.service_claims;
begin
  perform public.platform_require_admin();
  select * into c from public.service_claims where id=_id and status='pending' for update;
  if not found then raise exception 'Claim not found' using errcode='P0002'; end if;
  if _approve and (c.claimant_id=auth.uid() or exists(select 1 from public.service_entries e where e.id=c.entry_id and (e.owner_id=auth.uid() or public.service_org_publisher(e.organisation_id)))) then raise exception 'An independent administrator must approve this claim' using errcode='42501'; end if;
  update public.service_claims set status=case when _approve then 'approved' else 'rejected' end,reviewed_by=auth.uid(),reviewed_at=now() where id=_id;
  if _approve then update public.service_entries set owner_id=c.claimant_id,verified=true,updated_at=now() where id=c.entry_id; end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'service.claim_reviewed',c.entry_id::text,jsonb_build_object('approved',_approve,'note',_note));
end $$;

create or replace function public.services_entry(_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e public.service_entries; out jsonb;
begin
  select * into e from public.service_entries where id=_id;
  if not found or ((e.status<>'approved' or (e.expires_at is not null and e.expires_at<=now())) and not public.service_can_manage(_id)) then raise exception 'Entry not found' using errcode='P0002'; end if;
  select to_jsonb(e)-'owner_id'||jsonb_build_object(
    'media',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'path',m.path,'kind',m.kind,'caption',m.caption) order by m.created_at) from public.service_media m where m.entry_id=e.id),'[]'),
    'updates',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'title',u.title,'body',u.body,'created_at',u.created_at) order by u.created_at desc) from public.service_updates u where u.entry_id=e.id),'[]'),
    'saved',coalesce(exists(select 1 from public.service_saves s where s.entry_id=e.id and s.user_id=auth.uid()),false),
    'mine',e.owner_id=auth.uid(),'can_manage',public.service_can_manage(e.id),
    'progress',(select to_jsonb(p) from public.language_progress p where p.entry_id=e.id and p.user_id=auth.uid()),
    'registered',coalesce(exists(select 1 from public.service_registrations r where r.entry_id=e.id and r.user_id=auth.uid() and r.status='registered'),false))
    into out;
  return out;
end $$;

create or replace function public.sahabat_search(_query text,_limit int default 20)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
declare term text:='%'||left(regexp_replace(btrim(coalesce(_query,'')),'[%_]','','g'),100)||'%';
begin
  if char_length(btrim(coalesce(_query,'')))<2 then return; end if;
  return query
  select x.v from (
    select jsonb_build_object('type',e.module,'id',e.id,'title',e.title,'summary',e.summary,'route','/'||e.module||'/'||e.id,
      'source',case when e.source_label is not null then e.source_label else 'Kita Melayu approved '||e.module end,'rank',case when e.title ilike term then 1 else 2 end) v,
      case when e.title ilike term then 1 else 2 end rank
    from public.service_entries e where e.status='approved' and (e.expires_at is null or e.expires_at>now())
      and (e.title ilike term or e.summary ilike term or e.body ilike term or coalesce(e.category,'') ilike term)
    union all
    select jsonb_build_object('type','event','id',x.id,'title',x.title,'summary',coalesce(x.description,''),'route','/events/'||x.id,'source','Kita Melayu events','rank',1),1
      from public.events x where x.status='approved' and public.association_is_public(x.association_id) and public.can_view_event(x.id) and (x.title ilike term or coalesce(x.description,'') ilike term)
    union all
    select jsonb_build_object('type','organisation','id',a.id,'title',a.name,'summary',coalesce(a.description,''),'route','/associations/'||a.id,'source','Verified organisation directory','rank',1),1
      from public.associations a where a.status='approved' and (a.name ilike term or coalesce(a.description,'') ilike term)
    union all
    select jsonb_build_object('type','faq','id',f.id,'title',f.question,'summary',f.answer,'route',coalesce(f.route,'/help'),'source','Kita Melayu Help & support','rank',1),1
      from public.community_faqs f where f.approved and (f.question ilike term or f.answer ilike term)
  ) x order by rank limit least(greatest(coalesce(_limit,20),1),50);
end $$;

create or replace function public.services_attach_media(_id uuid,_path text,_kind text default 'image',_caption text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; e public.service_entries;
begin
  select * into e from public.service_entries where id=_id;
  if not found or not public.service_can_manage(_id) or split_part(_path,'/',1)<>auth.uid()::text or _kind not in ('image','document','audio') then raise exception 'Not authorised' using errcode='42501'; end if;
  perform public.service_require_available(e.module);
  if e.module='language' and _kind='audio' and coalesce(e.source_label,'')='' then raise exception 'Audio requires native-speaker attribution' using errcode='22023'; end if;
  insert into public.service_media(entry_id,path,kind,caption,uploaded_by) values(_id,_path,_kind,nullif(btrim(_caption),''),auth.uid()) returning id into rid;
  return rid;
end $$;
