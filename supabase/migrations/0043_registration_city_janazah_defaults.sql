-- New signup flow supplies city and district. Preserve existing alert choices
-- (an empty selection can be an intentional opt-out). No publication backfill.
-- City remains private self-declared Auth metadata; only district enters profile.
create or replace function public.provision_registration_location_alerts()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare details jsonb:=new.raw_user_meta_data->'registration_details';
 city text:=btrim(coalesce(details->>'city',''));
 signup_district text:=btrim(coalesce(details->>'district',''));
begin
 if char_length(city) not between 2 and 100 then return new; end if;
 if signup_district not in ('Outside Sri Lanka','Ampara','Anuradhapura','Badulla','Batticaloa','Colombo','Galle','Gampaha','Hambantota','Jaffna','Kalutara','Kandy','Kegalle','Kilinochchi','Kurunegala','Mannar','Matale','Matara','Monaragala','Mullaitivu','Nuwara Eliya','Polonnaruwa','Puttalam','Ratnapura','Trincomalee','Vavuniya') then return new; end if;
 -- Trigger runs after on_auth_user_created (alphabetical order).
 update public.profiles p set district=nullif(signup_district,'Outside Sri Lanka') where p.id=new.id and p.district is null;
 insert into public.janazah_alerts(user_id,district) values(new.id,'ALL') on conflict do nothing;
 return new;
end $$;
revoke all on function public.provision_registration_location_alerts() from public,anon,authenticated,service_role;
create trigger zz_registration_location_alerts after insert on auth.users for each row execute function public.provision_registration_location_alerts();
