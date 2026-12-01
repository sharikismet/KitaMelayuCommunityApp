-- Kita Melayu Phase 7 — central administration dashboard.
-- Apply once after 0009_community_social.sql. Earlier migrations remain unchanged.

-- ================================================================ 1. schema
create table public.platform_modules (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  name text not null,
  description text not null default '',
  route text,
  status text not null check (status in ('enabled','maintenance','coming_soon')),
  visible boolean not null default true,
  implemented boolean not null default false,
  moderation_route text,
  sort_order int not null default 0,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.platform_modules(key,name,description,route,status,visible,implemented,moderation_route,sort_order) values
('janazah','Janazah announcements','Verified funeral notices and condolences.','/janazah','enabled',true,true,'/janazah/moderation',10),
('events','Events','Organisation-led community events.','/events','enabled',true,true,null,20),
('organisations','Organisations & Associations','Registered community organisations.','/associations','enabled',true,true,'/associations/moderation',30),
('community','Kita Community','Feed, groups, connections and messages.','/community','enabled',true,true,'/community/moderation',40),
('matrimony','Kita Matrimony','Private marriage-oriented introductions.','/matches','enabled',true,true,'/matches/moderation',50),
('roots','Kita Roots','Private genealogy and heritage archives.','/roots','enabled',true,true,'/roots/moderation',60),
('businesses','Business directory','Future community business directory.',null,'coming_soon',true,false,null,100),
('jobs','Jobs & careers','Future opportunities and mentoring module.',null,'coming_soon',true,false,null,110),
('heritage','Cultural heritage','Future community cultural archive.',null,'coming_soon',true,false,null,120),
('language','Sri Lankan Malay language','Future language learning module.',null,'coming_soon',true,false,null,130),
('recipes','Traditional recipes','Future recipes collection.',null,'coming_soon',true,false,null,140),
('sports','Sports & tournaments','Future fixtures, teams and results.',null,'coming_soon',true,false,null,150),
('mosques','Mosque directory','Future mosque directory.',null,'coming_soon',true,false,null,160),
('assistance','Community assistance','Future assistance and fundraising module.',null,'coming_soon',true,false,null,170),
('sahabat','Sahabat knowledge assistant','Future community knowledge assistant.',null,'coming_soon',true,false,null,180)
on conflict(key) do nothing;

create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  description text not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.platform_settings(key,value,description) values
('app_version','"1.0.0"','Read-only application version reported by this migration.'),
('support_contact','""','Public support contact shown to staff.'),
('moderation_notice','""','Internal moderation notice shown in the Administration Centre.'),
('maintenance_notice','""','Message shown when a module is in maintenance.')
on conflict(key) do nothing;

create table public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 140),
  body text not null check (char_length(body) between 3 and 4000),
  kind text not null default 'notice' check (kind in ('notice','maintenance','important')),
  audience text not null default 'members' check (audience in ('members','staff')),
  status text not null default 'draft' check (status in ('draft','scheduled','published','withdrawn')),
  publish_at timestamptz,
  persistent_notification boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index platform_announcements_live_idx on public.platform_announcements(status,publish_at,created_at desc);

create table public.account_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('suspension','restriction')),
  reason text not null check (char_length(reason) between 5 and 1000),
  active boolean not null default true,
  imposed_by uuid references auth.users(id) on delete set null,
  imposed_at timestamptz not null default now(),
  expires_at timestamptz,
  lifted_by uuid references auth.users(id) on delete set null,
  lifted_at timestamptz,
  lift_reason text
);
create unique index account_one_active_restriction on public.account_restrictions(user_id) where active;
create index account_restrictions_history_idx on public.account_restrictions(user_id,imposed_at desc);

-- =============================================================== 2. access helpers
create or replace function public.platform_staff()
returns boolean language sql stable security definer set search_path=public as $$
  select public.has_role('verified_rep') or public.has_role('moderator') or public.has_role('admin')
