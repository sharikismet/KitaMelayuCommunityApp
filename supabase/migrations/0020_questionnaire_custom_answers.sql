-- Private supplemental answers; predefined compatibility questions and score weights are unchanged.
-- Shared-answer builders enumerate only canonical question keys, never custom_ keys.

create or replace function public.matrimony_clean_answers(_a jsonb)
returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(q.key, v.val), '{}'::jsonb) || coalesce((
    select jsonb_object_agg('custom_'||c.key, to_jsonb(left(btrim(_a->>('custom_'||c.key)),240)))
    from public.matrimony_questions c
    where c.kind<>'scale' and jsonb_typeof(_a->('custom_'||c.key))='string'
      and btrim(_a->>('custom_'||c.key))<>''
  ), '{}'::jsonb)
  from public.matrimony_questions q
  cross join lateral (select case
    when jsonb_typeof(_a -> q.key) is null then null
    when q.kind = 'scale' then case when jsonb_typeof(_a -> q.key) = 'number' and (_a ->> q.key)::numeric in (1, 2, 3, 4, 5) then to_jsonb((_a ->> q.key)::numeric::int) end
    when q.kind in ('ordinal', 'exact') then case when jsonb_typeof(_a -> q.key) = 'string' and (_a ->> q.key) = any(q.options) then _a -> q.key end
    else case when jsonb_typeof(_a -> q.key) = 'array' then (
      select case when count(*) > 0 then jsonb_agg(x order by array_position(q.options, x)) end
      from (select distinct x from jsonb_array_elements_text(_a -> q.key) as e(x) where x = any(q.options)) d) end
  end as val) v
  where jsonb_typeof(_a) = 'object' and v.val is not null
$$;

create or replace function public.matrimony_save_answers(_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.matrimony_profiles := public.matrimony_me('any'); merged jsonb;
begin
  if jsonb_typeof(_answers) <> 'object' or (select count(*) from jsonb_object_keys(_answers)) > 60 then
    raise exception 'Invalid answers' using errcode = '22023';
  end if;
  -- Lock the current row so independent patches cannot overwrite one another.
  select * into p from public.matrimony_profiles where user_id=auth.uid() for update;
  if not found then raise exception 'Create your matrimonial profile first' using errcode='P0002'; end if;
  merged := public.matrimony_clean_answers(p.answers || _answers);
  update public.matrimony_profiles set answers = merged, updated_at = now() where user_id = p.user_id;
  return merged;
end $$;
