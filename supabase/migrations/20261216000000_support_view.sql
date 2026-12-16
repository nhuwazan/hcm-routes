-- Support view: the creator (Command Centre) can open any business's admin and, when they choose, make changes.
create policy drivers_creator_all on public.drivers for all to authenticated using (is_creator()) with check (is_creator());
create policy stops_creator_all on public.stops for all to authenticated using (is_creator()) with check (is_creator());
create policy routes_creator_all on public.routes for all to authenticated using (is_creator()) with check (is_creator());

create or replace function public.cc_update_settings(p_id uuid, p_name text, p_settings jsonb, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Not allowed'; end if;
  update businesses set name = coalesce(nullif(p_name, ''), name), settings = coalesce(p_settings, settings),
    phone = coalesce(p_phone, phone) where id = p_id;
end $$;
revoke execute on function public.cc_update_settings(uuid, text, jsonb, text) from public, anon;
grant execute on function public.cc_update_settings(uuid, text, jsonb, text) to authenticated;