$$;
create or replace function public.platform_require_staff()
returns void language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null or not public.platform_staff() then raise exception 'Staff access required' using errcode='42501'; end if;
end $$;
create or replace function public.platform_require_admin()
returns void language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null or not public.has_role('admin') then raise exception 'Administrator access required' using errcode='42501'; end if;
end $$;
create or replace function public.platform_account_status(_uid uuid)
returns text language sql stable security definer set search_path=public as $$
  select coalesce((select case kind when 'suspension' then 'suspended' else 'restricted' end
    from public.account_restrictions where user_id=_uid and active and (expires_at is null or expires_at>now())
    order by imposed_at desc limit 1),'active')
$$;
create or replace function public.platform_require_active_account()
returns void language plpgsql stable security definer set search_path=public as $$
declare s text;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  s:=public.platform_account_status(auth.uid());
  if s<>'active' then raise exception 'Your account is %. You can still access privacy, recovery, safety reporting and account deletion.',s using errcode='55000'; end if;
end $$;
create or replace function public.platform_module_status(_module text)
returns text language sql stable security definer set search_path=public as $$
  select coalesce((select status from public.platform_modules where key=_module),'coming_soon')
$$;
create or replace function public.platform_write_guard()
returns trigger language plpgsql security definer set search_path=public as $$
declare module text:=tg_argv[0]; elevated boolean;
begin
  if auth.uid() is null then return new; end if;
  perform public.platform_require_active_account();
  elevated:=public.platform_staff();
  if module in ('conversation','membership') then
    select case when kind='matrimony' then 'matrimony' else 'community' end into module
    from public.conversations where id=new.conversation_id;
  elsif module='conversation_row' then
    module:=case when new.kind='matrimony' then 'matrimony' else 'community' end;
  end if;
  if not elevated and public.platform_module_status(module)<>'enabled' then
    raise exception 'This module is currently unavailable. Your existing records are preserved.' using errcode='55000';
  end if;
  return new;
end $$;

-- Guards member-generated writes, while deliberately leaving safety reports, privacy/settings,
-- blocks and account deletion available. DELETE remains available for privacy/account lifecycle.
do $$
declare x text[]; item text; bits text[];
begin
  foreach item in array array[
    'posts:community','post_comments:community','post_reactions:community','saved_posts:community',
    'community_groups:community','community_group_members:community','member_connections:community',
    'conversations:conversation_row','conversation_members:membership','messages:conversation',
    'match_interests:matrimony','matrimony_family_reps:matrimony','matrimony_saved:matrimony',
    'matrimony_dismissed:matrimony','matrimony_photo_grants:matrimony','matrimony_photos:matrimony',
    'janazah_announcements:janazah','janazah_corrections:janazah','janazah_condolences:janazah',
    'events:events','event_rsvps:events','associations:organisations','association_members:organisations',
    'family_trees:roots','persons:roots','relationships:roots','genealogy_claims:roots',
    'tree_invitations:roots','genealogy_comparisons:roots'
  ] loop
    bits:=string_to_array(item,':');
    if to_regclass('public.'||bits[1]) is not null then
      execute format('drop trigger if exists platform_guard_%I on public.%I',bits[1],bits[1]);
      execute format('create trigger platform_guard_%I before insert or update on public.%I for each row execute function public.platform_write_guard(%L)',bits[1],bits[1],bits[2]);
    end if;
  end loop;
end $$;

-- Global restrictions hide members from live Matrimony participation while allowing them to
-- keep privacy controls and account deletion access.
create or replace function public.matrimony_is_open(_p public.matrimony_profiles)
returns boolean language sql stable security definer set search_path=public as $$
  select _p.status='active' and _p.is_visible and _p.suspended_at is null and _p.consent_at is not null
    and public.matrimony_verified(_p) and public.platform_account_status(_p.user_id)='active'
$$;

-- Final-admin protection also applies to the legacy role function used by existing screens/tests.
create or replace function public.set_user_role(target uuid,_role public.app_role,enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
declare active_admins int;
begin
  perform public.platform_require_admin();
  if target=auth.uid() and _role='admin' and not enabled then raise exception 'Administrators cannot remove their own admin role' using errcode='42501'; end if;
  if _role='member' and not enabled then raise exception 'The base member role cannot be removed' using errcode='22023'; end if;
  if _role='admin' and not enabled then
    select count(*) into active_admins from public.user_roles r where r.role='admin' and r.user_id<>target and public.platform_account_status(r.user_id)='active';
    if active_admins=0 then raise exception 'The final active administrator cannot be removed' using errcode='55000'; end if;
  end if;
  if enabled then insert into public.user_roles(user_id,role,granted_by) values(target,_role,auth.uid()) on conflict do nothing;
  else delete from public.user_roles where user_id=target and role=_role; end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),case when enabled then 'role.granted' else 'role.revoked' end,target::text,jsonb_build_object('role',_role));
