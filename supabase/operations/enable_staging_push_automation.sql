-- OWNER ONLY: run in Kita Melayu STAGING SQL Editor, ref zbzncfkkqyselzaojqih.
-- Before running: vault secret kita_push_delivery_secret contains existing PUSH_DELIVERY_SECRET.
-- Deploy push-delivery with --no-verify-jwt (function independently checks the secret).
-- No secret or notification payload in this file. Requires pg_net, pg_cron, Vault.
begin;
do $$
begin
 if to_regclass('vault.decrypted_secrets') is null or to_regclass('net.http_request_queue') is null or to_regclass('cron.job') is null then raise exception 'Enable Vault, pg_net and pg_cron first'; end if;
 if not exists(select 1 from vault.decrypted_secrets where name='kita_push_delivery_secret' and length(decrypted_secret)>=32) then raise exception 'Create the staging push invocation secret in Vault first'; end if;
end $$;
create table if not exists public.push_staging_wake_state(id boolean primary key default true check(id),last_wake timestamptz not null default '-infinity');
insert into public.push_staging_wake_state(id) values(true) on conflict do nothing;
alter table public.push_staging_wake_state enable row level security;
revoke all on public.push_staging_wake_state from public,anon,authenticated,service_role;
create or replace function public.wake_staging_push_delivery()
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare k text; request_id bigint;
begin
 -- Coalesce bursts and avoid waiting on concurrent notification transactions.
 if not pg_try_advisory_xact_lock(hashtextextended('kita-staging-push-wake',0)) then return null; end if;
 if not exists(select 1 from public.push_staging_wake_state where id and last_wake<clock_timestamp()-interval '2 seconds') then return null; end if;
 if public.push_delivery_preview()=0 then return null; end if;
 select decrypted_secret into k from vault.decrypted_secrets where name='kita_push_delivery_secret';
 if k is null or length(k)<32 then return null; end if;
 select net.http_post(url:='https://zbzncfkkqyselzaojqih.supabase.co/functions/v1/push-delivery',headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',k),body:='{}'::jsonb,timeout_milliseconds:=120000) into request_id;
 update public.push_staging_wake_state set last_wake=clock_timestamp() where id;
 return request_id;
end $$;
revoke all on function public.wake_staging_push_delivery() from public,anon,authenticated,service_role;
create or replace function public.wake_staging_push_on_queue()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from new_push_jobs) then
  begin
   perform public.wake_staging_push_delivery();
  exception when others then
   -- Notification inserts must still succeed if network scheduling is unavailable.
   null;
  end;
 end if;
 return null;
end $$;
revoke all on function public.wake_staging_push_on_queue() from public,anon,authenticated,service_role;
drop trigger if exists wake_staging_push_on_queue on public.push_delivery_queue;
create trigger wake_staging_push_on_queue after insert on public.push_delivery_queue
 referencing new table as new_push_jobs for each statement execute function public.wake_staging_push_on_queue();
-- Named job is replaced by cron.schedule if already present for this owner.
select cron.schedule('kita-staging-push-fallback','* * * * *','select public.wake_staging_push_delivery()');
commit;
select jobname,schedule,active from cron.job where jobname='kita-staging-push-fallback';
