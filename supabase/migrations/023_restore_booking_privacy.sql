-- Booking rows must never be readable or writable by public Data API clients.
-- Application routes use the server service role and enforce booking ownership.
alter table public.bookings enable row level security;
drop policy if exists "Service role full access" on public.bookings;
revoke all on public.bookings from public,anon,authenticated;
grant select,insert,update,delete on public.bookings to service_role;

-- Market price catalogue is public read-only; writes stay server-side.
alter table public.market_pricing enable row level security;
revoke insert,update,delete,truncate,references,trigger on public.market_pricing from public,anon,authenticated;
grant select on public.market_pricing to anon,authenticated;
grant select,insert,update,delete on public.market_pricing to service_role;
do $$ begin
 if has_table_privilege('anon','public.bookings','select') or has_table_privilege('authenticated','public.bookings','select') or has_table_privilege('anon','public.bookings','update') or has_table_privilege('authenticated','public.bookings','update') or has_table_privilege('anon','public.market_pricing','update') or has_table_privilege('authenticated','public.market_pricing','update') then raise exception 'Unexpected public grants';end if;
end $$;