end $$;

-- ========================================================= 3. overview/queues
create or replace function public.admin_overview(_from date default null,_to date default null)
returns jsonb language plpgsql stable security definer set search_path=public,auth as $$
declare d1 date:=coalesce(_from,current_date-interval '29 days'); d2 date:=coalesce(_to,current_date); growth jsonb;
begin
  perform public.platform_require_staff();
  if d1>d2 or d2-d1>366 then raise exception 'Choose a date range of 366 days or fewer' using errcode='22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('date',d.day_key,'registrations',coalesce(x.n,0)) order by d.day_key),'[]')
    into growth from generate_series(d1,d2,interval '1 day') d(day_key)
    left join (select created_at::date day_key,count(*) n from public.profiles where created_at::date between d1 and d2 group by 1) x on x.day_key=d.day_key::date;
  return jsonb_build_object(
    'range',jsonb_build_object('from',d1,'to',d2),'growth',growth,
    'stats',jsonb_build_object(
      'members',(select count(*) from public.profiles),
      'verified_accounts',(select count(*) from auth.users where email_confirmed_at is not null),
      'registrations',(select count(*) from public.profiles where created_at::date between d1 and d2),
      'organisations',(select count(*) from public.associations),
      'events',(select count(*) from public.events),
      'janazah',(select count(*) from public.janazah_announcements),
      'matrimony',(select count(*) from public.matrimony_profiles),
      'family_trees',(select count(*) from public.family_trees),
      'community_groups',(select count(*) from public.community_groups),
      'posts',(select count(*) from public.posts where deleted_at is null)),
    'pending',jsonb_build_object(
      'janazah',(select count(*) from public.janazah_announcements where status='pending'),
      'janazah_corrections',(select count(*) from public.janazah_corrections where status='pending'),
      'organisations',(select count(*) from public.associations where status='pending'),
      'event_reports',(select count(*) from public.reports where status='pending' and target_type='event'),
      'matrimony_applications',(select count(*) from public.matrimony_profiles where review_status='pending'),
      'matrimony_verifications',(select count(*) from public.matrimony_verification_requests where status='pending'),
      'matrimony_reports',(select count(*) from public.matrimony_reports where status='pending'),
      'roots_reports',(select count(*) from public.genealogy_reports where status='open'),
      'roots_privacy',(select count(*) from public.genealogy_subject_requests where status='open'),
      'community_reports',(select count(*) from public.community_reports where status='open')),
    'restrictions',(select count(*) from public.account_restrictions where active and (expires_at is null or expires_at>now())));
end $$;

create or replace function public.admin_moderation_summary(_from timestamptz default null,_to timestamptz default null)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
declare lo timestamptz:=coalesce(_from,'-infinity'); hi timestamptz:=coalesce(_to,'infinity');
begin
  perform public.platform_require_staff();
  return query
  select jsonb_build_object('module',v.module,'label',v.label,'count',v.n,'route',v.route,'allowed',v.allowed,'note',v.note)
  from (values
    ('janazah','Janazah submissions',(select count(*) from public.janazah_announcements where status='pending' and created_at between lo and hi),'/janazah/moderation',public.platform_staff(),null),
    ('organisations','Organisation verification',(select count(*) from public.associations where status='pending' and created_at between lo and hi),'/associations/moderation',public.has_role('admin'),null),
    ('events','Event safety reports',(select count(*) from public.reports where status='pending' and target_type='event' and created_at between lo and hi),null,public.is_staff(),'No dedicated event-report review screen is available yet.'),
    ('matrimony','Matrimony applications & safety',(select count(*) from public.matrimony_profiles where review_status='pending' and created_at between lo and hi)+(select count(*) from public.matrimony_reports where status='pending' and created_at between lo and hi)+(select count(*) from public.matrimony_verification_requests where status='pending' and submitted_at between lo and hi),'/matches/moderation',public.is_staff(),null),
    ('roots','Kita Roots reports & privacy',(select count(*) from public.genealogy_reports where status='open' and created_at between lo and hi)+(select count(*) from public.genealogy_subject_requests where status='open' and created_at between lo and hi),'/roots/moderation',public.is_staff(),null),
    ('community','Community reports',(select count(*) from public.community_reports where status='open' and created_at between lo and hi),'/community/moderation',public.is_staff(),null)
  ) v(module,label,n,route,allowed,note) order by v.module;
