-- Read-only ACL regression; run against the deployed schema.
do $$ begin
 if not (select relrowsecurity from pg_class where oid='public.bookings'::regclass) then raise exception 'Booking RLS disabled'; end if;
 if has_table_privilege('anon','public.bookings','select') or has_table_privilege('authenticated','public.bookings','select') or has_table_privilege('anon','public.bookings','insert') or has_table_privilege('authenticated','public.bookings','insert') or has_table_privilege('anon','public.bookings','update') or has_table_privilege('authenticated','public.bookings','update') or has_table_privilege('anon','public.bookings','delete') or has_table_privilege('authenticated','public.bookings','delete') then raise exception 'Booking data exposed'; end if;
 if has_table_privilege('anon','public.market_pricing','update') or has_table_privilege('authenticated','public.market_pricing','update') or has_table_privilege('anon','public.market_pricing','insert') or has_table_privilege('authenticated','public.market_pricing','insert') or has_table_privilege('anon','public.market_pricing','delete') or has_table_privilege('authenticated','public.market_pricing','delete') then raise exception 'Pricing writes exposed'; end if;
 if exists(select 1 from unnest(array['select','insert','update','delete']) p where not has_table_privilege('service_role','public.bookings',p)) then raise exception 'Server access broken'; end if;
end $$;
select true as booking_privacy_pass;
