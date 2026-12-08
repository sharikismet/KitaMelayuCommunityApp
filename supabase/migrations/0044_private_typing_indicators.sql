-- Ephemeral typing status; no draft text, identities or public Realtime topics.
create table public.conversation_typing (
 conversation_id uuid not null,
 user_id uuid not null,
 expires_at timestamptz not null,
 primary key(conversation_id,user_id),
 foreign key(conversation_id,user_id) references public.conversation_members(conversation_id,user_id) on delete cascade
);
alter table public.conversation_typing enable row level security;
revoke all on public.conversation_typing from public,anon,authenticated,service_role;

create or replace function public.check_typing_access(_cid uuid,_expected_user uuid)
returns public.conversations language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare c public.conversations;
begin
 if auth.uid() is null or auth.uid() is distinct from _expected_user or public.platform_account_status(auth.uid()) is distinct from 'active' then
  raise exception 'Conversation unavailable' using errcode='42501';
 end if;
 select * into c from public.conversations where id=_cid;
 if not found then raise exception 'Conversation unavailable' using errcode='42501'; end if;
 if c.kind='matrimony' then
  perform public.matrimony_conversation_check(_cid,true);
 else
  perform public.community_conversation_check(_cid,true);
 end if;
 return c;
end $$;
revoke all on function public.check_typing_access(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.set_conversation_typing(_cid uuid,_expected_user uuid,_active boolean)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or auth.uid() is distinct from _expected_user then raise exception 'Conversation unavailable' using errcode='42501'; end if;
 if not coalesce(_active,false) then
  delete from public.conversation_typing t where t.conversation_id=_cid and t.user_id=auth.uid();
  return;
 end if;
 perform public.check_typing_access(_cid,_expected_user);
 delete from public.conversation_typing t where t.conversation_id=_cid and t.expires_at<now();
 insert into public.conversation_typing(conversation_id,user_id,expires_at) values(_cid,auth.uid(),now()+interval '6 seconds')
 on conflict(conversation_id,user_id) do update set expires_at=excluded.expires_at
 where public.conversation_typing.expires_at<now()+interval '4 seconds';
end $$;
create or replace function public.get_conversation_typing(_cid uuid,_expected_user uuid)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare c public.conversations:=public.check_typing_access(_cid,_expected_user);
begin
 return exists(select 1 from public.conversation_typing t
 where t.conversation_id=_cid and t.user_id<>auth.uid() and t.expires_at>now()
 and public.platform_account_status(t.user_id)='active'
 and (c.kind='matrimony' or not public.community_blocked(auth.uid(),t.user_id))
 and (c.kind<>'community_group' or public.community_group_member(c.group_id,t.user_id)));
end $$;
revoke all on function public.set_conversation_typing(uuid,uuid,boolean),public.get_conversation_typing(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_conversation_typing(uuid,uuid,boolean),public.get_conversation_typing(uuid,uuid) to authenticated;