end $$;

-- ======================================================== 4. member/role admin
create or replace function public.admin_members(_query text default '',_status text default 'all',_role text default 'all',_before timestamptz default null,_limit int default 30)
returns setof jsonb language plpgsql stable security definer set search_path=public,auth as $$
declare term text:='%'||left(regexp_replace(btrim(coalesce(_query,'')),'[%_]','','g'),80)||'%';
begin
  perform public.platform_require_admin();
  return query select jsonb_build_object(
    'id',p.id,'name',p.full_name,'headline',p.headline,'district',case when p.show_district then p.district end,
    'email',u.email,'email_confirmed',u.email_confirmed_at is not null,'created_at',p.created_at,
    'status',public.platform_account_status(p.id),
    'roles',coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id=p.id),'[]'))
  from public.profiles p join auth.users u on u.id=p.id
  where (_query='' or p.full_name ilike term or u.email ilike term)
    and (_before is null or p.created_at<_before)
    and (_status='all' or public.platform_account_status(p.id)=_status)
    and (_role='all' or exists(select 1 from public.user_roles r where r.user_id=p.id and r.role::text=_role))
  order by p.created_at desc,p.id limit least(greatest(coalesce(_limit,30),1),100);
end $$;

create or replace function public.admin_member(_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,auth as $$
declare out jsonb;
begin
  perform public.platform_require_admin();
  select jsonb_build_object('id',p.id,'name',p.full_name,'headline',p.headline,'district',p.district,'email',u.email,
    'email_confirmed',u.email_confirmed_at is not null,'created_at',p.created_at,'updated_at',p.updated_at,
    'status',public.platform_account_status(p.id),
    'roles',coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id=p.id),'[]'),
    'restrictions',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'kind',x.kind,'reason',x.reason,'active',x.active,
      'imposed_at',x.imposed_at,'expires_at',x.expires_at,'lifted_at',x.lifted_at,'lift_reason',x.lift_reason) order by x.imposed_at desc)
      from public.account_restrictions x where x.user_id=p.id),'[]'),
    'history',coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'at',a.created_at,'meta',a.meta) order by a.created_at desc)
      from (select * from public.audit_logs where target=_id::text order by created_at desc limit 50) a),'[]')) into out
  from public.profiles p join auth.users u on u.id=p.id where p.id=_id;
  if out is null then raise exception 'Member not found' using errcode='P0002'; end if;
  return out;
end $$;

create or replace function public.admin_set_role(_target uuid,_role public.app_role,_enabled boolean,_reason text,_confirm text)
returns void language plpgsql security definer set search_path=public as $$
declare reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if char_length(reason)<5 then raise exception 'A documented reason is required' using errcode='22023'; end if;
  if _confirm<>(case when _enabled then 'GRANT' else 'REVOKE' end) then raise exception 'Confirmation did not match' using errcode='22023'; end if;
  perform public.set_user_role(_target,_role,_enabled);
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'admin.role_reason',_target::text,jsonb_build_object('role',_role,'enabled',_enabled,'reason',reason));
end $$;

