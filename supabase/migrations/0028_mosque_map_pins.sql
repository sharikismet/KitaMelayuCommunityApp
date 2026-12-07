-- Community-provided mosque location coordinates, separate from Google results.
create or replace function public.mosque_coordinates(_data jsonb)
returns jsonb language plpgsql immutable set search_path=public as $$
declare a text:=nullif(btrim(_data->>'latitude'),''); b text:=nullif(btrim(_data->>'longitude'),''); lat numeric; lng numeric;
begin
  if a is null or b is null or length(a)>24 or length(b)>24 or a !~ '^-?[0-9]{1,3}(\.[0-9]{1,12})?$' or b !~ '^-?[0-9]{1,3}(\.[0-9]{1,12})?$' then return null; end if;
  lat:=a::numeric; lng:=b::numeric;
  if lat not between -90 and 90 or lng not between -180 and 180 then return null; end if;
  return jsonb_build_object('latitude',lat,'longitude',lng);
end $$;
create or replace function public.service_validate(_module text,_data jsonb)
returns void language plpgsql stable as $$
declare d jsonb:=coalesce(_data,'{}'); schedule jsonb; field text; url text;
begin
  foreach field in array array['website','external_url','map_url','source_url'] loop
    url:=nullif(btrim(d->>field),'');
    if url is not null and (url !~* '^https?://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$' or url ~ '[[:cntrl:]]' or strpos(url,chr(92))>0) then
      raise exception 'External links must be valid HTTP or HTTPS URLs' using errcode='22023';
    end if;
  end loop;
  if _module='businesses' and coalesce(nullif(d->>'contact_email',''),nullif(d->>'contact_phone',''),nullif(d->>'website',''),'')='' then
    raise exception 'A business contact method is required' using errcode='22023';
  elsif _module='jobs' then
    if coalesce(d->>'external_url','')='' then raise exception 'A safe external application link is required' using errcode='22023'; end if;
    if nullif(d->>'expires_at','') is null or nullif(d->>'expires_at','')::timestamptz<=now() then raise exception 'Opportunity expiry must be in the future' using errcode='22023'; end if;
  elsif _module='heritage' and coalesce(d->>'evidence_kind','') not in ('documented','oral_history','personal_recollection') then
    raise exception 'Classify this as documented evidence, oral history or personal recollection' using errcode='22023';
  elsif _module='language' and coalesce(d->>'source_label','')='' then
    raise exception 'Sri Lankan Malay contributions require a source or contributor attribution' using errcode='22023';
  elsif _module='recipes' and (jsonb_array_length(coalesce(d->'ingredients','[]'))=0 or jsonb_array_length(coalesce(d->'instructions','[]'))=0) then
    raise exception 'Ingredients and preparation instructions are required' using errcode='22023';
  elsif _module='mosques' then
    if (nullif(btrim(d->>'latitude'),'') is not null or nullif(btrim(d->>'longitude'),'') is not null) and public.mosque_coordinates(d) is null then
      raise exception 'Enter both valid mosque latitude and longitude' using errcode='22023';
    end if;
    schedule:=d->'prayer_schedule';
    if schedule is not null and schedule<>'{}'::jsonb and coalesce(d->>'prayer_source','')='' then
      raise exception 'Prayer schedules require an identified reliable source or calculation method' using errcode='22023';
    end if;
  elsif _module='assistance' and coalesce(d->>'external_instructions','')='' then
    raise exception 'External contribution or volunteer instructions are required; Kita Melayu does not process funds' using errcode='22023';
  end if;
end $$;
create or replace function public.mosque_map_pins(_district text default '')
returns setof jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',e.id,'title',e.title,'district',e.district,'location',e.location,'verified',e.verified)
       || public.mosque_coordinates(e.data)
  from public.service_entries e
  where e.module='mosques' and e.status='approved' and (e.expires_at is null or e.expires_at>now())
    and (coalesce(_district,'')='' or e.district=_district)
    and public.mosque_coordinates(e.data) is not null
  order by e.title,e.id limit 1000
$$;
revoke all on function public.mosque_map_pins(text) from public,anon,authenticated;
grant execute on function public.mosque_map_pins(text) to anon,authenticated;
