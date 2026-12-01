-- Kita Melayu Phase 6 — community social, groups, connections and messaging.
-- Apply once after 0008_genealogy.sql. Earlier migrations must remain unchanged.

-- ================================================================ 1. schema
alter table public.profiles add column if not exists connection_discoverable boolean not null default true;
alter table public.user_settings add column if not exists community_messages boolean not null default true;

create table public.community_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(name) between 3 and 100),
  category text not null check (category in ('family','alumni','sports','district','interest','activity')),
  description text not null default '' check (char_length(description) <= 2000),
  cover_path text,
  privacy text not null default 'open' check (privacy in ('open','private','invitation')),
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index community_groups_category_idx on public.community_groups(category, created_at desc);

create table public.community_group_members (
  group_id uuid not null references public.community_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','administrator','moderator','member')),
  status text not null default 'active' check (status in ('pending','invited','active','declined')),
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  primary key(group_id,user_id)
);
create index community_group_members_user_idx on public.community_group_members(user_id,status);

create table public.member_connections (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','removed')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> recipient_id)
);
create unique index member_connections_pair_live on public.member_connections
  (least(requester_id,recipient_id),greatest(requester_id,recipient_id))
  where status in ('pending','accepted');
create index member_connections_recipient_idx on public.member_connections(recipient_id,status,created_at desc);

alter table public.posts
  add column if not exists audience text not null default 'members' check (audience in ('members','connections','group')),
  add column if not exists group_id uuid references public.community_groups(id) on delete cascade,
  add column if not exists shared_post_id uuid references public.posts(id) on delete set null,
  add column if not exists announcement boolean not null default false,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add constraint posts_audience_group_check check ((audience='group')=(group_id is not null));
create index posts_feed_idx on public.posts(created_at desc,id);
create index posts_group_idx on public.posts(group_id,created_at desc) where group_id is not null;

create table public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid references public.post_comments(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index post_comments_post_idx on public.post_comments(post_id,created_at,id);

create table public.post_reactions (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','support','celebrate')),
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);
create table public.saved_posts (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

alter table public.conversations drop constraint if exists conversations_kind_check;
alter table public.conversations
  add constraint conversations_kind_check check (kind in ('matrimony','community','community_direct','community_group')),
  add column if not exists group_id uuid references public.community_groups(id) on delete cascade,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists request_status text check (request_status in ('pending','accepted','rejected')),
  add column if not exists title text;
update public.conversations set request_status='accepted' where kind='community' and request_status is null;
alter table public.conversation_members
  add column if not exists role text not null default 'member' check (role in ('owner','administrator','member')),
  add column if not exists muted boolean not null default false,
  add column if not exists accepted_at timestamptz;
alter table public.messages
  add column if not exists attachment_path text,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;
alter table public.messages alter column body drop not null;
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages add constraint messages_content_check
  check ((body is not null and char_length(body) between 1 and 4000) or attachment_path is not null);
create unique index community_direct_pair on public.conversation_members(user_id,conversation_id);

create table public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('post','comment','group','message')),
  target_id uuid not null,
  reason text not null check (char_length(reason) between 5 and 1000),
  snapshot jsonb not null,
  context jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','actioned','dismissed')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now()
);
create index community_reports_status_idx on public.community_reports(status,created_at);

create table public.community_rate_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);
create index community_rate_events_idx on public.community_rate_events(user_id,action,created_at);

