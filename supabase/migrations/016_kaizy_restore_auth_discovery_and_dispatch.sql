-- Compatibility migration for the restored Kaizy database (UUID job IDs).
-- Apply as a single transaction. Preserve existing accounts and legacy statuses.
set local lock_timeout = '5s';
set local search_path = public, pg_catalog;
alter table public.users
 add column if not exists email text,
 add column if not exists password_hash text,
 add column if not exists password_set_at timestamptz,
 add column if not exists onboarding_complete boolean default false,
 add column if not exists preferred_services jsonb,
 add column if not exists emergency_preference text,
 add column if not exists notify_nearby boolean,
 add column if not exists notification_prefs jsonb default '{}'::jsonb,
 add column if not exists avg_rating numeric,
 add column if not exists company_name text,
 add column if not exists phone_secondary text;
create unique index if not exists idx_users_email_unique on public.users(lower(email)) where email is not null;

-- A legacy account needs a separate verified recovery flow. Never allow
-- the old signup handler to claim it by providing a matching phone alone.
create or replace function public.guard_legacy_password() returns trigger
language plpgsql set search_path = '' as $$
begin
 if old.password_hash is null and new.password_hash is not null and current_user <> 'postgres' then
   raise exception 'Verified account recovery required' using errcode='42501';
 end if;
 return new;
end $$;
create trigger guard_legacy_password before update of password_hash on public.users
 for each row execute function public.guard_legacy_password();

create table if not exists public.saved_locations (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id),
 label text not null, address text not null, landmark text, latitude numeric, longitude numeric,
 is_primary boolean default false, is_default boolean default false, created_at timestamptz default now(),
 unique(user_id,label)
);
create table if not exists public.commissions (
 id uuid primary key default gen_random_uuid(), worker_id uuid not null references public.users(id),
 booking_id uuid not null references public.bookings(id), amount numeric not null check(amount>=0),
 job_amount numeric, status text default 'pending' check(status in ('pending','paid')),
 created_at timestamptz default now(), paid_at timestamptz, unique(worker_id,booking_id)
);
alter table public.worker_profiles
 add column if not exists service_radius_km integer default 10,
 add column if not exists verification_lvl integer default 0,
 add column if not exists cert_verified boolean default false,
 add column if not exists availability_days jsonb,
 add column if not exists available_from text,
 add column if not exists available_to text,
 add column if not exists night_available boolean default false,
 add column if not exists last_liveness_verified_at timestamptz;
alter table public.jobs
 add column if not exists landmark text,
 add column if not exists scheduled_for timestamptz,
 drop constraint if exists jobs_job_type_check,
 add constraint jobs_job_type_check check(job_type in ('sos','instant','later','scheduled','emergency')),
 drop constraint if exists jobs_status_check,
 add constraint jobs_status_check check(status in ('searching','accepted','booked','matched','in_progress','completed','cancelled','no_workers','expired','reassigning','no_replacement'));
alter table public.job_alerts
 add column if not exists round integer default 1,
 add column if not exists created_at timestamptz default now(),
 add column if not exists payout_amount numeric,
 alter column status set default 'pending',
 drop constraint if exists job_alerts_status_check,
 add constraint job_alerts_status_check check(status in ('sent','pending','viewed','accepted','declined','expired','missed'));
alter table public.bookings
 add column if not exists visit_charge numeric,
 add column if not exists hirer_price numeric,
 add column if not exists scheduled_for timestamptz,
 add column if not exists worker_diagnosis text,
 add column if not exists diagnosis_note text,
 add column if not exists before_photos text[],
 add column if not exists worker_quote numeric,
 add column if not exists parts_cost numeric default 0,
 add column if not exists auto_release_at timestamptz,
 add column if not exists departed_at timestamptz,
 add column if not exists confirmed_at timestamptz,
 add column if not exists quote_sent_at timestamptz,
 add column if not exists quote_approved_at timestamptz,
 drop constraint if exists bookings_status_check,
 add constraint bookings_status_check check(status in ('pending','matched','scheduled','accepted','en_route','arrived','quote_sent','quote_approved','quote_rejected','working','in_progress','completed','confirmed','paid','disputed','cancelled','refunded','reassigning'));
create unique index if not exists kaizy_single_job_earning on public.earnings(booking_id) where type='job_payment';
create index if not exists kaizy_active_alerts on public.job_alerts(worker_id,status,expires_at);
create index if not exists kaizy_alerts_by_job on public.job_alerts(job_id);

