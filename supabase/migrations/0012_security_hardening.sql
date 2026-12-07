-- Phase 9.1: suspended/restricted accounts retain member privacy rights,
-- but cannot exercise elevated platform roles via RPCs or RLS policies.
create or replace function public.has_role(_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles where user_id = auth.uid() and role = _role
  ) and (_role = 'member' or public.platform_account_status(auth.uid()) = 'active')
$$;
