begin;
set local role service_role;
do $$
declare h uuid; other uuid; a uuid; b uuid; c uuid;
begin
 if has_function_privilege('anon','public.kaizy_set_default_address(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.kaizy_set_default_address(uuid,uuid)','EXECUTE') then raise exception 'Default RPC exposed'; end if;
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'hirer',true) returning id into h;
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'hirer',true) returning id into other;
 insert into public.saved_locations(user_id,label,address,is_default,is_primary) values(h,'Home','QA only',true,true) returning id into a;
 insert into public.saved_locations(user_id,label,address) values(h,'Work','QA only') returning id into b;
 insert into public.saved_locations(user_id,label,address,is_default,is_primary) values(other,'Home','QA only',true,true) returning id into c;
 if public.kaizy_set_default_address(h,c) then raise exception 'Cross-account default access'; end if;
 if not public.kaizy_set_default_address(h,b) then raise exception 'Set default failed'; end if;
 if (select count(*) from public.saved_locations where user_id=h and is_default)<>1 or not (select is_default and is_primary from public.saved_locations where id=b) then raise exception 'Default invariant'; end if;
 if not (select is_default from public.saved_locations where id=c) then raise exception 'Other account changed';end if;
 if not public.kaizy_set_default_address(h,a) then raise exception 'Switch default failed';end if;
end $$;
select true as default_address_isolation_pass;
rollback;
