-- Additive operations console. Founder membership is deliberately empty on deployment.
create table if not exists public.ops_admin_members (
 user_id uuid primary key references public.users(id), created_at timestamptz not null default now()
);
create table if not exists public.ops_cases (
 id uuid primary key, requester_id uuid not null references public.users(id),
 booking_id uuid references public.bookings(id), category text not null check(category in ('quality','incomplete','noshow','overcharge','damage','other','bug')),
 description text not null check(char_length(description) between 10 and 4000),
 status text not null default 'open' check(status in ('open','in_review','resolved')),
 response text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(category='bug' or booking_id is not null)
);
create index if not exists ops_cases_requester_idx on public.ops_cases(requester_id,created_at desc);
create index if not exists ops_cases_status_idx on public.ops_cases(status,created_at desc);
create table if not exists public.ops_worker_reviews (
 worker_id uuid primary key references public.worker_profiles(id),
 status text not null check(status in ('reviewed','needs_follow_up')),
 note text not null, reviewed_at timestamptz not null default now()
);
create table if not exists public.ops_audit (
 id bigint generated always as identity primary key, actor_id uuid not null references public.users(id),
 entity_type text not null check(entity_type in ('case','worker')), entity_id uuid not null,
 previous_status text, new_status text not null, note text not null, created_at timestamptz not null default now()
);
do $$
declare t text;
begin
 foreach t in array array['ops_admin_members','ops_cases','ops_worker_reviews','ops_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
  execute format('grant select, insert, update on public.%I to service_role',t);
 end loop;
end $$;
revoke insert, update on public.ops_admin_members from service_role;
revoke update on public.ops_audit from service_role;
grant usage, select on sequence public.ops_audit_id_seq to service_role;

create or replace function public.kaizy_ops_create_case(p_actor uuid,p_id uuid,p_booking uuid,p_category text,p_description text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.ops_cases;
begin
 if not exists(select 1 from users where id=p_actor and is_active) then return jsonb_build_object('error','forbidden'); end if;
 if p_id is null or p_category not in ('quality','incomplete','noshow','overcharge','damage','other','bug') or p_category is null or char_length(trim(p_description)) not between 10 and 4000 or p_description is null then return jsonb_build_object('error','invalid'); end if;
 if p_category<>'bug' and p_booking is null then return jsonb_build_object('error','invalid'); end if;
 if p_booking is not null and not exists(select 1 from bookings where id=p_booking and (hirer_id=p_actor or worker_id=p_actor)) then return jsonb_build_object('error','forbidden'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,0));
 select * into c from ops_cases where id=p_id;
 if found then
  if c.requester_id=p_actor and c.booking_id is not distinct from p_booking and c.category=p_category and c.description=trim(p_description) then return jsonb_build_object('id',c.id,'status',c.status,'reused',true); end if;
  return jsonb_build_object('error','conflict');
 end if;
 if (select count(*) from ops_cases where requester_id=p_actor and created_at>now()-interval '1 day')>=15 then return jsonb_build_object('error','rate_limit'); end if;
 insert into ops_cases(id,requester_id,booking_id,category,description) values(p_id,p_actor,p_booking,p_category,trim(p_description)) on conflict(id) do nothing returning * into c;
 if not found then return jsonb_build_object('error','conflict'); end if;
 return jsonb_build_object('id',c.id,'status',c.status);
end $$;

create or replace function public.kaizy_ops_case_decide(p_actor uuid,p_id uuid,p_expected text,p_status text,p_note text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.ops_cases;
begin
 if not exists(select 1 from ops_admin_members m join users u on u.id=m.user_id where m.user_id=p_actor and u.is_active) then return jsonb_build_object('error','forbidden'); end if;
 if p_status is null or p_status not in ('in_review','resolved') or p_note is null or char_length(trim(p_note)) not between 3 and 2000 then return jsonb_build_object('error','invalid'); end if;
 select * into c from ops_cases where id=p_id for update;
 if not found then return jsonb_build_object('error','missing'); end if;
 if c.status is distinct from p_expected or c.status='resolved' or c.status=p_status then return jsonb_build_object('error','conflict'); end if;
 update ops_cases set status=p_status,response=trim(p_note),updated_at=now() where id=p_id;
 insert into ops_audit(actor_id,entity_type,entity_id,previous_status,new_status,note) values(p_actor,'case',p_id,c.status,p_status,trim(p_note));
 return jsonb_build_object('id',p_id,'status',p_status);
end $$;

create or replace function public.kaizy_ops_worker_review(p_actor uuid,p_worker uuid,p_expected text,p_status text,p_note text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare previous text;
begin
 if not exists(select 1 from ops_admin_members m join users u on u.id=m.user_id where m.user_id=p_actor and u.is_active) then return jsonb_build_object('error','forbidden'); end if;
 if p_status is null or p_status not in ('reviewed','needs_follow_up') or p_note is null or char_length(trim(p_note)) not between 3 and 2000 then return jsonb_build_object('error','invalid'); end if;
 perform 1 from worker_profiles where id=p_worker for update;
 if not found then return jsonb_build_object('error','missing'); end if;
 select status into previous from ops_worker_reviews where worker_id=p_worker;
 if coalesce(previous,'unreviewed') is distinct from p_expected then return jsonb_build_object('error','conflict'); end if;
 insert into ops_worker_reviews(worker_id,status,note) values(p_worker,p_status,trim(p_note)) on conflict(worker_id) do update set status=excluded.status,note=excluded.note,reviewed_at=now();
 insert into ops_audit(actor_id,entity_type,entity_id,previous_status,new_status,note) values(p_actor,'worker',p_worker,coalesce(previous,'unreviewed'),p_status,trim(p_note));
 return jsonb_build_object('id',p_worker,'status',p_status);
end $$;

create or replace function public.kaizy_ops_overview(p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from ops_admin_members m join users u on u.id=m.user_id where m.user_id=p_actor and u.is_active) then return jsonb_build_object('error','forbidden'); end if;
 return jsonb_build_object(
 'users',(select jsonb_build_object('workers',count(*) filter(where user_type='worker'),'customers',count(*) filter(where user_type='hirer'),'total',count(*)) from users where is_active),
 'online',(select count(*) from worker_profiles w join users u on u.id=w.id where u.is_active and w.is_online and w.is_available),
 'bookings',(select jsonb_build_object('total',count(*),'today',count(*) filter(where created_at>=(date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')),'completed',count(*) filter(where status in ('completed','confirmed','paid')),'active',count(*) filter(where status in ('pending','scheduled','matched','accepted','en_route','arrived','quote_sent','quote_rejected','in_progress')),'cancelled',count(*) filter(where status in ('cancelled','refunded'))) from bookings),
 'commission',(select jsonb_build_object('ledger30d',coalesce(sum(amount) filter(where created_at>=now()-interval '30 days'),0),'collected30d',coalesce(sum(amount) filter(where status='paid' and paid_at>=now()-interval '30 days'),0),'outstanding',coalesce(sum(amount) filter(where status='pending'),0)) from commissions),
 'cases',(select jsonb_build_object('open',count(*) filter(where status='open'),'in_review',count(*) filter(where status='in_review'),'resolved',count(*) filter(where status='resolved')) from ops_cases),
 'unreviewed',(select count(*) from worker_profiles w join users u on u.id=w.id left join ops_worker_reviews r on r.worker_id=w.id where u.is_active and r.worker_id is null),
 'attention',(select count(*) from bookings where status in ('completed','confirmed','paid') and coalesce(payment_status,'pending')='pending' and coalesce(checkout_mode,'')<>'test'),
 'cities',(select coalesce(jsonb_agg(to_jsonb(city_stats) order by city_stats.workers desc,city_stats.city),'[]'::jsonb) from (select coalesce(nullif(trim(u.city),''),'Not set') city,count(*) workers,count(*) filter(where w.is_online and w.is_available) online from worker_profiles w join users u on u.id=w.id where u.is_active group by 1 order by count(*) desc,1 limit 100) city_stats),
 'generatedAt',now());
end $$;
revoke all on function public.kaizy_ops_create_case(uuid,uuid,uuid,text,text),public.kaizy_ops_case_decide(uuid,uuid,text,text,text),public.kaizy_ops_worker_review(uuid,uuid,text,text,text),public.kaizy_ops_overview(uuid) from public, anon, authenticated;
grant execute on function public.kaizy_ops_create_case(uuid,uuid,uuid,text,text),public.kaizy_ops_case_decide(uuid,uuid,text,text,text),public.kaizy_ops_worker_review(uuid,uuid,text,text,text),public.kaizy_ops_overview(uuid) to service_role;