create or replace function public.admin_restrict_member(_target uuid,_action text,_reason text,_expires timestamptz default null,_confirm text default '')
returns void language plpgsql security definer set search_path=public as $$
declare v_reason text:=btrim(coalesce(_reason,'')); rid uuid; admins int;
begin
  perform public.platform_require_admin();
  if _target=auth.uid() then raise exception 'Another administrator must review your account' using errcode='42501'; end if;
  if char_length(v_reason)<5 then raise exception 'A documented reason is required' using errcode='22023'; end if;
  if _confirm<>upper(_action) then raise exception 'Confirmation did not match' using errcode='22023'; end if;
  if _action in ('suspend','restrict') then
    if exists(select 1 from public.user_roles where user_id=_target and role='admin') then
      select count(*) into admins from public.user_roles r where r.role='admin' and r.user_id<>_target and public.platform_account_status(r.user_id)='active';
      if admins=0 then raise exception 'The final active administrator cannot be restricted' using errcode='55000'; end if;
    end if;
    if exists(select 1 from public.account_restrictions where user_id=_target and active) then raise exception 'This account already has an active restriction' using errcode='55000'; end if;
    insert into public.account_restrictions(user_id,kind,reason,imposed_by,expires_at)
      values(_target,case when _action='suspend' then 'suspension' else 'restriction' end,v_reason,auth.uid(),_expires) returning id into rid;
    perform public.notify_user(_target,'account_restriction',case when _action='suspend' then 'Account suspended' else 'Account restricted' end,
      v_reason,'/account',null);
    insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'account.'||_action,_target::text,jsonb_build_object('reason',v_reason,'expires_at',_expires,'restriction_id',rid));
  elsif _action='reinstate' then
    update public.account_restrictions set active=false,lifted_by=auth.uid(),lifted_at=now(),lift_reason=v_reason where user_id=_target and active returning id into rid;
    if not found then raise exception 'No active restriction' using errcode='P0002'; end if;
    perform public.notify_user(_target,'account_reinstated','Account access restored',v_reason,'/account',null);
    insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'account.reinstated',_target::text,jsonb_build_object('reason',v_reason,'restriction_id',rid));
  else raise exception 'Unknown action' using errcode='22023'; end if;
end $$;

-- =================================================== 5. modules/settings
create or replace function public.platform_modules()
returns setof jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('key',m.key,'name',m.name,'description',m.description,'route',m.route,'status',m.status,
    'visible',m.visible,'implemented',m.implemented,'moderation_route',m.moderation_route,'updated_at',m.updated_at)
  from public.platform_modules m where m.visible or public.has_role('admin') order by m.sort_order,m.name
$$;
create or replace function public.admin_set_module(_key text,_status text,_visible boolean,_reason text,_confirm text)
returns void language plpgsql security definer set search_path=public as $$
declare old public.platform_modules; reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if _status not in ('enabled','maintenance','coming_soon') or char_length(reason)<5 or _confirm<>'UPDATE' then raise exception 'Valid status, reason and confirmation are required' using errcode='22023'; end if;
  select * into old from public.platform_modules where key=_key for update;
  if not found then raise exception 'Module not found' using errcode='P0002'; end if;
  if not old.implemented and _status='enabled' then raise exception 'Future modules cannot be enabled before implementation' using errcode='55000'; end if;
  update public.platform_modules set status=_status,visible=coalesce(_visible,true),updated_by=auth.uid(),updated_at=now() where key=_key;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'module.updated',_key,jsonb_build_object('from',old.status,'to',_status,'visible',_visible,'reason',reason));
end $$;
create or replace function public.admin_settings()
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  return query select jsonb_build_object('key',s.key,'value',s.value,'description',s.description,'updated_at',s.updated_at)
    from public.platform_settings s order by s.key;
