alter table public.bookings add column if not exists checkout_mode text check(checkout_mode in ('cash','test','dummy','live')),
  add column if not exists cash_requested_at timestamptz,add column if not exists cash_confirmed_at timestamptz;
-- Serialize checks for competing scheduled requests on the same worker.
create or replace function public.kaizy_check_slot() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.worker_id is null or new.scheduled_for is null or new.status in ('cancelled','refunded') then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.worker_id::text,0));
 if exists(select from public.bookings b where b.worker_id=new.worker_id and b.id<>new.id
  and b.status not in ('cancelled','refunded') and b.scheduled_for between new.scheduled_for-interval '2 hours' and new.scheduled_for+interval '2 hours')
 then raise exception 'Worker already scheduled' using errcode='23P01'; end if;
 return new;
end $$;
revoke all on function public.kaizy_check_slot() from public,anon,authenticated;
create trigger kaizy_schedule_guard before insert or update of scheduled_for,worker_id on public.bookings
for each row execute function public.kaizy_check_slot();
