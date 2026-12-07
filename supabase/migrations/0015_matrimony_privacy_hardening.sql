-- Phase 9.1: restore complete discovery eligibility and apply platform
-- account restrictions to private matrimonial interactions.
create or replace function public.matrimony_is_open(_p public.matrimony_profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select _p.status = 'active' and _p.is_visible and _p.suspended_at is null and _p.consent_at is not null
    and _p.review_status = 'approved' and public.matrimony_verified(_p)
    and _p.gender is not null and public.matrimony_age(_p.date_of_birth) >= 18
    and public.platform_account_status(_p.user_id)='active'
$$;

create or replace function public.matrimony_can_message(_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.matrimony_profiles p where p.user_id = _uid
    and public.platform_account_status(_uid)='active'
    and p.consent_at is not null and p.suspended_at is null and public.matrimony_verified(p)
    and (p.review_status = 'approved' or (p.review_status = 'pending' and p.approved_at is not null)))
$$;

create or replace function public.matrimony_me(_level text)
returns public.matrimony_profiles language plpgsql stable security definer set search_path = public as $$
declare p public.matrimony_profiles;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into p from public.matrimony_profiles where user_id = auth.uid();
  if not found then raise exception 'Create your matrimonial profile first' using errcode = 'P0002'; end if;
  if _level = 'any' then return p; end if;
  if p.suspended_at is not null then
    raise exception 'Your matrimonial profile is suspended. Your community account is not affected.' using errcode = '55000';
  end if;
  if p.consent_at is null then raise exception 'Please confirm your consent to Kita Matrimony first' using errcode = '55000'; end if;
  if _level = 'member' then return p; end if;
  perform public.platform_require_active_account();
  if p.review_status <> 'approved' then
    raise exception 'Your matrimonial profile must be approved by a Kita moderator before you can take part in introductions' using errcode = '55000';
  end if;
  if not public.matrimony_verified(p) then
    raise exception 'Identity and adult age verification by an authorised Kita reviewer is required first' using errcode = '55000';
  end if;
  if p.status <> 'active' then raise exception 'Activate or resume your matrimonial profile first' using errcode = '55000'; end if;
  if _level = 'open' and not p.is_visible then
    raise exception 'Turn on “Appear in introductions” to see and contact suggestions' using errcode = '55000';
  end if;
  return p;
end $$;

-- Legacy documents awaiting deletion are not review material. The existing
-- Storage API client cleanup path may need an owner or future service worker;
-- reviewers must not gain SELECT access merely because deletion is queued.
drop policy if exists "matrimony documents read" on storage.objects;
create policy "matrimony documents read" on storage.objects for select to authenticated
  using (bucket_id = 'matrimony-verification' and
    ((storage.foldername(name))[1] = public.matrimony_my_public_id()::text
      or public.matrimony_document_reviewable(name)));