end $$;
create or replace function public.admin_set_setting(_key text,_value jsonb,_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if _key not in ('support_contact','moderation_notice','maintenance_notice') then raise exception 'This setting is read-only or managed in the Supabase Dashboard' using errcode='42501'; end if;
  if jsonb_typeof(_value)<>'string' or char_length(_value#>>'{}')>1000 or char_length(reason)<5 then raise exception 'Invalid setting value or reason' using errcode='22023'; end if;
  update public.platform_settings set value=_value,updated_by=auth.uid(),updated_at=now() where key=_key;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'setting.updated',_key,jsonb_build_object('reason',reason));
end $$;

-- Identity documents remain disabled until server-side deletion infrastructure exists.
update public.matrimony_config set value='false'::jsonb,updated_at=now(),updated_by=null where key='document_uploads';
create or replace function public.matrimony_set_document_uploads(_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  if coalesce(_enabled,false) then raise exception 'Document uploads remain disabled until reliable server-side deletion infrastructure is deployed' using errcode='55000'; end if;
  update public.matrimony_config set value='false'::jsonb,updated_at=now(),updated_by=auth.uid() where key='document_uploads';
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'matrimony.document_uploads_confirmed_disabled',null,null);
end $$;

-- ========================================================= 6. announcements
create or replace function public.platform_announcements_active()
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare staff boolean:=public.platform_staff();
begin
  if auth.uid() is null then return; end if;
  return query select jsonb_build_object('id',a.id,'title',a.title,'body',a.body,'kind',a.kind,'published_at',coalesce(a.published_at,a.publish_at))
    from public.platform_announcements a where
      (a.status='published' or (a.status='scheduled' and a.publish_at<=now()))
      and (a.audience='members' or staff) order by coalesce(a.published_at,a.publish_at) desc limit 10;
end $$;
create or replace function public.admin_announcements(_status text default 'all',_before timestamptz default null,_limit int default 50)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  return query select to_jsonb(a) from public.platform_announcements a where (_status='all' or a.status=_status)
    and (_before is null or a.created_at<_before) order by a.created_at desc limit least(greatest(coalesce(_limit,50),1),100);
end $$;
create or replace function public.admin_save_announcement(_id uuid,_data jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; v_title text:=btrim(_data->>'title'); v_body text:=btrim(_data->>'body'); v_kind text:=coalesce(_data->>'kind','notice'); v_audience text:=coalesce(_data->>'audience','members'); at timestamptz;
begin
  perform public.platform_require_admin();
  if char_length(v_title) not between 3 and 140 or char_length(v_body) not between 3 and 4000 or v_kind not in ('notice','maintenance','important') or v_audience not in ('members','staff') then raise exception 'Invalid announcement' using errcode='22023'; end if;
  at:=nullif(_data->>'publish_at','')::timestamptz;
  if _id is null then
    insert into public.platform_announcements(title,body,kind,audience,status,publish_at,persistent_notification,created_by,updated_by)
      values(v_title,v_body,v_kind,v_audience,case when at is not null then 'scheduled' else 'draft' end,at,coalesce((_data->>'persistent_notification')::boolean,false),auth.uid(),auth.uid()) returning id into rid;
  else
    update public.platform_announcements set title=v_title,body=v_body,kind=v_kind,audience=v_audience,publish_at=at,
      persistent_notification=coalesce((_data->>'persistent_notification')::boolean,false),
      status=case when at is not null then 'scheduled' else 'draft' end,updated_by=auth.uid(),updated_at=now()
      where id=_id and status in ('draft','scheduled','withdrawn') returning id into rid;
    if not found then raise exception 'Published announcements must be withdrawn before editing' using errcode='55000'; end if;
  end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),'announcement.saved',rid::text,jsonb_build_object('scheduled_for',at));
  return rid;
