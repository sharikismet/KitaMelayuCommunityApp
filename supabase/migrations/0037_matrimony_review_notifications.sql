-- Generic staff inbox alerts, no member name, ID number, document path or answers.
-- Only active platform administrators/moderators other than the applicant.
create or replace function public.matrimony_notify_pending_staff()
returns trigger language plpgsql security definer set search_path=public,pg_catalog as $$
declare notification_kind text; notification_title text; destination text;
begin
  if tg_table_name='matrimony_profiles' then
    if new.review_status<>'pending' then return new; end if;
    if tg_op='UPDATE' then
      if old.review_status is not distinct from new.review_status then return new; end if;
    end if;
    notification_kind:='matrimony_staff_application';
    notification_title:='Matrimony application awaiting approval';
    destination:='/matches/moderation?tab=pending';
  elsif tg_table_name='matrimony_verification_requests' then
    if new.status<>'pending' then return new; end if;
    if tg_op='UPDATE' then
      if old.status is not distinct from new.status then return new; end if;
    end if;
    notification_kind:='matrimony_staff_verification';
    notification_title:='Matrimony identity verification awaiting review';
    destination:='/matches/moderation?tab=verifications';
  else
    return new;
  end if;
  insert into public.notifications(user_id,kind,title,body,link)
  select distinct r.user_id,notification_kind,notification_title,
    'Open the moderation queue to review pending requests.',destination
  from public.user_roles r
  where r.role in ('moderator','admin') and r.user_id<>new.user_id
    and public.platform_account_status(r.user_id)='active';
  return new;
end $$;
revoke all on function public.matrimony_notify_pending_staff() from public,anon,authenticated;
drop trigger if exists matrimony_notify_pending_application on public.matrimony_profiles;
create trigger matrimony_notify_pending_application after insert or update of review_status on public.matrimony_profiles
for each row execute function public.matrimony_notify_pending_staff();
drop trigger if exists matrimony_notify_pending_verification on public.matrimony_verification_requests;
create trigger matrimony_notify_pending_verification after insert or update of status on public.matrimony_verification_requests
for each row execute function public.matrimony_notify_pending_staff();

-- Notify existing reviewers once per queue, not once per existing applicant.
insert into public.notifications(user_id,kind,title,body,link)
select distinct r.user_id,'matrimony_staff_application','Matrimony applications awaiting approval',
  'Open the moderation queue to review existing pending applications.','/matches/moderation?tab=pending'
from public.user_roles r where r.role in ('moderator','admin')
  and public.platform_account_status(r.user_id)='active'
  and exists(select 1 from public.matrimony_profiles p where p.review_status='pending' and p.user_id<>r.user_id);
insert into public.notifications(user_id,kind,title,body,link)
select distinct r.user_id,'matrimony_staff_verification','Matrimony identity verifications awaiting review',
  'Open the moderation queue to review existing pending identity checks.','/matches/moderation?tab=verifications'
from public.user_roles r where r.role in ('moderator','admin')
  and public.platform_account_status(r.user_id)='active'
  and exists(select 1 from public.matrimony_verification_requests v where v.status='pending' and v.user_id<>r.user_id);
