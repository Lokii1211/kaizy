-- Recovery stores only keyed digests. Limits survive serverless cold starts.
create table public.account_recovery (
  account uuid primary key references public.users(id) on delete cascade,
  digest text, expires_at timestamptz, attempts integer not null default 0,
  window_start timestamptz not null default now(), sends integer not null default 0,
  sent_at timestamptz
);
alter table public.account_recovery enable row level security;
revoke all on public.account_recovery from public,anon,authenticated;
grant select,insert,update,delete on public.account_recovery to service_role;
create function public.request_account_recovery(p_phone text,p_digest text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare uid uuid; r public.account_recovery%rowtype;
begin
 if p_phone !~ '^[6-9][0-9]{9}$' or p_digest !~ '^[a-f0-9]{64}$' then return false; end if;
 select id into strict uid from public.users where phone in (p_phone,'+91'||p_phone) and is_active;
 insert into public.account_recovery(account) values(uid) on conflict do nothing;
 select * into r from public.account_recovery where account=uid for update;
 if r.sent_at>now()-interval '60 seconds' then return false; end if;
 if r.window_start<=now()-interval '1 hour' then r.window_start:=now(); r.sends:=0; end if;
 if r.sends>=3 then return false; end if;
 update public.account_recovery set digest=p_digest,expires_at=now()+interval '10 minutes',attempts=0,
  window_start=r.window_start,sends=r.sends+1,sent_at=now() where account=uid;
 return true;
exception when no_data_found or too_many_rows then return false;
end $$;

create function public.finish_account_recovery(p_phone text,p_digest text,p_email text,p_password_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare uid uuid; r public.account_recovery%rowtype;
begin
 select id into strict uid from public.users where phone in (p_phone,'+91'||p_phone) and is_active for update;
 select * into r from public.account_recovery where account=uid for update;
 if not found or r.digest is null or r.expires_at<=now() or r.attempts>=5 then return false; end if;
 update public.account_recovery set attempts=attempts+1 where account=uid;
 if r.digest is distinct from p_digest or p_email is null or p_password_hash is null then return false; end if;
 begin
   update public.users set email=coalesce(email,p_email),password_hash=p_password_hash,password_set_at=now(),updated_at=now()
   where id=uid and (email is null or lower(email)=p_email);
   if not found then return false; end if;
 exception when unique_violation then return false;
 end;
 update public.account_recovery set digest=null,expires_at=null where account=uid;
 return true;
exception when no_data_found or too_many_rows then return false;
end $$;
revoke all on function public.request_account_recovery(text,text), public.finish_account_recovery(text,text,text,text) from public,anon,authenticated;
grant execute on function public.request_account_recovery(text,text), public.finish_account_recovery(text,text,text,text) to service_role;