end $$;
create or replace function public.admin_publish_announcement(_id uuid,_publish boolean,_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare a public.platform_announcements; reason text:=btrim(coalesce(_reason,''));
begin
  perform public.platform_require_admin();
  if char_length(reason)<5 then raise exception 'A documented reason is required' using errcode='22023'; end if;
  select * into a from public.platform_announcements where id=_id for update;
  if not found then raise exception 'Announcement not found' using errcode='P0002'; end if;
  if _publish then
    update public.platform_announcements set status='published',published_by=auth.uid(),published_at=now(),withdrawn_at=null,updated_at=now() where id=_id;
    if a.persistent_notification then
      insert into public.notifications(user_id,kind,title,body,link)
      select p.id,'platform_announcement',a.title,left(a.body,500),'/' from public.profiles p
      where a.audience='members' or exists(select 1 from public.user_roles r where r.user_id=p.id and r.role in ('verified_rep','moderator','admin'));
    end if;
  else
    update public.platform_announcements set status='withdrawn',withdrawn_at=now(),updated_at=now() where id=_id;
  end if;
  insert into public.audit_logs(actor_id,action,target,meta) values(auth.uid(),case when _publish then 'announcement.published' else 'announcement.withdrawn' end,_id::text,jsonb_build_object('reason',reason));
end $$;
create or replace function public.admin_publish_due_announcements()
returns int language plpgsql security definer set search_path=public as $$
declare a public.platform_announcements; n int:=0;
begin
  perform public.platform_require_admin();
  for a in select * from public.platform_announcements where status='scheduled' and publish_at<=now() for update skip locked loop
    perform public.admin_publish_announcement(a.id,true,'Scheduled publication');
    n:=n+1;
  end loop;
  return n;
end $$;

-- ===================================================== 7. audit and health
create or replace function public.admin_audit(_query text default '',_action text default '',_before timestamptz default null,_limit int default 50)
returns setof jsonb language plpgsql stable security definer set search_path=public as $$
declare term text:='%'||left(regexp_replace(btrim(coalesce(_query,'')),'[%_]','','g'),100)||'%';
begin
  perform public.platform_require_admin();
  return query select jsonb_build_object('id',a.id,'actor_id',a.actor_id,'actor',p.full_name,'action',a.action,'target',a.target,'meta',a.meta,'created_at',a.created_at)
    from public.audit_logs a left join public.profiles p on p.id=a.actor_id
    where (_before is null or a.created_at<_before) and (_action='' or a.action like _action||'%')
      and (_query='' or a.action ilike term or coalesce(a.target,'') ilike term or coalesce(p.full_name,'') ilike term or coalesce(a.meta::text,'') ilike term)
    order by a.created_at desc,a.id desc limit least(greatest(coalesce(_limit,50),1),100);
end $$;
create or replace function public.admin_health()
returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  return jsonb_build_object(
    'database','available',
    'realtime','configured by Supabase; publication membership is not exposed to the browser',
    'scheduled_jobs','No reliable pg_cron diagnostics are available through the application. Event reminders use the existing authenticated fallback.',
    'native_push','not configured',
    'server_media_worker','not configured',
    'matrimony_document_uploads',public.matrimony_documents_enabled(),
    'cleanup',jsonb_build_object(
      'matrimony',(select count(*) from public.matrimony_document_cleanup where confirmed_at is null),
      'genealogy',(select count(*) from public.genealogy_file_cleanup where confirmed_at is null),
      'community',(select count(*) from public.community_file_cleanup where confirmed_at is null)),
    'announcements_due',(select count(*) from public.platform_announcements where status='scheduled' and publish_at<=now()),
    'restrictions_active',(select count(*) from public.account_restrictions where active and (expires_at is null or expires_at>now())));
end $$;

-- ========================================================== 8. RLS/grants
alter table public.platform_modules enable row level security;
alter table public.platform_settings enable row level security;
alter table public.platform_announcements enable row level security;
alter table public.account_restrictions enable row level security;
revoke all on public.platform_modules,public.platform_settings,public.platform_announcements,public.account_restrictions from anon,authenticated;
revoke update,delete on public.audit_logs from anon,authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'platform_staff()','platform_require_staff()','platform_require_admin()','platform_account_status(uuid)',
    'platform_require_active_account()','platform_module_status(text)','platform_write_guard()'
  ] loop execute format('revoke all on function public.%s from public,anon,authenticated',f); end loop;
  foreach f in array array[
    'admin_overview(date,date)','admin_moderation_summary(timestamptz,timestamptz)','admin_members(text,text,text,timestamptz,int)',
    'admin_member(uuid)','admin_set_role(uuid,public.app_role,boolean,text,text)',
    'admin_restrict_member(uuid,text,text,timestamptz,text)','admin_set_module(text,text,boolean,text,text)',
    'admin_settings()','admin_set_setting(text,jsonb,text)','admin_announcements(text,timestamptz,int)',
    'admin_save_announcement(uuid,jsonb)','admin_publish_announcement(uuid,boolean,text)','admin_publish_due_announcements()',
    'admin_audit(text,text,timestamptz,int)','admin_health()'
  ] loop execute format('revoke all on function public.%s from public,anon; grant execute on function public.%s to authenticated',f,f); end loop;
end $$;
grant execute on function public.platform_modules(),public.platform_announcements_active() to anon,authenticated;