-- Protect account, financial, notification and internal records. The app
-- uses server-side session cookies, not Supabase Auth browser sessions.
do $$
declare t text;
begin
 foreach t in array array['users','otp_codes','audit_log','earnings','payments','saved_locations','commissions','commission_ledger','notifications','messages','dispatch_sessions','tracking_sessions','worker_skills','worker_pricing','pricing_rules','reviews'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;
alter table public.market_pricing enable row level security;
create policy kaizy_read_prices on public.market_pricing for select to anon,authenticated using(true);
grant select on public.market_pricing to anon,authenticated;

create or replace function public.get_nearby_workers(
 user_lat numeric, user_lng numeric, trade_filter text default null, radius_km integer default 20
) returns table(id uuid,name text,profile_photo text,trade_primary text,avg_rating numeric,
 total_jobs integer,verification_lvl integer,is_online boolean,upi_id text,starting_price numeric,
 cheapest_service text,distance_km numeric,eta_minutes integer,latitude numeric,longitude numeric)
language sql stable security invoker set search_path='' as $$
 with nearby as (
  select w.*,u.name as worker_name,u.profile_photo as photo,
    6371 * acos(greatest(-1.0,least(1.0,
      cos(radians(user_lat))*cos(radians(w.latitude))*cos(radians(w.longitude-user_lng))
      +sin(radians(user_lat))*sin(radians(w.latitude))))) as km
  from public.worker_profiles w join public.users u on u.id=w.id
  where w.is_online and w.is_available and u.is_active and u.user_type='worker'
   and w.latitude between -90 and 90 and w.longitude between -180 and 180
   and user_lat between -90 and 90 and user_lng between -180 and 180
   and (nullif(trade_filter,'') is null or w.trade_primary=trade_filter)
 )
 select n.id,n.worker_name::text,n.photo::text,n.trade_primary::text,n.avg_rating::numeric,
 n.total_jobs::int,greatest(coalesce(n.verification_lvl,0),case when n.aadhaar_verified then 1 else 0 end),
 n.is_online,null::text,coalesce(pr.price_min,n.rate_hourly)::numeric,pr.display_name::text,
 round(n.km::numeric,1),ceil(n.km/0.5)::int,n.latitude::numeric,n.longitude::numeric
 from nearby n left join lateral (
  select wp.price_min,mp.display_name from public.worker_pricing wp
  left join public.market_pricing mp on mp.problem_type=wp.problem_type and mp.trade=wp.trade
  where wp.worker_id=n.id and wp.trade=n.trade_primary order by wp.price_min limit 1
 ) pr on true
 where n.km<=radius_km and radius_km>0 order by n.km,n.id limit 20
$$;
revoke all on function public.get_nearby_workers(numeric,numeric,text,integer) from public,anon,authenticated;
grant execute on function public.get_nearby_workers(numeric,numeric,text,integer) to service_role;

-- Serialize all acceptances on the parent job before locking child alerts.
create or replace function public.accept_job_atomic(p_alert_id uuid, p_worker_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.jobs%rowtype; a public.job_alerts%rowtype; b uuid; code text; visit numeric;
begin
 select x.* into j from public.jobs x join public.job_alerts y on x.id=y.job_id
 where y.id=p_alert_id and y.worker_id=p_worker_id for update of x;
 if not found or j.hirer_id is null or j.hirer_id=p_worker_id or j.status is distinct from 'searching'
    or j.expires_at<=clock_timestamp() then
   return jsonb_build_object('success',false,'reason','unavailable');
 end if;
 select * into a from public.job_alerts where id=p_alert_id and worker_id=p_worker_id and job_id=j.id for update;
 if not found or a.status is null or a.status not in ('pending','sent') or a.expires_at is null
    or a.expires_at<=clock_timestamp() or not exists(select 1 from public.users where id=p_worker_id and user_type='worker' and is_active)
    or exists(select 1 from public.bookings where job_id=j.id and status<>'cancelled') then
   return jsonb_build_object('success',false,'reason','expired_or_taken');
 end if;
 code := lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,7))::bit(28)::integer % 9000) + 1000)::text,4,'0');
 visit := case when a.distance_km>7 then 119 when a.distance_km>=3 then 79 else 49 end;
 insert into public.bookings(job_id,hirer_id,worker_id,status,otp,visit_charge,platform_fee,scheduled_for,accepted_at)
 values(j.id,j.hirer_id,p_worker_id,'accepted',code,visit,5,coalesce(j.scheduled_for,j.scheduled_at),now()) returning id into b;
 update public.job_alerts set status=case when id=a.id then 'accepted' else 'expired' end,
 responded_at=now() where job_id=j.id and status in ('pending','sent');
 update public.jobs set status='booked' where id=j.id;
 update public.dispatch_sessions set status='accepted',accepted_by=p_worker_id where job_id=j.id::text;
 return jsonb_build_object('success',true,'booking_id',b,'job_id',j.id,'hirer_id',j.hirer_id);
end $$;
revoke all on function public.accept_job_atomic(uuid,uuid) from public,anon,authenticated;
grant execute on function public.accept_job_atomic(uuid,uuid) to service_role;

-- Self-test in a subtransaction. Roll back every fixture before committing DDL.
do $$
declare h uuid; w uuid; j uuid; a uuid; result jsonb;
begin
 begin
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'hirer',true) returning id into h;
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'worker',true) returning id into w;
 insert into public.worker_profiles(id,trade_primary,is_online,is_available,latitude,longitude)
 values(w,'qa_fixture',true,true,13.08,80.27);
 if not exists(select 1 from public.get_nearby_workers(13.08,80.27,'qa_fixture',15) where id=w)
 or exists(select 1 from public.get_nearby_workers(11.01,76.95,'qa_fixture',15) where id=w)
 then raise exception 'Nearby search check failed'; end if;
 insert into public.jobs(hirer_id,trade,job_type,urgency,status) values(h,'qa_fixture','sos','emergency','searching') returning id into j;
 insert into public.job_alerts(job_id,worker_id,status,payout_amount,expires_at) values(j,w,'pending',350,now()+interval '45 seconds') returning id into a;
 result:=public.accept_job_atomic(a,w);
 if (result->>'success') is distinct from 'true' or (public.accept_job_atomic(a,w)->>'success') is distinct from 'false'
 or (select count(*) from public.bookings where job_id=j)<>1 then raise exception 'Booking check failed'; end if;
 raise exception sqlstate 'ZX101' using message='Discard test fixtures';
 exception when sqlstate 'ZX101' then null;
 end;
end $$;
notify pgrst, 'reload schema';
