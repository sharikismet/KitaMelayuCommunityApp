-- Custom answers contribute to the existing per-question score, not a new weight.
-- Raw custom values never appear in compatibility explanations or shared answers.
create or replace function public.matrimony_normalize_custom(_v text)
returns text language sql immutable set search_path=public as $$
  select btrim(regexp_replace(lower(replace(coalesce(_v,''),'_',' ')),'[[:space:]]+',' ','g'))
$$;
create or replace function public.matrimony_custom_items(_v jsonb,_custom text)
returns text[] language sql immutable set search_path=public as $$
  select coalesce(array_agg(distinct n order by n) filter(where n<>''),'{}'::text[])
  from (select public.matrimony_normalize_custom(x) n from jsonb_array_elements_text(case when jsonb_typeof(_v)='array' then _v else '[]'::jsonb end) e(x)
    union all select public.matrimony_normalize_custom(x) from regexp_split_to_table(coalesce(_custom,''),'[,;\n]+') e(x)) q
$$;
create or replace function public.matrimony_compat(_a jsonb, _b jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  q record; s float8; va jsonb; vb jsonb; i int; ca text; cb text; ma text[]; mb text[];
  cats text[] := array['goals', 'values', 'family', 'lifestyle', 'interests'];
  w float8[] := array[0.3, 0.25, 0.2, 0.15, 0.1];
  sums float8[] := array[0, 0, 0, 0, 0]; shared int[] := array[0, 0, 0, 0, 0]; totals int[] := array[0, 0, 0, 0, 0];
  n int := 0; nq int := 0; total float8 := 0; weight float8 := 0; used int := 0;
  sh text[] := '{}'; go text[] := '{}'; df text[] := '{}'; it text[] := '{}';
  cat_json jsonb := '[]'::jsonb; cov int; ok boolean;
begin
  for q in select * from public.matrimony_questions order by position loop
    i := array_position(cats, q.category);
    nq := nq + 1;
    totals[i] := totals[i] + 1;
    va := _a -> q.key; vb := _b -> q.key;
    ca:=case when q.kind<>'scale' and jsonb_typeof(_a->('custom_'||q.key))='string' then nullif(public.matrimony_normalize_custom(_a->>('custom_'||q.key)),'') end;
    cb:=case when q.kind<>'scale' and jsonb_typeof(_b->('custom_'||q.key))='string' then nullif(public.matrimony_normalize_custom(_b->>('custom_'||q.key)),'') end;
    if q.kind='multi' and (ca is not null or cb is not null) then
      ma:=public.matrimony_custom_items(va,ca); mb:=public.matrimony_custom_items(vb,cb);
      continue when cardinality(ma)=0 or cardinality(mb)=0;
      s:=(select count(*) from unnest(ma) x where x=any(mb))::float8/least(cardinality(ma),cardinality(mb));
    elsif q.kind in ('ordinal','exact') and (ca is not null or cb is not null) then
      ca:=coalesce(ca,case when jsonb_typeof(va)='string' then public.matrimony_normalize_custom(va#>>'{}') end);
      cb:=coalesce(cb,case when jsonb_typeof(vb)='string' then public.matrimony_normalize_custom(vb#>>'{}') end);
      continue when ca is null or cb is null;
      s:=case when ca=cb then 1 when q.kind='exact' and (ca='flexible' or cb='flexible') then 0.75 else 0 end;
    else
    continue when va is null or vb is null or jsonb_typeof(va) = 'null' or jsonb_typeof(vb) = 'null'
      or va in ('""'::jsonb, '[]'::jsonb) or vb in ('""'::jsonb, '[]'::jsonb);
    s := case q.kind
      when 'scale' then 1 - abs((va #>> '{}')::float8 - (vb #>> '{}')::float8) / 4
      when 'ordinal' then 1 - abs(array_position(q.options, va #>> '{}') - array_position(q.options, vb #>> '{}'))::float8
        / greatest(array_length(q.options, 1) - 1, 1)
      when 'exact' then case when va = vb then 1 when va #>> '{}' = 'flexible' or vb #>> '{}' = 'flexible' then 0.75 else 0 end
      else (select count(*) from jsonb_array_elements_text(va) as e(x) where vb ? x)::float8
        / least(jsonb_array_length(va), jsonb_array_length(vb)) end;
    end if;
    continue when s is null;
    sums[i] := sums[i] + s; shared[i] := shared[i] + 1; n := n + 1;
    if q.category = 'interests' then
      if jsonb_typeof(va)='array' and jsonb_typeof(vb)='array' then
        it := it || array(select x from jsonb_array_elements_text(va) as e(x) where vb ? x);
      end if;
    elsif s >= 0.75 then
      if q.category = 'goals' then go := go || q.key; else sh := sh || q.key; end if;
    elsif s <= 0.34 then
      df := df || q.key;
    end if;
  end loop;
  for i in 1..5 loop
    if shared[i] > 0 then
      total := total + (sums[i] / shared[i]) * w[i];
      weight := weight + w[i];
      used := used + 1;
      cat_json := cat_json || jsonb_build_object('key', cats[i], 'score', floor(sums[i] / shared[i] * 100 + 0.5)::int, 'shared', shared[i], 'total', totals[i]);
    else
      cat_json := cat_json || jsonb_build_object('key', cats[i], 'score', null, 'shared', 0, 'total', totals[i]);
    end if;
  end loop;
  cov := floor(n::float8 / greatest(nq, 1) * 100 + 0.5)::int;
  ok := cov >= 30 and shared[1] > 0 and used >= 3;
  return jsonb_build_object(
    'score', case when ok then least(100, greatest(0, floor(total / weight * 100 + 0.5)))::int end,
    'status', case when ok then 'ok' else 'insufficient' end,
    'coverage', cov,
    'categories', cat_json,
    'shared', to_jsonb(sh), 'goals', to_jsonb(go), 'differences', to_jsonb(df),
    'interests', to_jsonb(coalesce(it[1:12], '{}'::text[])));
end $$;

create table public.matrimony_hidden_messages(
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  primary key(user_id,message_id)
);
alter table public.matrimony_hidden_messages enable row level security;
revoke all on public.matrimony_hidden_messages from public,anon,authenticated;
create or replace function public.matrimony_remove_message(_cid uuid,_mid uuid,_everyone boolean)
returns void language plpgsql security definer set search_path=public as $$
declare m public.messages;
begin
  perform public.matrimony_conversation_check(_cid,false);
  perform public.platform_require_active_account();
  if _everyone is null then raise exception 'Choose deletion scope' using errcode='22023'; end if;
  select * into m from public.messages where id=_mid and conversation_id=_cid for update;
  if not found then raise exception 'Message not found' using errcode='P0002'; end if;
  if _everyone then
    if m.sender_id is distinct from auth.uid() then raise exception 'Only the sender can unsend this message' using errcode='42501'; end if;
    if m.deleted_at is null then
      update public.messages set body='Message unsent',deleted_at=now() where id=_mid;
      insert into public.message_events(user_id,conversation_id)
        select user_id,_cid from public.conversation_members where conversation_id=_cid;
    end if;
  else
    insert into public.matrimony_hidden_messages(user_id,message_id) values(auth.uid(),_mid) on conflict do nothing;
    insert into public.message_events(user_id,conversation_id) values(auth.uid(),_cid);
  end if;
end $$;
create or replace function public.matrimony_messages(_cid uuid, _before timestamptz default null, _limit int default 50)
returns table (id uuid, mine boolean, body text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.matrimony_conversation_check(_cid, false);
  return query
  select m.id, m.sender_id = auth.uid(), case when m.deleted_at is not null then 'Message unsent' when exists(select 1 from public.matrimony_hidden_messages h where h.message_id=m.id and h.user_id=auth.uid()) then 'Deleted for you' else m.body end, m.created_at from (
    select * from public.messages
    where conversation_id = _cid and (_before is null or messages.created_at < _before)
    order by messages.created_at desc limit least(greatest(coalesce(_limit, 50), 1), 100)
  ) m order by m.created_at;
end $$;
create or replace function public.matrimony_messages_v2(_cid uuid, _before timestamptz default null, _limit int default 50)
returns table (id uuid, mine boolean, body text, created_at timestamptz, removed text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.matrimony_conversation_check(_cid, false);
  return query
  select m.id, m.sender_id = auth.uid(), case when m.deleted_at is not null then 'Message unsent' when exists(select 1 from public.matrimony_hidden_messages h where h.message_id=m.id and h.user_id=auth.uid()) then 'Deleted for you' else m.body end, m.created_at, case when m.deleted_at is not null then 'unsent' when exists(select 1 from public.matrimony_hidden_messages h where h.message_id=m.id and h.user_id=auth.uid()) then 'hidden' else null end from (
    select * from public.messages
    where conversation_id = _cid and (_before is null or messages.created_at < _before)
    order by messages.created_at desc limit least(greatest(coalesce(_limit, 50), 1), 100)
  ) m order by m.created_at;
end $$;
create or replace function public.matrimony_conversations()
returns setof jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  return query
  select s.j from (
  select jsonb_build_object('id', c.id, 'introduction_id', x.id, 'status', x.status,
      'closed', x.status <> 'active' or c.closed_at is not null,
      'first_name', t.first_name, 'public_id', t.public_id, 'identity_verified', t.identity_status = 'verified',
      'last_message', (select case when m.deleted_at is not null then 'Message unsent' when exists(select 1 from public.matrimony_hidden_messages h where h.message_id=m.id and h.user_id=auth.uid()) then 'Deleted for you' else left(body,90) end from public.messages m where m.conversation_id = c.id order by created_at desc limit 1),
      'last_mine', (select sender_id = auth.uid() from public.messages m where m.conversation_id = c.id order by created_at desc limit 1),
      'last_at', coalesce((select max(created_at) from public.messages m where m.conversation_id = c.id), x.created_at),
      'unread', (select count(*) from public.messages m where m.conversation_id = c.id and m.sender_id <> auth.uid()
                 and m.deleted_at is null and not exists(select 1 from public.matrimony_hidden_messages h where h.message_id=m.id and h.user_id=auth.uid()) and m.created_at > coalesce(me.last_read_at, '-infinity'))) as j,
    coalesce((select max(created_at) from public.messages m where m.conversation_id = c.id), x.created_at) as last_at
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id and c.kind = 'matrimony'
  join public.matrimony_introductions x on x.id = c.introduction_id
  join public.matrimony_profiles t on t.user_id = case when x.user_a = auth.uid() then x.user_b else x.user_a end
  where me.user_id = auth.uid() and not public.matrimony_blocked(x.user_a, x.user_b)
  ) s order by s.last_at desc limit 100;
end $$;
create or replace function public.matrimony_unread_total()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id and c.kind = 'matrimony'
  join public.matrimony_introductions x on x.id = c.introduction_id
  join public.messages m on m.conversation_id = c.id
  where me.user_id = auth.uid() and m.sender_id <> auth.uid() and m.created_at > coalesce(me.last_read_at, '-infinity')
    and m.deleted_at is null and not exists(select 1 from public.matrimony_hidden_messages h where h.message_id=m.id and h.user_id=auth.uid())
    and not public.matrimony_blocked(x.user_a, x.user_b)
$$;
revoke all on function public.matrimony_remove_message(uuid,uuid,boolean),public.matrimony_messages_v2(uuid,timestamptz,int) from public,anon,authenticated;
grant execute on function public.matrimony_remove_message(uuid,uuid,boolean),public.matrimony_messages_v2(uuid,timestamptz,int) to authenticated;

-- ID uploads remain OFF on existing and new projects until a trusted operator
-- verifies the server-side deletion worker and explicitly marks the gate ready.
insert into public.matrimony_config(key,value) values('document_cleanup_ready','false'::jsonb) on conflict do nothing;
create or replace function public.matrimony_documents_enabled()
returns boolean language sql stable security definer set search_path=public as $$
 select coalesce((select value='true'::jsonb from public.matrimony_config where key='document_uploads'),false)
    and coalesce((select value='true'::jsonb from public.matrimony_config where key='document_cleanup_ready'),false)
$$;
create or replace function public.matrimony_set_document_uploads(_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.platform_require_admin();
  if coalesce(_enabled,false) and not coalesce((select value='true'::jsonb from public.matrimony_config where key='document_cleanup_ready'),false) then
    raise exception 'Verify server-side document deletion before enabling ID uploads' using errcode='55000';
  end if;
  update public.matrimony_config set value=to_jsonb(coalesce(_enabled,false)),updated_at=now(),updated_by=auth.uid() where key='document_uploads';
  perform public.audit('matrimony.document_uploads_'||case when coalesce(_enabled,false) then 'enabled' else 'disabled' end,null,null);
end $$;
create or replace function public.matrimony_id_upload_allowed(_path text)
returns boolean language plpgsql volatile security definer set search_path=public as $$
declare p public.matrimony_profiles;
begin
  if auth.uid() is null or not public.matrimony_documents_enabled() or public.platform_account_status(auth.uid())<>'active' then return false; end if;
  select * into p from public.matrimony_profiles where user_id=auth.uid();
  if not found or p.consent_at is null or p.suspended_at is not null or public.matrimony_verified(p) or p.identity_status='pending'
    or _path !~ ('^'||p.public_id::text||'/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$') then return false; end if;
  if current_setting('transaction_isolation')<>'read committed' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(740912,19);
  return not exists(select 1 from storage.objects where bucket_id='matrimony-verification' and split_part(name,'/',1)=p.public_id::text);
end $$;
revoke all on function public.matrimony_id_upload_allowed(text) from public,anon,authenticated;
grant execute on function public.matrimony_id_upload_allowed(text) to authenticated;
create policy "one pending identity upload" on storage.objects as restrictive for insert to authenticated
with check (bucket_id<>'matrimony-verification' or public.matrimony_id_upload_allowed(name));
create or replace function public.matrimony_request_verification(_type text,_path text)
returns uuid language plpgsql security definer set search_path=public as $$
declare p public.matrimony_profiles;
begin
  if not public.matrimony_documents_enabled() then raise exception 'Document upload is not available until secure deletion is configured' using errcode='55000'; end if;
  perform public.platform_require_active_account();
  p:=public.matrimony_me('member');
  if _path is null or split_part(_path,'/',1) is distinct from p.public_id::text or not exists(select 1 from storage.objects where bucket_id='matrimony-verification' and name=_path) then
    raise exception 'Upload your own document first' using errcode='22023';
  end if;
  if exists(select 1 from public.matrimony_document_cleanup where path=_path) then raise exception 'Document is queued for deletion' using errcode='55000'; end if;
  return public.matrimony_request_verification_v1(_type,_path);
end $$;