create table public.community_file_cleanup (
  id uuid primary key default gen_random_uuid(),
  bucket text not null default 'community-media',
  path text not null unique,
  queued_by uuid references auth.users(id) on delete set null,
  reason text not null,
  attempts int not null default 0,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

-- =============================================================== 2. helpers
create or replace function public.community_uid()
returns uuid language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  return auth.uid();
end $$;

create or replace function public.community_throttle(_action text,_max int,_window interval)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  delete from public.community_rate_events where created_at < now()-interval '31 days';
  if (select count(*) from public.community_rate_events where user_id=uid and action=_action and created_at>now()-_window)>=_max then
    raise exception 'Too many attempts. Please wait and try again.' using errcode='P0001';
  end if;
  insert into public.community_rate_events(user_id,action) values(uid,_action);
end $$;

create or replace function public.community_blocked(_a uuid,_b uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.blocks where (blocker=_a and blocked=_b) or (blocker=_b and blocked=_a))
$$;
create or replace function public.community_connected(_a uuid,_b uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.member_connections where status='accepted'
    and ((requester_id=_a and recipient_id=_b) or (requester_id=_b and recipient_id=_a)))
    and not public.community_blocked(_a,_b)
$$;
create or replace function public.community_group_member(_group uuid,_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.community_group_members where group_id=_group and user_id=_user and status='active')
$$;
create or replace function public.community_group_manager(_group uuid,_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.community_group_members where group_id=_group and user_id=_user and status='active' and role in ('owner','administrator','moderator'))
$$;
create or replace function public.community_group_chat_membership_sync()
returns trigger language plpgsql security definer set search_path=public as $$
declare cid uuid; gid uuid:=coalesce(new.group_id,old.group_id); uid uuid:=coalesce(new.user_id,old.user_id);
begin
  select id into cid from public.conversations where kind='community_group' and group_id=gid;
  if cid is null then return coalesce(new,old); end if;
  if tg_op<>'DELETE' and new.status='active' then
    insert into public.conversation_members(conversation_id,user_id,role,accepted_at)
      values(cid,uid,case when new.role in ('owner','administrator') then 'administrator' else 'member' end,now())
      on conflict(conversation_id,user_id) do update set role=excluded.role,accepted_at=coalesce(conversation_members.accepted_at,now());
  else
    delete from public.conversation_members where conversation_id=cid and user_id=uid;
  end if;
  return coalesce(new,old);
end $$;
create trigger community_group_chat_membership_sync
after insert or update or delete on public.community_group_members
for each row execute function public.community_group_chat_membership_sync();
create or replace function public.community_can_view_post(_post public.posts,_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path=public as $$
  select _user is not null and _post.hidden=false and _post.deleted_at is null
    and not public.community_blocked(_user,_post.author_id)
    and case _post.audience
      when 'members' then true
      when 'connections' then _post.author_id=_user or public.community_connected(_post.author_id,_user)
      when 'group' then public.community_group_member(_post.group_id,_user)
      else false end
$$;
create or replace function public.community_profile(_uid uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',p.id,'name',p.full_name,'headline',p.headline,
    'district',case when p.show_district then p.district end,'avatar_path',p.avatar_path)
  from public.profiles p where p.id=_uid
$$;
create or replace function public.community_can_read_media(_path text,_user uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select
    split_part(_path,'/',1)=_user::text or
    exists(select 1 from public.posts p where p.image_path=_path and public.community_can_view_post(p,_user)) or
    exists(select 1 from public.community_groups g where g.cover_path=_path and
      (g.privacy<>'invitation' or public.community_group_member(g.id,_user))) or
    exists(select 1 from public.messages m join public.conversation_members cm
      on cm.conversation_id=m.conversation_id and cm.user_id=_user where m.attachment_path=_path) or
    (public.is_staff() and exists(select 1 from public.community_reports r where r.status='open'
      and (r.snapshot->>'image_path'=_path or r.snapshot->>'attachment_path'=_path)))
$$;
create or replace function public.community_can_delete_media(_path text,_user uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select split_part(_path,'/',1)=_user::text or exists(
    select 1 from public.community_file_cleanup where path=_path and queued_by=_user and confirmed_at is null)
$$;

-- =============================================================== 3. feed
create or replace function public.community_feed(_before timestamptz default null,_limit int default 20,_group uuid default null,_saved boolean default false)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  return query
  select jsonb_build_object('id',p.id,'body',p.body,'image_path',p.image_path,'audience',p.audience,
    'group_id',p.group_id,'group_name',g.name,'announcement',p.announcement,'shared_post_id',p.shared_post_id,
    'created_at',p.created_at,'edited_at',p.edited_at,'mine',p.author_id=uid,'author',public.community_profile(p.author_id),
    'reaction',(select r.reaction from public.post_reactions r where r.post_id=p.id and r.user_id=uid),
    'reaction_count',(select count(*) from public.post_reactions r where r.post_id=p.id),
    'comment_count',(select count(*) from public.post_comments c where c.post_id=p.id and c.deleted_at is null),
    'saved',exists(select 1 from public.saved_posts s where s.post_id=p.id and s.user_id=uid))
  from public.posts p left join public.community_groups g on g.id=p.group_id
  where public.community_can_view_post(p,uid) and (_before is null or p.created_at<_before)
    and (_group is null or p.group_id=_group) and (not _saved or exists(select 1 from public.saved_posts s where s.post_id=p.id and s.user_id=uid))
  order by p.announcement desc,p.created_at desc,p.id desc limit least(greatest(coalesce(_limit,20),1),50);
end $$;

create or replace function public.community_create_post(_body text,_audience text default 'members',_group uuid default null,_image_path text default null,_shared uuid default null,_announcement boolean default false)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); body text:=btrim(coalesce(_body,'')); rid uuid;
begin
  perform public.community_throttle('post',10,interval '1 hour');
  if char_length(body) not between 1 and 5000 then raise exception 'Posts must be between 1 and 5,000 characters' using errcode='22023'; end if;
  if _audience not in ('members','connections','group') or ((_audience='group')<> (_group is not null)) then raise exception 'Invalid audience' using errcode='22023'; end if;
  if _group is not null and not public.community_group_member(_group,uid) then raise exception 'You are not a member of this group' using errcode='42501'; end if;
  if _announcement and not public.community_group_manager(_group,uid) then raise exception 'Only group managers can publish announcements' using errcode='42501'; end if;
  if _image_path is not null and split_part(_image_path,'/',1)<>uid::text then raise exception 'Invalid media path' using errcode='42501'; end if;
  if _shared is not null and not exists(select 1 from public.posts p where p.id=_shared and public.community_can_view_post(p,uid)) then raise exception 'Post not available' using errcode='P0002'; end if;
  insert into public.posts(author_id,body,image_path,audience,group_id,shared_post_id,announcement)
    values(uid,body,_image_path,_audience,_group,_shared,coalesce(_announcement,false)) returning id into rid;
  return rid;
end $$;
create or replace function public.community_edit_post(_id uuid,_body text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.posts set body=btrim(_body),edited_at=now() where id=_id and author_id=public.community_uid() and deleted_at is null and char_length(btrim(_body)) between 1 and 5000;
  if not found then raise exception 'Post not found or invalid' using errcode='P0002'; end if;
end $$;
create or replace function public.community_delete_post(_id uuid)
returns text language plpgsql security definer set search_path=public as $$
declare path text;
begin
  update public.posts set body='Deleted post',deleted_at=now() where id=_id and author_id=public.community_uid() and deleted_at is null returning image_path into path;
  if not found then raise exception 'Post not found' using errcode='P0002'; end if;
  if path is not null then insert into public.community_file_cleanup(path,queued_by,reason) values(path,auth.uid(),'post_deleted') on conflict do nothing; end if;
  return path;
end $$;
create or replace function public.community_react(_post uuid,_reaction text default 'like')
returns void language plpgsql security definer set search_path=public as $$
declare p public.posts; uid uuid:=public.community_uid();
begin
  perform public.community_throttle('reaction',60,interval '1 hour');
  select * into p from public.posts where id=_post;
  if not found or not public.community_can_view_post(p,uid) then raise exception 'Post not found' using errcode='P0002'; end if;
  if _reaction is null then delete from public.post_reactions where post_id=_post and user_id=uid;
  elsif _reaction in ('like','love','support','celebrate') then
    insert into public.post_reactions(post_id,user_id,reaction) values(_post,uid,_reaction)
      on conflict(post_id,user_id) do update set reaction=excluded.reaction,created_at=now();
    if p.author_id<>uid then perform public.notify_user(p.author_id,'community_reaction','Someone reacted to your post',null,'/community/posts/'||_post,null); end if;
  else raise exception 'Invalid reaction' using errcode='22023'; end if;
end $$;
create or replace function public.community_save_post(_post uuid,_saved boolean)
returns void language plpgsql security definer set search_path=public as $$
declare p public.posts; uid uuid:=public.community_uid();
begin
  select * into p from public.posts where id=_post;
  if not found or not public.community_can_view_post(p,uid) then raise exception 'Post not found' using errcode='P0002'; end if;
  if _saved then insert into public.saved_posts values(_post,uid,now()) on conflict do nothing; else delete from public.saved_posts where post_id=_post and user_id=uid; end if;
end $$;
create or replace function public.community_add_comment(_post uuid,_body text,_parent uuid default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare p public.posts; uid uuid:=public.community_uid(); rid uuid;
begin
  perform public.community_throttle('comment',30,interval '1 hour');
  select * into p from public.posts where id=_post;
  if not found or not public.community_can_view_post(p,uid) then raise exception 'Post not found' using errcode='P0002'; end if;
  if char_length(btrim(_body)) not between 1 and 2000 then raise exception 'Comments must be between 1 and 2,000 characters' using errcode='22023'; end if;
  if _parent is not null and not exists(select 1 from public.post_comments where id=_parent and post_id=_post and deleted_at is null) then raise exception 'Reply not found' using errcode='P0002'; end if;
  insert into public.post_comments(post_id,author_id,parent_id,body) values(_post,uid,_parent,btrim(_body)) returning id into rid;
  if p.author_id<>uid then perform public.notify_user(p.author_id,'community_comment','New comment on your post',left(btrim(_body),120),'/community/posts/'||_post,null); end if;
  return rid;
end $$;
create or replace function public.community_comments(_post uuid,_before timestamptz default null,_limit int default 50)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare p public.posts; uid uuid:=public.community_uid();
begin
  select * into p from public.posts where id=_post;
  if not found or not public.community_can_view_post(p,uid) then raise exception 'Post not found' using errcode='P0002'; end if;
  return query select jsonb_build_object('id',c.id,'parent_id',c.parent_id,'body',case when c.deleted_at is null then c.body else 'Deleted comment' end,
    'mine',c.author_id=uid,'author',public.community_profile(c.author_id),'edited_at',c.edited_at,'created_at',c.created_at)
    from public.post_comments c where c.post_id=_post and (_before is null or c.created_at<_before)
    order by c.created_at,c.id limit least(greatest(coalesce(_limit,50),1),100);
end $$;
create or replace function public.community_edit_comment(_id uuid,_body text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.post_comments set body=btrim(_body),edited_at=now() where id=_id and author_id=public.community_uid() and deleted_at is null and char_length(btrim(_body)) between 1 and 2000;
  if not found then raise exception 'Comment not found or invalid' using errcode='P0002'; end if;
end $$;
create or replace function public.community_delete_comment(_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.post_comments set body='Deleted comment',deleted_at=now() where id=_id and author_id=public.community_uid() and deleted_at is null;
  if not found then raise exception 'Comment not found' using errcode='P0002'; end if;
end $$;

-- ============================================================= 4. groups
create or replace function public.community_groups(_mine boolean default false)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  return query select jsonb_build_object('id',g.id,'name',g.name,'category',g.category,'description',g.description,'cover_path',g.cover_path,
    'privacy',g.privacy,'owner_id',g.owner_id,'members',(select count(*) from public.community_group_members gm where gm.group_id=g.id and gm.status='active'),
    'my_role',(select gm.role from public.community_group_members gm where gm.group_id=g.id and gm.user_id=uid and gm.status='active'),
    'my_status',(select gm.status from public.community_group_members gm where gm.group_id=g.id and gm.user_id=uid))
  from public.community_groups g where g.status='active' and
    (not _mine and (g.privacy<>'invitation' or public.community_group_member(g.id,uid) or exists(select 1 from public.community_group_members gm where gm.group_id=g.id and gm.user_id=uid and gm.status='invited'))
     or _mine and exists(select 1 from public.community_group_members gm where gm.group_id=g.id and gm.user_id=uid and gm.status in ('active','pending','invited')))
  order by g.created_at desc;
end $$;
create or replace function public.community_create_group(_name text,_category text,_description text,_privacy text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); rid uuid;
begin
  perform public.community_throttle('group_create',3,interval '30 days');
  insert into public.community_groups(owner_id,name,category,description,privacy)
    values(uid,btrim(_name),_category,btrim(coalesce(_description,'')),_privacy) returning id into rid;
  insert into public.community_group_members(group_id,user_id,role,status,joined_at) values(rid,uid,'owner','active',now());
  return rid;
end $$;
create or replace function public.community_update_group(_id uuid,_description text,_privacy text,_cover text default null)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  if not exists(select 1 from public.community_group_members where group_id=_id and user_id=uid and status='active' and role in ('owner','administrator')) then raise exception 'Not authorised' using errcode='42501'; end if;
  if _privacy not in ('open','private','invitation') or char_length(coalesce(_description,''))>2000 then raise exception 'Invalid group details' using errcode='22023'; end if;
  if _cover is not null and split_part(_cover,'/',1)<>uid::text then raise exception 'Invalid media path' using errcode='42501'; end if;
  update public.community_groups set description=btrim(coalesce(_description,'')),privacy=_privacy,cover_path=coalesce(_cover,cover_path),updated_at=now() where id=_id;
end $$;
create or replace function public.community_group(_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); g public.community_groups;
begin
  select * into g from public.community_groups where id=_id and status='active';
  if not found or (g.privacy='invitation' and not public.community_group_member(_id,uid) and not exists(select 1 from public.community_group_members where group_id=_id and user_id=uid and status='invited')) then raise exception 'Group not found' using errcode='P0002'; end if;
  return jsonb_build_object('id',g.id,'name',g.name,'category',g.category,'description',g.description,'cover_path',g.cover_path,'privacy',g.privacy,
    'owner_id',g.owner_id,'my_role',(select role from public.community_group_members where group_id=_id and user_id=uid and status='active'),
    'my_status',(select status from public.community_group_members where group_id=_id and user_id=uid),
    'members',(select count(*) from public.community_group_members where group_id=_id and status='active'),
    'requests',case when public.community_group_manager(_id,uid) then (select count(*) from public.community_group_members where group_id=_id and status='pending') else 0 end);
end $$;
create or replace function public.community_join_group(_id uuid)
returns text language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); g public.community_groups; s text;
begin
  select * into g from public.community_groups where id=_id and status='active';
  if not found or g.privacy='invitation' then raise exception 'This group requires an invitation' using errcode='42501'; end if;
  s:=case when g.privacy='open' then 'active' else 'pending' end;
  insert into public.community_group_members(group_id,user_id,status,joined_at) values(_id,uid,s,case when s='active' then now() end)
    on conflict(group_id,user_id) do update set status=excluded.status,joined_at=excluded.joined_at where community_group_members.status in ('declined');
  if s='pending' then
    insert into public.notifications(user_id,kind,title,body,link)
      select user_id,'group_membership','New group membership request',null,'/groups/'||_id||'/manage' from public.community_group_members
      where group_id=_id and status='active' and role in ('owner','administrator');
  end if;
  return s;
end $$;
create or replace function public.community_group_members(_id uuid)
returns setof jsonb language plpgsql security definer set search_path=public as $$
begin
  if not public.community_group_member(_id,public.community_uid()) then raise exception 'Group not found' using errcode='P0002'; end if;
  return query select public.community_profile(m.user_id)||jsonb_build_object('role',m.role,'status',m.status,'joined_at',m.joined_at)
    from public.community_group_members m where m.group_id=_id and (m.status='active' or public.community_group_manager(_id,auth.uid())) order by m.role,m.created_at;
end $$;
create or replace function public.community_invite_group(_id uuid,_user uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.community_group_manager(_id,public.community_uid()) then raise exception 'Not authorised' using errcode='42501'; end if;
  if public.community_blocked(auth.uid(),_user) then raise exception 'Member not available' using errcode='P0002'; end if;
  insert into public.community_group_members(group_id,user_id,status,invited_by) values(_id,_user,'invited',auth.uid())
    on conflict(group_id,user_id) do update set status='invited',invited_by=auth.uid() where community_group_members.status in ('declined');
  perform public.notify_user(_user,'group_invitation','Group invitation',(select name from public.community_groups where id=_id),'/groups/'||_id,null);
end $$;
create or replace function public.community_respond_group(_id uuid,_accept boolean)
returns void language plpgsql security definer set search_path=public as $$
declare manager uuid; member uuid; s text;
begin
  if exists(select 1 from public.community_group_members where group_id=_id and user_id=public.community_uid() and status='invited') then
    update public.community_group_members set status=case when _accept then 'active' else 'declined' end,joined_at=case when _accept then now() end where group_id=_id and user_id=auth.uid();
  elsif public.community_group_manager(_id,auth.uid()) then
    select user_id into member from public.community_group_members where group_id=_id and status='pending' order by created_at limit 1;
    if member is null then raise exception 'No pending request' using errcode='P0002'; end if;
    update public.community_group_members set status=case when _accept then 'active' else 'declined' end,joined_at=case when _accept then now() end where group_id=_id and user_id=member;
    perform public.notify_user(member,'group_membership',case when _accept then 'Membership approved' else 'Membership request declined' end,(select name from public.community_groups where id=_id),'/groups/'||_id,null);
  else raise exception 'Not authorised' using errcode='42501'; end if;
end $$;
create or replace function public.community_review_group_member(_id uuid,_user uuid,_accept boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.community_group_manager(_id,public.community_uid()) then raise exception 'Not authorised' using errcode='42501'; end if;
  update public.community_group_members set status=case when _accept then 'active' else 'declined' end,
    joined_at=case when _accept then now() end where group_id=_id and user_id=_user and status='pending';
  if not found then raise exception 'Request not found' using errcode='P0002'; end if;
  perform public.notify_user(_user,'group_membership',case when _accept then 'Membership approved' else 'Membership request declined' end,
    (select name from public.community_groups where id=_id),'/groups/'||_id,null);
end $$;
create or replace function public.community_set_group_role(_id uuid,_user uuid,_role text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.community_group_members where group_id=_id and user_id=auth.uid() and status='active' and role in ('owner','administrator')) then raise exception 'Not authorised' using errcode='42501'; end if;
  if _user=(select owner_id from public.community_groups where id=_id) or _role not in ('administrator','moderator','member') then raise exception 'Invalid role change' using errcode='22023'; end if;
  update public.community_group_members set role=_role where group_id=_id and user_id=_user and status='active';
  if not found then raise exception 'Member not found' using errcode='P0002'; end if;
end $$;
create or replace function public.community_leave_group(_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if exists(select 1 from public.community_groups where id=_id and owner_id=public.community_uid()) then raise exception 'Transfer ownership or delete the group before leaving' using errcode='55000'; end if;
  delete from public.community_group_members where group_id=_id and user_id=auth.uid();
end $$;
create or replace function public.community_transfer_group(_id uuid,_to uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  if not exists(select 1 from public.community_groups where id=_id and owner_id=uid) or not public.community_group_member(_id,_to) then raise exception 'Transfer not allowed' using errcode='42501'; end if;
  update public.community_groups set owner_id=_to,updated_at=now() where id=_id;
  update public.community_group_members set role=case when user_id=_to then 'owner' when user_id=uid then 'administrator' else role end where group_id=_id and user_id in (uid,_to);
end $$;
create or replace function public.community_delete_group(_id uuid,_confirm text)
returns text[] language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); paths text[];
begin
  if not exists(select 1 from public.community_groups where id=_id and owner_id=uid) or _confirm<>'DELETE' then raise exception 'Deletion not authorised' using errcode='42501'; end if;
  select coalesce(array_agg(path),'{}') into paths from (
    select cover_path path from public.community_groups where id=_id and cover_path is not null union all
    select image_path from public.posts where group_id=_id and image_path is not null union all
    select m.attachment_path from public.messages m join public.conversations c on c.id=m.conversation_id where c.group_id=_id and m.attachment_path is not null) x;
  insert into public.community_file_cleanup(path,queued_by,reason) select unnest(paths),uid,'group_deleted' on conflict do nothing;
  delete from public.community_groups where id=_id;
  return paths;
end $$;

-- ======================================================== 5. member connections
create or replace function public.community_discover_members(_q text default '',_limit int default 30,_offset int default 0)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); term text:='%'||left(regexp_replace(btrim(coalesce(_q,'')),'[%_]','','g'),60)||'%';
begin
  perform public.community_throttle('member_discovery',120,interval '1 hour');
  return query select public.community_profile(p.id)||jsonb_build_object('connected',public.community_connected(uid,p.id),
    'request_status',(select c.status from public.member_connections c where c.status='pending' and ((c.requester_id=uid and c.recipient_id=p.id) or (c.requester_id=p.id and c.recipient_id=uid)) limit 1))
    from public.profiles p where p.id<>uid and p.is_public and p.connection_discoverable and not public.community_blocked(uid,p.id)
      and (p.full_name ilike term or coalesce(p.headline,'') ilike term or coalesce(p.district,'') ilike term)
    order by p.full_name limit least(greatest(coalesce(_limit,30),1),50) offset least(greatest(coalesce(_offset,0),0),500);
end $$;
create or replace function public.community_member(_user uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); p public.profiles;
begin
  select * into p from public.profiles where id=_user and (id=uid or is_public) and not public.community_blocked(uid,id);
  if not found then raise exception 'Member not found' using errcode='P0002'; end if;
  return public.community_profile(p.id)||jsonb_build_object('bio',p.bio,'connected',public.community_connected(uid,p.id));
end $$;
create or replace function public.community_connections()
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  return query select jsonb_build_object('id',c.id,'status',c.status,'direction',case when c.requester_id=uid then 'outgoing' else 'incoming' end,
    'created_at',c.created_at,'profile',public.community_profile(case when c.requester_id=uid then c.recipient_id else c.requester_id end))
    from public.member_connections c where uid in (c.requester_id,c.recipient_id) and c.status in ('pending','accepted')
      and not public.community_blocked(c.requester_id,c.recipient_id) order by c.created_at desc;
end $$;
create or replace function public.community_request_connection(_user uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); rid uuid;
begin
  perform public.community_throttle('connection',20,interval '1 day');
  if uid=_user or public.community_blocked(uid,_user) or not exists(select 1 from public.profiles where id=_user and is_public and connection_discoverable) then raise exception 'Member not available' using errcode='P0002'; end if;
  insert into public.member_connections(requester_id,recipient_id) values(uid,_user) returning id into rid;
  perform public.notify_user(_user,'connection_request','New connection request',(select full_name from public.profiles where id=uid),'/connections',null);
  return rid;
exception when unique_violation then raise exception 'A connection or request already exists' using errcode='55000';
end $$;
create or replace function public.community_respond_connection(_id uuid,_accept boolean)
returns void language plpgsql security definer set search_path=public as $$
declare c public.member_connections;
begin
  update public.member_connections set status=case when _accept then 'accepted' else 'rejected' end,responded_at=now()
    where id=_id and recipient_id=public.community_uid() and status='pending' returning * into c;
  if not found then raise exception 'Request not found' using errcode='P0002'; end if;
  if _accept then perform public.notify_user(c.requester_id,'connection_accepted','Connection request accepted',(select full_name from public.profiles where id=auth.uid()),'/connections',null); end if;
end $$;
create or replace function public.community_remove_connection(_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.member_connections set status='removed',responded_at=now() where id=_id and public.community_uid() in (requester_id,recipient_id) and status in ('pending','accepted');
  if not found then raise exception 'Connection not found' using errcode='P0002'; end if;
end $$;
create or replace function public.community_block(_user uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  if uid=_user then raise exception 'You cannot block yourself' using errcode='22023'; end if;
  insert into public.blocks(blocker,blocked) values(uid,_user) on conflict do nothing;
  update public.member_connections set status='removed',responded_at=now() where status in ('pending','accepted') and ((requester_id=uid and recipient_id=_user) or (requester_id=_user and recipient_id=uid));
  update public.conversations c set closed_at=coalesce(closed_at,now()) where c.kind in ('community','community_direct')
    and exists(select 1 from public.conversation_members a join public.conversation_members b on b.conversation_id=a.conversation_id
      where a.conversation_id=c.id and a.user_id=uid and b.user_id=_user);
end $$;

-- ==================================================== 6. community messages
create or replace function public.community_conversation_check(_cid uuid,_send boolean)
returns public.conversations language plpgsql stable security definer set search_path=public as $$
declare c public.conversations; uid uuid:=public.community_uid(); other uuid;
begin
  select * into c from public.conversations where id=_cid and kind in ('community','community_direct','community_group')
    and exists(select 1 from public.conversation_members where conversation_id=_cid and user_id=uid);
  if not found then raise exception 'Conversation not found' using errcode='P0002'; end if;
  if c.kind in ('community','community_direct') then
    select user_id into other from public.conversation_members where conversation_id=_cid and user_id<>uid limit 1;
    if public.community_blocked(uid,other) then raise exception 'Conversation not found' using errcode='P0002'; end if;
    if _send and (c.request_status<>'accepted' or c.closed_at is not null) then raise exception 'This message request has not been accepted' using errcode='55000'; end if;
  else
    if not public.community_group_member(c.group_id,uid) then raise exception 'Conversation not found' using errcode='P0002'; end if;
    if _send and c.closed_at is not null then raise exception 'Conversation is closed' using errcode='55000'; end if;
  end if;
  return c;
end $$;
create or replace function public.community_start_message(_user uuid,_body text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); cid uuid; accepted boolean;
begin
  perform public.community_throttle('message_request',10,interval '1 day');
  if uid=_user or public.community_blocked(uid,_user) or not exists(select 1 from public.profiles where id=_user and is_public) then raise exception 'Member not available' using errcode='P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(uid,_user)::text||greatest(uid,_user)::text,9009));
  accepted:=public.community_connected(uid,_user);
  select c.id into cid from public.conversations c join public.conversation_members a on a.conversation_id=c.id and a.user_id=uid
    join public.conversation_members b on b.conversation_id=c.id and b.user_id=_user where c.kind in ('community','community_direct') limit 1;
  if cid is null then
    insert into public.conversations(kind,created_by,request_status) values('community_direct',uid,case when accepted then 'accepted' else 'pending' end) returning id into cid;
    insert into public.conversation_members(conversation_id,user_id,accepted_at) values(cid,uid,now()),(cid,_user,case when accepted then now() end);
  end if;
  if btrim(coalesce(_body,''))<>'' then
    if not accepted and exists(select 1 from public.messages where conversation_id=cid) then raise exception 'Wait for this member to accept your request' using errcode='55000'; end if;
    insert into public.messages(conversation_id,sender_id,body) values(cid,uid,left(btrim(_body),2000));
  end if;
  insert into public.message_events(user_id,conversation_id) values(_user,cid);
  perform public.notify_user(_user,'community_message',case when accepted then 'New message' else 'New message request' end,null,'/messages/community/'||cid,null);
  return cid;
end $$;
create or replace function public.community_respond_message(_cid uuid,_accept boolean)
returns void language plpgsql security definer set search_path=public as $$
declare c public.conversations; sender uuid;
begin
  select * into c from public.conversations where id=_cid and kind in ('community','community_direct') and request_status='pending';
  if not found or c.created_by=public.community_uid() or not exists(select 1 from public.conversation_members where conversation_id=_cid and user_id=auth.uid()) then raise exception 'Request not found' using errcode='P0002'; end if;
  update public.conversations set request_status=case when _accept then 'accepted' else 'rejected' end,closed_at=case when _accept then null else now() end where id=_cid;
  update public.conversation_members set accepted_at=case when _accept then now() end where conversation_id=_cid and user_id=auth.uid();
  if _accept then perform public.notify_user(c.created_by,'community_message','Message request accepted',null,'/messages/community/'||_cid,null); end if;
end $$;
create or replace function public.community_group_conversation(_group uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); cid uuid;
begin
  if not public.community_group_member(_group,uid) then raise exception 'Group not found' using errcode='P0002'; end if;
  select id into cid from public.conversations where kind='community_group' and group_id=_group;
  if cid is null then
    insert into public.conversations(kind,group_id,created_by,request_status,title)
      select 'community_group',id,uid,'accepted',name from public.community_groups where id=_group returning id into cid;
    insert into public.conversation_members(conversation_id,user_id,role,accepted_at)
      select cid,user_id,case when role in ('owner','administrator') then 'administrator' else 'member' end,now()
      from public.community_group_members where group_id=_group and status='active';
  else
    insert into public.conversation_members(conversation_id,user_id,accepted_at) values(cid,uid,now()) on conflict do nothing;
  end if;
  return cid;
end $$;
create or replace function public.community_conversations()
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  return query select jsonb_build_object('id',c.id,'kind',c.kind,'status',c.request_status,'title',coalesce(c.title,p.full_name),
    'avatar_path',p.avatar_path,'group_id',c.group_id,'muted',cm.muted,'created_by_me',c.created_by=uid,
    'last_message',(select case when m.attachment_path is not null and coalesce(m.body,'')='' then 'Photo' else left(m.body,90) end from public.messages m where m.conversation_id=c.id and m.deleted_at is null order by m.created_at desc limit 1),
    'last_at',coalesce((select max(m.created_at) from public.messages m where m.conversation_id=c.id),c.created_at),
    'unread',(select count(*) from public.messages m where m.conversation_id=c.id and m.sender_id<>uid and m.created_at>coalesce(cm.last_read_at,'-infinity')))
  from public.conversation_members cm join public.conversations c on c.id=cm.conversation_id
  left join public.conversation_members other on other.conversation_id=c.id and other.user_id<>uid and c.kind in ('community','community_direct')
  left join public.profiles p on p.id=other.user_id
  where cm.user_id=uid and c.kind in ('community','community_direct','community_group')
    and (c.kind='community_group' or not public.community_blocked(uid,other.user_id)) and c.request_status<>'rejected'
  order by coalesce((select max(m.created_at) from public.messages m where m.conversation_id=c.id),c.created_at) desc;
end $$;
create or replace function public.community_conversation(_cid uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.conversations:=public.community_conversation_check(_cid,false); uid uuid:=auth.uid(); other uuid;
begin
  select user_id into other from public.conversation_members where conversation_id=_cid and user_id<>uid limit 1;
  return jsonb_build_object('id',c.id,'kind',c.kind,'title',case when c.kind='community_group' then c.title else (select full_name from public.profiles where id=other) end,
    'profile',case when c.kind<>'community_group' then public.community_profile(other) end,'group_id',c.group_id,'status',c.request_status,
    'created_by_me',c.created_by=uid,'can_send',c.closed_at is null and c.request_status='accepted',
    'muted',(select muted from public.conversation_members where conversation_id=_cid and user_id=uid),
    'their_last_read_at',case when coalesce((select read_receipts from public.user_settings where user_id=uid),false)
      and coalesce((select read_receipts from public.user_settings where user_id=other),false)
      then (select last_read_at from public.conversation_members where conversation_id=_cid and user_id=other) end);
end $$;
create or replace function public.community_messages(_cid uuid,_before timestamptz default null,_limit int default 50)
returns setof jsonb language plpgsql security definer set search_path=public as $$
begin
  perform public.community_conversation_check(_cid,false);
  return query select jsonb_build_object('id',m.id,'mine',m.sender_id=auth.uid(),'sender',public.community_profile(m.sender_id),
    'body',case when m.deleted_at is null then m.body else 'Deleted message' end,'attachment_path',case when m.deleted_at is null then m.attachment_path end,
    'edited_at',m.edited_at,'created_at',m.created_at) from (
      select * from public.messages where conversation_id=_cid and (_before is null or created_at<_before)
      order by created_at desc limit least(greatest(coalesce(_limit,50),1),100)) m order by m.created_at;
end $$;
create or replace function public.community_send_message(_cid uuid,_body text default null,_attachment text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare c public.conversations:=public.community_conversation_check(_cid,true); uid uuid:=auth.uid(); mid uuid; member uuid;
begin
  perform public.community_throttle('message',40,interval '1 minute');
  if coalesce(char_length(btrim(_body)),0)=0 and _attachment is null then raise exception 'Write a message or attach a photo' using errcode='22023'; end if;
  if char_length(coalesce(_body,''))>2000 then raise exception 'Messages must be 2,000 characters or fewer' using errcode='22023'; end if;
  if _attachment is not null and split_part(_attachment,'/',1)<>uid::text then raise exception 'Invalid media path' using errcode='42501'; end if;
  insert into public.messages(conversation_id,sender_id,body,attachment_path) values(_cid,uid,nullif(btrim(_body),''),_attachment) returning id into mid;
  update public.conversation_members set last_read_at=now() where conversation_id=_cid and user_id=uid;
  for member in select user_id from public.conversation_members where conversation_id=_cid and user_id<>uid and not muted loop
    insert into public.message_events(user_id,conversation_id) values(member,_cid);
    if not exists(select 1 from public.notifications where user_id=member and kind='community_message' and link='/messages/community/'||_cid and read_at is null) then
      perform public.notify_user(member,'community_message','New community message',null,'/messages/community/'||_cid,null);
    end if;
  end loop;
  return mid;
end $$;
create or replace function public.community_mark_read(_cid uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.community_conversation_check(_cid,false);
  update public.conversation_members set last_read_at=now() where conversation_id=_cid and user_id=auth.uid();
  update public.notifications set read_at=now() where user_id=auth.uid() and link='/messages/community/'||_cid and read_at is null;
end $$;
create or replace function public.community_mute(_cid uuid,_muted boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.community_conversation_check(_cid,false);
  update public.conversation_members set muted=coalesce(_muted,false) where conversation_id=_cid and user_id=auth.uid();
end $$;
create or replace function public.community_unread_total()
returns int language sql stable security definer set search_path=public as $$
  select count(*)::int from public.conversation_members cm join public.conversations c on c.id=cm.conversation_id
    join public.messages m on m.conversation_id=c.id and m.sender_id<>auth.uid() and m.created_at>coalesce(cm.last_read_at,'-infinity')
  where cm.user_id=auth.uid() and c.kind in ('community','community_direct','community_group')
$$;

-- ===================================================== 7. reports/moderation
create or replace function public.community_report(_type text,_id uuid,_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); snap jsonb; ctx jsonb:='{}'; rid uuid;
begin
  perform public.community_throttle('report',10,interval '1 day');
  if _type='post' then select jsonb_build_object('id',p.id,'body',p.body,'image_path',p.image_path,'author_id',p.author_id) into snap from public.posts p where p.id=_id and public.community_can_view_post(p,uid);
  elsif _type='comment' then select jsonb_build_object('id',c.id,'body',c.body,'author_id',c.author_id,'post_id',c.post_id) into snap from public.post_comments c join public.posts p on p.id=c.post_id where c.id=_id and public.community_can_view_post(p,uid);
  elsif _type='group' then select jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'cover_path',g.cover_path,'owner_id',g.owner_id) into snap from public.community_groups g where g.id=_id;
  elsif _type='message' then
    select jsonb_build_object('id',m.id,'body',m.body,'attachment_path',m.attachment_path,'sender_id',m.sender_id,'conversation_id',m.conversation_id),
      jsonb_build_object('conversation_kind',c.kind,'group_id',c.group_id) into snap,ctx
    from public.messages m join public.conversations c on c.id=m.conversation_id join public.conversation_members cm on cm.conversation_id=c.id and cm.user_id=uid where m.id=_id;
  else raise exception 'Invalid report type' using errcode='22023'; end if;
  if snap is null then raise exception 'Content not found' using errcode='P0002'; end if;
  insert into public.community_reports(reporter_id,target_type,target_id,reason,snapshot,context)
    values(uid,_type,_id,btrim(_reason),snap,ctx) returning id into rid;
  return rid;
end $$;
create or replace function public.community_mod_reports(_status text default 'open')
returns setof jsonb language plpgsql security definer set search_path=public as $$
begin
  if not public.is_staff() then raise exception 'Moderator access required' using errcode='42501'; end if;
  return query select jsonb_build_object('id',r.id,'type',r.target_type,'reason',r.reason,'snapshot',r.snapshot,'context',r.context,'status',r.status,'created_at',r.created_at)
    from public.community_reports r where r.status=_status order by r.created_at limit 200;
end $$;
create or replace function public.community_mod_resolve(_id uuid,_action text,_note text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_staff() then raise exception 'Moderator access required' using errcode='42501'; end if;
  if _action not in ('actioned','dismissed') or char_length(btrim(_note))<3 then raise exception 'Choose an action and add a note' using errcode='22023'; end if;
  update public.community_reports set status=_action,resolution_note=btrim(_note),reviewed_by=auth.uid(),reviewed_at=now() where id=_id and status='open';
  if not found then raise exception 'Report not found' using errcode='P0002'; end if;
end $$;

-- ======================================================== 8. lifecycle
create or replace function public.community_post_count()
returns int language sql stable security definer set search_path=public as $$
  select count(*)::int from public.posts where author_id=auth.uid() and deleted_at is null
$$;
create or replace function public.account_deletion_check()
returns text language sql stable security definer set search_path=public as $$
  select case
    when exists (select 1 from public.associations a where a.owner_id=auth.uid() and (
      exists(select 1 from public.association_members m where m.association_id=a.id and m.user_id<>auth.uid() and m.status='active')
      or exists(select 1 from public.events e where e.association_id=a.id and e.status in ('pending','approved'))))
      then 'You own an organisation with members or active events. Transfer ownership before deleting your account.'
    when exists(select 1 from public.family_trees t where t.owner_id=auth.uid() and exists(select 1 from public.tree_collaborators c where c.tree_id=t.id))
      then 'You own a family tree shared with collaborators. Transfer its ownership or delete that tree in Kita Roots before deleting your account.'
    when exists(select 1 from public.community_groups g where g.owner_id=auth.uid() and exists(select 1 from public.community_group_members m where m.group_id=g.id and m.user_id<>auth.uid() and m.status='active'))
      then 'You own a community group with members. Transfer ownership or delete that group before deleting your account.'
  end
$$;
create or replace function public.community_prepare_account_deletion()
returns text[] language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); paths text[];
begin
  select coalesce(array_agg(path),'{}') into paths from (
    select image_path path from public.posts where author_id=uid and image_path is not null union all
    select attachment_path from public.messages where sender_id=uid and attachment_path is not null union all
    select cover_path from public.community_groups where owner_id=uid and cover_path is not null) x;
  insert into public.community_file_cleanup(path,queued_by,reason) select unnest(paths),uid,'account_deleted' on conflict do nothing;
  return paths;
end $$;
create or replace function public.community_confirm_cleanup(_paths text[],_deleted boolean)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  if coalesce(array_length(_paths,1),0)>500 then raise exception 'Too many paths' using errcode='22023'; end if;
  update public.community_file_cleanup set attempts=attempts+1,
    confirmed_at=case when _deleted then now() else confirmed_at end
  where path=any(coalesce(_paths,'{}')) and (queued_by=uid or public.is_staff());
end $$;
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path=public,auth as $$
declare uid uuid:=auth.uid(); blocker text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  blocker:=public.account_deletion_check();
  if blocker is not null then raise exception '%',blocker using errcode='55000'; end if;
  perform public.community_prepare_account_deletion();
  insert into public.audit_logs(actor_id,action,target) values(null,'account.deleted',uid::text);
  perform public.matrimony_purge(uid,true);
  perform public.genealogy_purge_account(uid);
  delete from public.community_groups where owner_id=uid;
  delete from public.associations where owner_id=uid;
  delete from auth.users where id=uid;
end $$;

-- ======================================================= 9. storage/RLS
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('community-media','community-media',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy "community media owner insert" on storage.objects for insert to authenticated
  with check(bucket_id='community-media' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "community media owner delete" on storage.objects for delete to authenticated
  using(bucket_id='community-media' and public.community_can_delete_media(name,auth.uid()));
create policy "community media member read" on storage.objects for select to authenticated
  using(bucket_id='community-media' and public.community_can_read_media(name,auth.uid()));

alter table public.community_groups enable row level security;
alter table public.community_group_members enable row level security;
alter table public.member_connections enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reactions enable row level security;
alter table public.saved_posts enable row level security;
alter table public.community_reports enable row level security;
alter table public.community_rate_events enable row level security;
alter table public.community_file_cleanup enable row level security;
drop policy if exists "posts readable" on public.posts;
drop policy if exists "posts create" on public.posts;
drop policy if exists "posts own update" on public.posts;
revoke all on public.posts,public.reports,public.community_groups,public.community_group_members,public.member_connections,
  public.post_comments,public.post_reactions,public.saved_posts,public.community_reports,public.community_rate_events,
  public.community_file_cleanup,public.conversations,public.conversation_members,public.messages from anon,authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'community_uid()','community_throttle(text,int,interval)','community_blocked(uuid,uuid)','community_connected(uuid,uuid)',
    'community_group_member(uuid,uuid)','community_group_manager(uuid,uuid)','community_can_view_post(public.posts,uuid)',
    'community_profile(uuid)','community_can_read_media(text,uuid)','community_can_delete_media(text,uuid)','community_conversation_check(uuid,boolean)',
    'community_group_chat_membership_sync()'
  ] loop execute format('revoke all on function public.%s from public,anon,authenticated',f); end loop;
  foreach f in array array[
    'community_feed(timestamptz,int,uuid,boolean)','community_create_post(text,text,uuid,text,uuid,boolean)',
    'community_edit_post(uuid,text)','community_delete_post(uuid)','community_react(uuid,text)','community_save_post(uuid,boolean)',
    'community_add_comment(uuid,text,uuid)','community_comments(uuid,timestamptz,int)','community_edit_comment(uuid,text)',
    'community_delete_comment(uuid)','community_groups(boolean)','community_create_group(text,text,text,text)','community_update_group(uuid,text,text,text)','community_group(uuid)',
    'community_join_group(uuid)','community_group_members(uuid)','community_invite_group(uuid,uuid)','community_respond_group(uuid,boolean)','community_review_group_member(uuid,uuid,boolean)',
    'community_set_group_role(uuid,uuid,text)','community_leave_group(uuid)','community_transfer_group(uuid,uuid)',
    'community_delete_group(uuid,text)','community_discover_members(text,int,int)','community_connections()',
    'community_member(uuid)',
    'community_request_connection(uuid)','community_respond_connection(uuid,boolean)','community_remove_connection(uuid)',
    'community_block(uuid)','community_start_message(uuid,text)','community_respond_message(uuid,boolean)',
    'community_group_conversation(uuid)','community_conversations()','community_conversation(uuid)',
    'community_messages(uuid,timestamptz,int)','community_send_message(uuid,text,text)','community_mark_read(uuid)',
    'community_mute(uuid,boolean)','community_unread_total()','community_report(text,uuid,text)',
    'community_mod_reports(text)','community_mod_resolve(uuid,text,text)','community_post_count()',
    'community_prepare_account_deletion()','community_confirm_cleanup(text[],boolean)'
  ] loop execute format('grant execute on function public.%s to authenticated',f); end loop;
  -- Used by the authenticated storage policy; it returns only a permission boolean.
  grant execute on function public.community_can_read_media(text,uuid) to authenticated;
  grant execute on function public.community_can_delete_media(text,uuid) to authenticated;
end $$;
