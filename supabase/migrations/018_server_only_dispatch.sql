do $$
declare t text;
begin
 foreach t in array array['jobs','job_alerts','worker_locations','worker_profiles'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select,insert,update,delete on public.%I to service_role',t);
   if has_table_privilege('anon','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'select')
      or not has_table_privilege('service_role','public.'||t,'select') then raise exception 'Unexpected grants on %',t; end if;
 end loop;
end $$;
