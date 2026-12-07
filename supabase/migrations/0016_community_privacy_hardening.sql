-- Phase 9.1: respect direct-message consent and blocking in storage and RPCs.
-- Shared group participation is unchanged; no private Matrimony reports are copied into Community.

create or replace function public.community_can_read_media(_path text,_user uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select _user is not null and _user = auth.uid() and (
    split_part(_path,'/',1)=_user::text or
    exists(select 1 from public.posts p where p.image_path=_path and public.community_can_view_post(p,_user)) or
    exists(select 1 from public.community_groups g where g.cover_path=_path and
      (g.privacy<>'invitation' or public.community_group_member(g.id,_user))) or
    exists(select 1 from public.messages m join public.conversations c on c.id=m.conversation_id
      join public.conversation_members cm on cm.conversation_id=m.conversation_id and cm.user_id=_user
      where m.attachment_path=_path and m.deleted_at is null and (
        (c.kind in ('community','community_direct') and c.request_status<>'rejected'
          and not exists(select 1 from public.conversation_members other where other.conversation_id=c.id and public.community_blocked(_user,other.user_id)))
        or (c.kind='community_group' and public.community_group_member(c.group_id,_user)))) or
    (public.is_staff() and exists(select 1 from public.community_reports r where r.status='open'
      and (r.snapshot->>'image_path'=_path or r.snapshot->>'attachment_path'=_path))))
$$;

create or replace function public.community_can_delete_media(_path text,_user uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select _user is not null and _user = auth.uid() and (split_part(_path,'/',1)=_user::text or exists(
    select 1 from public.community_file_cleanup where path=_path and queued_by=_user and confirmed_at is null))
$$;

create or replace function public.community_start_message(_user uuid,_body text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); cid uuid; accepted boolean; existing public.conversations;
begin
  perform public.platform_require_active_account();
  perform public.community_throttle('message_request',10,interval '1 day');
  if uid=_user or public.platform_account_status(_user)<>'active' or public.community_blocked(uid,_user) or not exists(select 1 from public.profiles where id=_user and is_public) then raise exception 'Member not available' using errcode='P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(uid,_user)::text||greatest(uid,_user)::text,9009));
  accepted:=public.community_connected(uid,_user);
  select c.id into cid from public.conversations c join public.conversation_members a on a.conversation_id=c.id and a.user_id=uid
    join public.conversation_members b on b.conversation_id=c.id and b.user_id=_user where c.kind in ('community','community_direct') limit 1;
  if cid is null then
    insert into public.conversations(kind,created_by,request_status) values('community_direct',uid,case when accepted then 'accepted' else 'pending' end) returning id into cid;
    insert into public.conversation_members(conversation_id,user_id,accepted_at) values(cid,uid,now()),(cid,_user,case when accepted then now() end);
  else
    select * into existing from public.conversations where id=cid for update;
    if existing.closed_at is not null or existing.request_status='rejected' then
      raise exception 'This conversation is closed' using errcode='55000';
    end if;
    if btrim(coalesce(_body,''))='' then return cid; end if;
    if existing.request_status is distinct from 'accepted' then
      raise exception 'Wait for this member to accept your request' using errcode='55000';
    end if;
    accepted:=true;
  end if;
  if btrim(coalesce(_body,''))<>'' then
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
  select * into c from public.conversations where id=_cid and kind in ('community','community_direct') and request_status='pending' for update;
  if not found or c.created_by=public.community_uid() or not exists(select 1 from public.conversation_members where conversation_id=_cid and user_id=auth.uid()) then raise exception 'Request not found' using errcode='P0002'; end if;
  if _accept and (c.closed_at is not null or public.community_blocked(auth.uid(),c.created_by)
    or public.platform_account_status(auth.uid())<>'active' or public.platform_account_status(c.created_by)<>'active') then
    raise exception 'Request not available' using errcode='55000'; end if;
  update public.conversations set request_status=case when _accept then 'accepted' else 'rejected' end,closed_at=case when _accept then null else now() end where id=_cid;
  update public.conversation_members set accepted_at=case when _accept then now() end where conversation_id=_cid and user_id=auth.uid();
  if _accept then perform public.notify_user(c.created_by,'community_message','Message request accepted',null,'/messages/community/'||_cid,null); end if;
end $$;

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
    if _send and (public.platform_account_status(uid)<>'active' or public.platform_account_status(other)<>'active') then raise exception 'This member is currently unavailable' using errcode='55000'; end if;
    if _send and (c.request_status<>'accepted' or c.closed_at is not null) then raise exception 'This message request has not been accepted' using errcode='55000'; end if;
  else
    if not public.community_group_member(c.group_id,uid) then raise exception 'Conversation not found' using errcode='P0002'; end if;
    if _send and c.closed_at is not null then raise exception 'Conversation is closed' using errcode='55000'; end if;
  end if;
  return c;
end $$;

create or replace function public.community_report(_type text,_id uuid,_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); snap jsonb; ctx jsonb:='{}'; rid uuid;
begin
  perform public.community_throttle('report',10,interval '1 day');
  if _type='post' then select jsonb_build_object('id',p.id,'body',p.body,'image_path',p.image_path,'author_id',p.author_id) into snap from public.posts p where p.id=_id and public.community_can_view_post(p,uid);
  elsif _type='comment' then select jsonb_build_object('id',c.id,'body',c.body,'author_id',c.author_id,'post_id',c.post_id) into snap from public.post_comments c join public.posts p on p.id=c.post_id where c.id=_id and public.community_can_view_post(p,uid);
  elsif _type='group' then select jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'cover_path',g.cover_path,'owner_id',g.owner_id) into snap from public.community_groups g where g.id=_id and (g.privacy<>'invitation' or public.community_group_member(g.id,uid) or exists(select 1 from public.community_group_members gm where gm.group_id=g.id and gm.user_id=uid and gm.status='invited'));
  elsif _type='message' then
    select jsonb_build_object('id',m.id,'body',m.body,'attachment_path',m.attachment_path,'sender_id',m.sender_id,'conversation_id',m.conversation_id),
      jsonb_build_object('conversation_kind',c.kind,'group_id',c.group_id) into snap,ctx
    from public.messages m join public.conversations c on c.id=m.conversation_id join public.conversation_members cm on cm.conversation_id=c.id and cm.user_id=uid where m.id=_id and c.kind in ('community','community_direct','community_group')
      and (c.kind<>'community_group' or public.community_group_member(c.group_id,uid));
  else raise exception 'Invalid report type' using errcode='22023'; end if;
  if snap is null then raise exception 'Content not found' using errcode='P0002'; end if;
  insert into public.community_reports(reporter_id,target_type,target_id,reason,snapshot,context)
    values(uid,_type,_id,btrim(_reason),snap,ctx) returning id into rid;
  return rid;
end $$;

create or replace function public.community_discover_members(_q text default '',_limit int default 30,_offset int default 0)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid(); term text:='%'||left(regexp_replace(btrim(coalesce(_q,'')),'[%_]','','g'),60)||'%';
begin
  perform public.community_throttle('member_discovery',120,interval '1 hour');
  return query select public.community_profile(p.id)||jsonb_build_object('connected',public.community_connected(uid,p.id),
    'request_status',(select c.status from public.member_connections c where c.status='pending' and ((c.requester_id=uid and c.recipient_id=p.id) or (c.requester_id=p.id and c.recipient_id=uid)) limit 1))
    from public.profiles p where p.id<>uid and p.is_public and p.connection_discoverable and not public.community_blocked(uid,p.id)
      and (p.full_name ilike term or coalesce(p.headline,'') ilike term or (p.show_district and coalesce(p.district,'') ilike term))
    order by p.full_name limit least(greatest(coalesce(_limit,30),1),50) offset least(greatest(coalesce(_offset,0),0),500);
end $$;

create or replace function public.community_confirm_cleanup(_paths text[],_deleted boolean)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=public.community_uid();
begin
  if coalesce(array_length(_paths,1),0)>500 then raise exception 'Too many paths' using errcode='22023'; end if;
  update public.community_file_cleanup set attempts=attempts+1,
    confirmed_at=case when _deleted and not exists(select 1 from storage.objects o where o.bucket_id=community_file_cleanup.bucket and o.name=community_file_cleanup.path) then now() else confirmed_at end
  where path=any(coalesce(_paths,'{}')) and (queued_by=uid or public.is_staff());
end $$;

create or replace function public.services_confirm_cleanup(_paths text[],_deleted boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or coalesce(array_length(_paths,1),0)>500 then raise exception 'Invalid cleanup request' using errcode='22023'; end if;
  update public.service_media_cleanup set attempts=attempts+1,confirmed_at=case when _deleted and not exists(select 1 from storage.objects o where o.bucket_id='services-media' and o.name=service_media_cleanup.path) then now() else confirmed_at end
    where path=any(coalesce(_paths,'{}')) and (requested_by=auth.uid() or public.platform_staff());
end $$;
