-- Record a closure request and deactivate the account in one transaction.
-- Final data removal requires separate retention and payout review.
create table public.deletion_requests(
 user_id uuid primary key references public.users(id) on delete cascade,
 requested_at timestamptz not null default now(),
 reason text,
 status text not null default 'pending_review'
);
alter table public.deletion_requests enable row level security;
revoke all on public.deletion_requests from public,anon,authenticated;
grant select,insert,update,delete on public.deletion_requests to service_role;
create function public.kaizy_request_closure(p_user uuid,p_reason text)
returns text language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.users where id=p_user and is_active for update;
 if not found then return 'inactive'; end if;
 if exists(select 1 from public.bookings where (worker_id=p_user or hirer_id=p_user)
   and (status not in ('completed','confirmed','paid','refunded','cancelled')
   or (status in ('completed','confirmed','paid') and coalesce(payment_status,'') not in ('captured','released','refunded'))))
   or exists(select 1 from public.jobs where hirer_id=p_user and status='searching' and expires_at>now())
   or exists(select 1 from public.commissions where worker_id=p_user and status='pending' and amount>0)
 then return 'busy'; end if;
 insert into public.deletion_requests(user_id,reason) values(p_user,left(p_reason,500));
 update public.worker_profiles set is_online=false,is_available=false where id=p_user;
 update public.users set is_active=false,fcm_token=null,updated_at=now() where id=p_user;
 return 'pending_review';
end $$;
revoke all on function public.kaizy_request_closure(uuid,text) from public,anon,authenticated;
grant execute on function public.kaizy_request_closure(uuid,text) to service_role;
