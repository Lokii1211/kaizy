-- Only the server can select an address belonging to the authenticated user.
-- Serialize changes on the account row and lock the selected address.
create or replace function public.kaizy_set_default_address(p_user uuid,p_address uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.users where id=p_user and is_active for update;
  if not found then return false; end if;
  perform 1 from public.saved_locations where id=p_address and user_id=p_user for update;
  if not found then return false; end if;
  update public.saved_locations
    set is_default=(id=p_address),is_primary=(id=p_address)
    where user_id=p_user;
  return true;
end;
$$;
revoke all on function public.kaizy_set_default_address(uuid,uuid) from public,anon,authenticated;
grant execute on function public.kaizy_set_default_address(uuid,uuid) to service_role;
