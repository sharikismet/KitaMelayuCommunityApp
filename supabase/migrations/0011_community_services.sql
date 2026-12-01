-- Kita Melayu Phase 8 — additional community services.
-- Apply once after 0010_admin_dashboard.sql. Earlier migrations remain unchanged.

-- A shared approved-content model keeps permissions, moderation and media lifecycle consistent
-- while module-specific validation below preserves each service's domain rules.
create table public.community_faqs (
  id text primary key,
  question text not null,
  answer text not null,
  route text,
  approved boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.community_faqs(id,question,answer,route) values
('janazah-submit','How do I post a Janazah announcement?','Open Janazah and choose Submit announcement. A moderator or verified community representative checks every submission before publication.','/janazah'),
('janazah-alerts','How do I get Janazah alerts for my district?','Choose districts under Janazah district alerts. Alerts arrive in the in-app notification inbox; native phone push is not available.','/janazah/alerts'),
('event-register','How do I register for an event?','Open an event and choose Register. If it is full, join the waiting list. QR tickets appear under My events and tickets.','/events/mine'),
('event-approval','Does Kita Melayu approve each event?','No. Approved organisations publish their own events. Administrators intervene for safety issues.','/events'),
('organisation-manage','Who manages an organisation?','Each organisation has one owner. Its president and authorised event organisers can manage events.','/associations'),
('profile-privacy','Who can see my profile?','Guests never see member profiles. Matrimonial and private family records remain separate from community profiles.','/settings/privacy'),
('password-reset','I forgot my password.','Use Forgot password on the sign-in screen or send a reset link from Account and security.','/settings/security')
on conflict(id) do nothing;

create table public.service_entries (
  id uuid primary key default gen_random_uuid(),
  module text not null check (module in ('businesses','jobs','heritage','language','recipes','sports','mosques','assistance')),
  kind text not null,
  title text not null check (char_length(title) between 3 and 160),
  summary text not null check (char_length(summary) between 10 and 600),
  body text not null default '' check (char_length(body)<=12000),
  category text,
  district text,
  location text,
  map_url text,
  website text,
  contact_email text,
  contact_phone text,
  external_url text,
  source_url text,
  source_label text,
  evidence_kind text check (evidence_kind is null or evidence_kind in ('documented','oral_history','personal_recollection')),
  organisation_id uuid references public.associations(id) on delete set null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('draft','pending','approved','rejected','archived')),
  verified boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  expires_at timestamptz,
  data jsonb not null default '{}',
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index service_entries_directory_idx on public.service_entries(module,status,category,district,created_at desc);
create index service_entries_owner_idx on public.service_entries(owner_id,module,created_at desc);
create index service_entries_expiry_idx on public.service_entries(module,expires_at) where status='approved';

create table public.service_media (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  path text not null unique,
  kind text not null default 'image' check (kind in ('image','document','audio')),
  caption text,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index service_media_entry_idx on public.service_media(entry_id,created_at);

create table public.service_saves (
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(entry_id,user_id)
);
create table public.service_claims (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  claimant_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 10 and 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(entry_id,claimant_id)
);
create table public.service_reports (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 10 and 1000),
  snapshot jsonb not null,
  status text not null default 'open' check (status in ('open','dismissed','actioned')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now()
);
create index service_reports_queue_idx on public.service_reports(status,created_at);

create table public.service_updates (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 160),
  body text not null check (char_length(body) between 3 and 2000),
  author_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.service_registrations (
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'registered' check (status in ('registered','cancelled')),
  created_at timestamptz not null default now(),
  primary key(entry_id,user_id)
);
create table public.language_progress (
  entry_id uuid not null references public.service_entries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  confidence int not null default 0 check (confidence between 0 and 5),
  quiz_correct int not null default 0,
  quiz_attempts int not null default 0,
  updated_at timestamptz not null default now(),
  primary key(entry_id,user_id)
);
create table public.service_media_cleanup (
  path text primary key,
  requested_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz not null default now(),
  attempts int not null default 0,
  confirmed_at timestamptz
);

-- ========================================================= helpers/validation
create or replace function public.service_org_publisher(_org uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select _org is not null and exists(
    select 1 from public.association_members m join public.associations a on a.id=m.association_id
    where m.association_id=_org and m.user_id=auth.uid() and m.status='active'
      and m.role in ('owner','president','organizer') and a.status='approved')
$$;
create or replace function public.service_can_manage(_entry uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.service_entries e where e.id=_entry
    and (e.owner_id=auth.uid() or public.service_org_publisher(e.organisation_id))) or public.platform_staff()
$$;
create or replace function public.service_require_available(_module text)
returns void language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_active_account();
  if not public.platform_staff() and public.platform_module_status(_module)<>'enabled' then
    raise exception 'This module is currently unavailable. Existing records are preserved.' using errcode='55000';
  end if;
end $$;
create or replace function public.service_validate(_module text,_data jsonb)
returns void language plpgsql immutable as $$
declare d jsonb:=coalesce(_data,'{}'); schedule jsonb;
begin
  if _module='businesses' and coalesce(nullif(d->>'contact_email',''),nullif(d->>'contact_phone',''),nullif(d->>'website',''),'')='' then
    raise exception 'A business contact method is required' using errcode='22023';
  elsif _module='jobs' then
    if coalesce(d->>'external_url','')='' then raise exception 'A safe external application link is required' using errcode='22023'; end if;
    if nullif(d->>'expires_at','')::timestamptz<=now() then raise exception 'Opportunity expiry must be in the future' using errcode='22023'; end if;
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

-- ============================================================= member RPCs
create or replace function public.services_list(_module text,_query text default '',_district text default '',_category text default '',_limit int default 60)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
declare term text:='%'||left(regexp_replace(btrim(coalesce(_query,'')),'[%_]','','g'),80)||'%';
begin
  if _module not in ('businesses','jobs','heritage','language','recipes','sports','mosques','assistance') then raise exception 'Unknown module' using errcode='22023'; end if;
  return query select jsonb_build_object('id',e.id,'module',e.module,'kind',e.kind,'title',e.title,'summary',e.summary,
    'category',e.category,'district',e.district,'location',e.location,'verified',e.verified,'starts_at',e.starts_at,
    'ends_at',e.ends_at,'expires_at',e.expires_at,'created_at',e.created_at,'media_path',(select m.path from public.service_media m where m.entry_id=e.id and m.kind='image' order by m.created_at limit 1),
    'saved',coalesce(exists(select 1 from public.service_saves s where s.entry_id=e.id and s.user_id=auth.uid()),false))
  from public.service_entries e where e.module=_module and e.status='approved'
    and (e.expires_at is null or e.expires_at>now()) and (_query='' or e.title ilike term or e.summary ilike term or coalesce(e.category,'') ilike term)
    and (_district='' or e.district=_district) and (_category='' or e.category=_category)
  order by e.verified desc,e.created_at desc limit least(greatest(coalesce(_limit,60),1),100);
end $$;
create or replace function public.services_entry(_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e public.service_entries; out jsonb;
begin
  select * into e from public.service_entries where id=_id;
  if not found or (e.status<>'approved' and not public.service_can_manage(_id)) then raise exception 'Entry not found' using errcode='P0002'; end if;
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
create or replace function public.services_mine(_module text)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null then return; end if;
  return query select jsonb_build_object('id',e.id,'title',e.title,'summary',e.summary,'kind',e.kind,'status',e.status,'verified',e.verified,'created_at',e.created_at)
    from public.service_entries e where e.module=_module and (e.owner_id=auth.uid() or public.service_org_publisher(e.organisation_id)) order by e.created_at desc;
end $$;
create or replace function public.services_save_entry(_module text,_id uuid,_data jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid:=_id; e public.service_entries; org uuid:=nullif(_data->>'organisation_id','')::uuid; status text:='pending';
begin
  perform public.service_require_available(_module);
  perform public.service_validate(_module,_data);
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
create or replace function public.services_toggle_save(_id uuid,_saved boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.platform_require_active_account();
  if not exists(select 1 from public.service_entries where id=_id and status='approved') then raise exception 'Entry not found' using errcode='P0002'; end if;
  if _saved then insert into public.service_saves(entry_id,user_id) values(_id,auth.uid()) on conflict do nothing;
  else delete from public.service_saves where entry_id=_id and user_id=auth.uid(); end if;
end $$;
create or replace function public.services_saved(_module text)
returns setof jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',e.id,'title',e.title,'summary',e.summary,'kind',e.kind,'status',e.status,'verified',e.verified,'created_at',e.created_at)
  from public.service_entries e join public.service_saves s on s.entry_id=e.id where s.user_id=auth.uid() and e.module=_module and e.status='approved' order by s.created_at desc
$$;
create or replace function public.services_attach_media(_id uuid,_path text,_kind text default 'image',_caption text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; e public.service_entries;
begin
  select * into e from public.service_entries where id=_id;
  if not found or not public.service_can_manage(_id) or split_part(_path,'/',1)<>auth.uid()::text or _kind not in ('image','document','audio') then raise exception 'Not authorised' using errcode='42501'; end if;
  if e.module='language' and _kind='audio' and coalesce(e.source_label,'')='' then raise exception 'Audio requires native-speaker attribution' using errcode='22023'; end if;
  insert into public.service_media(entry_id,path,kind,caption,uploaded_by) values(_id,_path,_kind,nullif(btrim(_caption),''),auth.uid()) returning id into rid;
  return rid;
end $$;
create or replace function public.services_claim(_id uuid,_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid;
begin
  perform public.platform_require_active_account();
  if not exists(select 1 from public.service_entries where id=_id and module in ('businesses','mosques') and status='approved') then raise exception 'Claim unavailable' using errcode='P0002'; end if;
  insert into public.service_claims(entry_id,claimant_id,reason) values(_id,auth.uid(),btrim(_reason)) returning id into rid; return rid;
end $$;
create or replace function public.services_report(_id uuid,_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; e public.service_entries;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into e from public.service_entries where id=_id and status='approved';
  if not found then raise exception 'Entry not found' using errcode='P0002'; end if;
  insert into public.service_reports(entry_id,reporter_id,reason,snapshot) values(_id,auth.uid(),btrim(_reason),
    jsonb_build_object('module',e.module,'title',e.title,'summary',e.summary,'owner_id',e.owner_id)) returning id into rid; return rid;
end $$;
create or replace function public.services_add_update(_id uuid,_title text,_body text)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; mod text;
begin
  select module into mod from public.service_entries where id=_id;
  perform public.service_require_available(mod);
  if not public.service_can_manage(_id) then raise exception 'Not authorised' using errcode='42501'; end if;
  insert into public.service_updates(entry_id,title,body,author_id) values(_id,btrim(_title),btrim(_body),auth.uid()) returning id into rid; return rid;
end $$;
create or replace function public.services_register(_id uuid,_register boolean)
returns void language plpgsql security definer set search_path=public as $$
declare mod text;
begin
  select module into mod from public.service_entries where id=_id and status='approved' and module in ('sports','assistance');
  if not found then raise exception 'Registration unavailable' using errcode='P0002'; end if;
  perform public.service_require_available(mod);
  insert into public.service_registrations(entry_id,user_id,status) values(_id,auth.uid(),case when _register then 'registered' else 'cancelled' end)
    on conflict(entry_id,user_id) do update set status=excluded.status;
end $$;
create or replace function public.language_set_progress(_id uuid,_confidence int,_correct boolean default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.service_require_available('language');
  if not exists(select 1 from public.service_entries where id=_id and module='language' and status='approved') then raise exception 'Lesson unavailable' using errcode='P0002'; end if;
  insert into public.language_progress(entry_id,user_id,confidence,quiz_correct,quiz_attempts)
  values(_id,auth.uid(),least(greatest(_confidence,0),5),case when _correct then 1 else 0 end,case when _correct is null then 0 else 1 end)
  on conflict(entry_id,user_id) do update set confidence=excluded.confidence,
    quiz_correct=language_progress.quiz_correct+excluded.quiz_correct,quiz_attempts=language_progress.quiz_attempts+excluded.quiz_attempts,updated_at=now();
end $$;

-- ================================================= moderation/admin
create or replace function public.services_mod_queue(_module text default '',_status text default 'pending')
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_staff();
  return query select jsonb_build_object('id',e.id,'module',e.module,'kind',e.kind,'title',e.title,'summary',e.summary,'category',e.category,
    'district',e.district,'status',e.status,'verified',e.verified,'owner',p.full_name,'created_at',e.created_at,'data',e.data)
  from public.service_entries e left join public.profiles p on p.id=e.owner_id
  where (_module='' or e.module=_module) and (_status='' or e.status=_status) order by e.created_at limit 200;
end $$;
create or replace function public.services_mod_review(_id uuid,_decision text,_note text)
returns void language plpgsql security definer set search_path=public as $$
declare e public.service_entries;
begin
  perform public.platform_require_staff();
  if _decision not in ('approve','reject','archive') or char_length(btrim(coalesce(_note,'')))<3 then raise exception 'Decision and review note required' using errcode='22023'; end if;
  select * into e from public.service_entries where id=_id for update;
  if not found then raise exception 'Entry not found' using errcode='P0002'; end if;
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
  update public.service_claims set status=case when _approve then 'approved' else 'rejected' end,reviewed_by=auth.uid(),reviewed_at=now() where id=_id;
  if _approve then update public.service_entries set owner_id=c.claimant_id,verified=true,updated_at=now() where id=c.entry_id; end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'service.claim_reviewed',c.entry_id::text,jsonb_build_object('approved',_approve,'note',_note));
end $$;
create or replace function public.services_mod_report(_id uuid,_action text,_note text)
returns void language plpgsql security definer set search_path=public as $$
declare r public.service_reports;
begin
  perform public.platform_require_staff();
  if _action not in ('dismissed','actioned') then raise exception 'Invalid action' using errcode='22023'; end if;
  update public.service_reports set status=_action,reviewed_by=auth.uid(),reviewed_at=now(),resolution_note=btrim(_note) where id=_id and status='open' returning * into r;
  if not found then raise exception 'Report not found' using errcode='P0002'; end if;
  if _action='actioned' then update public.service_entries set status='archived',updated_at=now() where id=r.entry_id; end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'service.report_'||_action,r.entry_id::text,jsonb_build_object('note',_note));
end $$;
create or replace function public.services_mod_issues()
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_staff();
  return query
    select jsonb_build_object('id',c.id,'issue','claim','entry_id',e.id,'module',e.module,'title',e.title,'reason',c.reason,
      'member',p.full_name,'created_at',c.created_at)
    from public.service_claims c join public.service_entries e on e.id=c.entry_id left join public.profiles p on p.id=c.claimant_id
    where c.status='pending' and public.has_role('admin')
    union all
    select jsonb_build_object('id',r.id,'issue','report','entry_id',e.id,'module',e.module,'title',e.title,'reason',r.reason,
      'member',p.full_name,'created_at',r.created_at)
    from public.service_reports r join public.service_entries e on e.id=r.entry_id left join public.profiles p on p.id=r.reporter_id
    where r.status='open'
    order by 1;
end $$;

-- Deterministic, approved-content-only retrieval. It never touches private module tables.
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
      from public.events x where x.status='approved' and (x.title ilike term or coalesce(x.description,'') ilike term)
    union all
    select jsonb_build_object('type','organisation','id',a.id,'title',a.name,'summary',coalesce(a.description,''),'route','/associations/'||a.id,'source','Verified organisation directory','rank',1),1
      from public.associations a where a.status='approved' and (a.name ilike term or coalesce(a.description,'') ilike term)
    union all
    select jsonb_build_object('type','faq','id',f.id,'title',f.question,'summary',f.answer,'route',coalesce(f.route,'/help'),'source','Kita Melayu Help & support','rank',1),1
      from public.community_faqs f where f.approved and (f.question ilike term or f.answer ilike term)
  ) x order by rank limit least(greatest(coalesce(_limit,20),1),50);
end $$;

-- Preserve the existing account-deletion safeguards and queue service media for client/retry cleanup.
create or replace function public.services_prepare_account_deletion()
returns text[] language plpgsql security definer set search_path=public as $$
declare paths text[];
begin
  select coalesce(array_agg(path),'{}') into paths from public.service_media where uploaded_by=auth.uid();
  insert into public.service_media_cleanup(path,requested_by) select unnest(paths),auth.uid() on conflict(path) do nothing;
  return paths;
end $$;
create or replace function public.services_confirm_cleanup(_paths text[],_deleted boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or coalesce(array_length(_paths,1),0)>500 then raise exception 'Invalid cleanup request' using errcode='22023'; end if;
  update public.service_media_cleanup set attempts=attempts+1,confirmed_at=case when _deleted then now() else confirmed_at end
    where path=any(coalesce(_paths,'{}')) and (requested_by=auth.uid() or public.platform_staff());
end $$;
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path=public,auth as $$
declare uid uuid:=auth.uid(); blocker text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  blocker:=public.account_deletion_check();
  if blocker is not null then raise exception '%',blocker using errcode='55000'; end if;
  perform public.community_prepare_account_deletion();
  perform public.services_prepare_account_deletion();
  insert into public.audit_logs(actor_id,action,target) values(null,'account.deleted',uid::text);
  perform public.matrimony_purge(uid,true);
  perform public.genealogy_purge_account(uid);
  delete from public.community_groups where owner_id=uid;
  delete from public.associations where owner_id=uid;
  delete from auth.users where id=uid;
end $$;

-- ================================================= admin integration
update public.platform_modules set route=case key
  when 'businesses' then '/businesses' when 'jobs' then '/jobs' when 'heritage' then '/heritage'
  when 'language' then '/language' when 'recipes' then '/recipes' when 'sports' then '/sports'
  when 'mosques' then '/mosques' when 'assistance' then '/assistance' when 'sahabat' then '/sahabat' end,
  moderation_route=case when key='sahabat' then null else '/admin/services/'||key end,
  implemented=true,status='enabled',updated_at=now()
where key in ('businesses','jobs','heritage','language','recipes','sports','mosques','assistance','sahabat');

create or replace function public.admin_services_stats()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare counts jsonb;
begin
  perform public.platform_require_staff();
  select coalesce(jsonb_object_agg(x.module,x.n),'{}') into counts from
    (select module,count(*) n from public.service_entries where status='approved' and (expires_at is null or expires_at>now()) group by module) x;
  return jsonb_build_object('approved',counts,'pending',(select count(*) from public.service_entries where status='pending'),
    'open_reports',(select count(*) from public.service_reports where status='open'),
    'pending_claims',(select count(*) from public.service_claims where status='pending'));
end $$;

create or replace function public.admin_moderation_summary(_from timestamptz default null,_to timestamptz default null)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
declare lo timestamptz:=coalesce(_from,'-infinity'); hi timestamptz:=coalesce(_to,'infinity');
begin
  perform public.platform_require_staff();
  return query
  select jsonb_build_object('module',v.module,'label',v.label,'count',v.n,'route',v.route,'allowed',v.allowed,'note',v.note)
  from (
    select * from (values
      ('janazah','Janazah submissions',(select count(*) from public.janazah_announcements where status='pending' and created_at between lo and hi),'/janazah/moderation',true,null::text),
      ('organisations','Organisation verification',(select count(*) from public.associations where status='pending' and created_at between lo and hi),'/associations/moderation',public.has_role('admin'),null),
      ('events','Event safety reports',(select count(*) from public.reports where status='pending' and target_type='event' and created_at between lo and hi),null,public.is_staff(),'No dedicated event-report review screen is available yet.'),
      ('matrimony','Matrimony applications & safety',(select count(*) from public.matrimony_profiles where review_status='pending')+(select count(*) from public.matrimony_reports where status='pending'),'/matches/moderation',public.is_staff(),null),
      ('roots','Kita Roots reports & privacy',(select count(*) from public.genealogy_reports where status='open')+(select count(*) from public.genealogy_subject_requests where status='open'),'/roots/moderation',public.is_staff(),null),
      ('community','Community reports',(select count(*) from public.community_reports where status='open'),'/community/moderation',public.is_staff(),null)
    ) a(module,label,n,route,allowed,note)
    union all
    select e.module,initcap(e.module)||' submissions',count(*),'/admin/services/'||e.module,true,null::text
      from public.service_entries e where e.status='pending' and e.created_at between lo and hi group by e.module
  ) v order by v.module;
end $$;

-- ================================================= storage/RLS/grants
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
('services-media','services-media',false,10485760,array['image/jpeg','image/png','image/webp','audio/mpeg','audio/mp4','application/pdf'])
on conflict(id) do nothing;
create or replace function public.service_media_can_read(_path text)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.service_media m join public.service_entries e on e.id=m.entry_id where m.path=_path
    and (e.status='approved' or e.owner_id=auth.uid() or public.platform_staff()))
$$;
create or replace function public.service_media_can_delete(_path text)
returns boolean language sql stable security definer set search_path=public as $$
  select split_part(_path,'/',1)=auth.uid()::text or public.platform_staff()
$$;
create policy "service media owner upload" on storage.objects for insert to authenticated
  with check(bucket_id='services-media' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "service media approved read" on storage.objects for select to authenticated
  using(bucket_id='services-media' and public.service_media_can_read(name));
create policy "service media owner delete" on storage.objects for delete to authenticated
  using(bucket_id='services-media' and public.service_media_can_delete(name));

alter table public.service_entries enable row level security;
alter table public.community_faqs enable row level security;
alter table public.service_media enable row level security;
alter table public.service_saves enable row level security;
alter table public.service_claims enable row level security;
alter table public.service_reports enable row level security;
alter table public.service_updates enable row level security;
alter table public.service_registrations enable row level security;
alter table public.language_progress enable row level security;
alter table public.service_media_cleanup enable row level security;
revoke all on public.community_faqs,public.service_entries,public.service_media,public.service_saves,public.service_claims,public.service_reports,
  public.service_updates,public.service_registrations,public.language_progress,public.service_media_cleanup from anon,authenticated;
revoke all on function public.service_org_publisher(uuid),public.service_can_manage(uuid),public.service_require_available(text),
  public.service_validate(text,jsonb),public.service_media_can_read(text),public.service_media_can_delete(text) from public,anon,authenticated;
grant execute on function public.service_media_can_read(text),public.service_media_can_delete(text) to authenticated;
grant execute on function public.services_list(text,text,text,text,int),public.services_entry(uuid) to anon,authenticated;
grant execute on function public.services_mine(text),public.services_save_entry(text,uuid,jsonb),public.services_toggle_save(uuid,boolean),
  public.services_saved(text),public.services_attach_media(uuid,text,text,text),public.services_claim(uuid,text),public.services_report(uuid,text),
  public.services_add_update(uuid,text,text),public.services_register(uuid,boolean),public.language_set_progress(uuid,int,boolean),
  public.sahabat_search(text,int),public.services_prepare_account_deletion(),public.services_confirm_cleanup(text[],boolean) to authenticated;
grant execute on function public.services_mod_queue(text,text),public.services_mod_review(uuid,text,text),
  public.services_mod_claim(uuid,boolean,text),public.services_mod_report(uuid,text,text),public.services_mod_issues() to authenticated;
grant execute on function public.admin_services_stats() to authenticated;
