-- Preserve historical private custom answers. A new explicit per-answer opt-in
-- is necessary in addition to the existing questionnaire section visibility.
-- No scoring, matching eligibility, approval or identity verification changes.
create or replace function public.matrimony_clean_answers(_a jsonb)
returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(q.key, v.val), '{}'::jsonb) || coalesce((
    select jsonb_object_agg('custom_'||c.key, to_jsonb(left(btrim(_a->>('custom_'||c.key)),240)))
    from public.matrimony_questions c
    where c.kind<>'scale' and jsonb_typeof(_a->('custom_'||c.key))='string'
      and btrim(_a->>('custom_'||c.key))<>''
  ), '{}'::jsonb) || coalesce((
    select jsonb_object_agg('share_custom_'||c.key, to_jsonb('yes'::text))
    from public.matrimony_questions c
    where c.kind<>'scale' and _a->>('share_custom_'||c.key)='yes'
      and jsonb_typeof(_a->('custom_'||c.key))='string'
      and public.matrimony_check_text(left(btrim(_a->>('custom_'||c.key)),240)) is not null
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

create or replace function public.matrimony_shared_answers(_t public.matrimony_profiles)
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_object_agg(q.key, _t.answers -> q.key) filter(where _t.answers ? q.key), '{}'::jsonb)
    || coalesce(jsonb_object_agg('custom_'||q.key, _t.answers -> ('custom_'||q.key))
      filter(where q.kind<>'scale'
        and _t.answers->>('share_custom_'||q.key)='yes'
        and jsonb_typeof(_t.answers->('custom_'||q.key))='string'
        and btrim(_t.answers->>('custom_'||q.key))<>''), '{}'::jsonb)
  from public.matrimony_questions q
  where q.section=any(_t.shared_sections)
$$;
-- Internal builders retain their pre-existing grants; explicitly deny public API.
revoke all on function public.matrimony_shared_answers(public.matrimony_profiles) from public,anon,authenticated;
