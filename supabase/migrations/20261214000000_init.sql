-- HCM Routes: multi-business schema.
-- Roles: creator (Command Centre), owner (business admin). Drivers have no login: they use a secret link token.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table public.features (
  key text primary key,
  name text not null,
  description text not null default '',
  default_on boolean not null default false,
  sort int not null default 0
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  features jsonb not null default '{}'::jsonb,           -- per-business overrides: {"key": true/false}
  settings jsonb not null default '{"startTime":"06:00","endTime":"17:00","serviceMin":20,"balance":1,"country":"AU","region":"","perLink":9,"depot":null}'::jsonb,
  branding jsonb not null default '{}'::jsonb,           -- {"appName","logo","primary","accent","bg"} set in the Command Centre
  contact_email text,
  contact_name text,
  phone text,
  activated_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  business_id uuid references public.businesses (id) on delete set null,
  role text not null default 'owner' check (role in ('creator', 'owner')),
  email text,
  full_name text,
  created_at timestamptz not null default now()
);

create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  phone text default '',
  home_address text not null default '',
  home_lat double precision,
  home_lng double precision,
  start_from text not null default 'home' check (start_from in ('home', 'depot')),
  max_stops int,
  active boolean not null default true,
  link_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  link_enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.drivers (business_id);

create table public.stops (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  day date not null,
  rego text not null,
  address text not null,
  lat double precision,
  lng double precision,
  notes text default '',
  pinned_driver_id uuid references public.drivers (id) on delete set null,   -- set by the business: this driver must do it
  driver_id uuid references public.drivers (id) on delete set null,          -- result of planning
  seq int,
  eta_min int,                                                               -- planned arrival, minutes after midnight
  status text not null default 'pending' check (status in ('pending', 'done')),
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.stops (business_id, day);
create index on public.stops (driver_id, day);

-- one row per driver per planned day
create table public.routes (
  business_id uuid not null references public.businesses (id) on delete cascade,
  day date not null,
  driver_id uuid not null references public.drivers (id) on delete cascade,
  start_point jsonb not null,          -- {"a": address, "p": [lat, lng]}
  home_point jsonb not null,
  legs jsonb not null default '[]',    -- seconds per leg
  km numeric not null default 0,
  finish_min int,
  service_min int not null default 20,
  driver_order jsonb,                  -- order chosen by the driver, list of stop ids
  driver_here jsonb,                   -- last re-optimise location [lat, lng]
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (business_id, day, driver_id)
);

-- ---------- helpers ----------
create or replace function public.is_creator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid() and role = 'creator');
$$;

create or replace function public.my_business() returns uuid
language sql stable security definer set search_path = public as $$
  select p.business_id from profiles p join businesses b on b.id = p.business_id
  where p.user_id = auth.uid() and b.status = 'active';
$$;

-- ---------- sign-up: every new user gets a pending business ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare bid uuid;
begin
  insert into businesses (name, contact_email, contact_name, phone)
  values (coalesce(nullif(new.raw_user_meta_data ->> 'business_name', ''), 'New business'), new.email,
          new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'phone')
  returning id into bid;
  insert into profiles (user_id, business_id, role, email, full_name)
  values (new.id, bid, 'owner', new.email, new.raw_user_meta_data ->> 'full_name');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- row level security ----------
alter table public.features enable row level security;
alter table public.businesses enable row level security;
alter table public.profiles enable row level security;
alter table public.drivers enable row level security;
alter table public.stops enable row level security;
alter table public.routes enable row level security;

create policy features_read on public.features for select to authenticated using (true);
create policy features_creator on public.features for all to authenticated using (is_creator()) with check (is_creator());

create policy profiles_self on public.profiles for select to authenticated using (user_id = auth.uid() or is_creator());

-- owners can see their own business even while pending (to show "waiting for activation")
create policy biz_read on public.businesses for select to authenticated
  using (is_creator() or id = (select business_id from profiles where user_id = auth.uid()));
create policy biz_creator on public.businesses for update to authenticated using (is_creator()) with check (is_creator());
create policy biz_creator_del on public.businesses for delete to authenticated using (is_creator());

create policy drivers_owner on public.drivers for all to authenticated
  using (business_id = my_business()) with check (business_id = my_business());
create policy drivers_creator on public.drivers for select to authenticated using (is_creator());

create policy stops_owner on public.stops for all to authenticated
  using (business_id = my_business()) with check (business_id = my_business());
create policy stops_creator on public.stops for select to authenticated using (is_creator());

create policy routes_owner on public.routes for all to authenticated
  using (business_id = my_business()) with check (business_id = my_business());
create policy routes_creator on public.routes for select to authenticated using (is_creator());

-- owners change their business name and settings through this function only (not status or features)
create or replace function public.update_my_business(p_name text, p_settings jsonb, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare bid uuid := my_business();
begin
  if bid is null then raise exception 'Business is not active'; end if;
  update businesses set name = coalesce(nullif(p_name, ''), name), settings = coalesce(p_settings, settings),
    phone = coalesce(p_phone, phone) where id = bid;
end $$;

-- ---------- driver access by link token (no login) ----------
create or replace function public.driver_day(p_token text, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d drivers; b businesses; r routes; result jsonb;
begin
  select * into d from drivers where link_token = p_token and link_enabled and active;
  if not found then return jsonb_build_object('error', 'link'); end if;
  select * into b from businesses where id = d.business_id;
  if b.status <> 'active' then return jsonb_build_object('error', 'business'); end if;
  select * into r from routes where driver_id = d.id and day = p_day;
  result := jsonb_build_object(
    'business', b.name, 'branding', b.branding, 'driver', d.name, 'day', p_day,
    'features', b.features, 'route', case when r.driver_id is null then null else jsonb_build_object(
      'start', r.start_point, 'home', r.home_point, 'fin', r.finish_min, 'svc', r.service_min,
      'order', r.driver_order, 'here', r.driver_here, 'sent', r.sent_at) end,
    'stops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'r', s.rego, 'a', s.address, 'n', s.notes,
        'p', jsonb_build_array(s.lat, s.lng), 't', s.eta_min, 'seq', s.seq, 'status', s.status, 'done_at', s.done_at) order by s.seq)
      from stops s where s.driver_id = d.id and s.day = p_day and r.driver_id is not null), '[]'::jsonb));
  return result;
end $$;

create or replace function public.driver_set_done(p_token text, p_stop uuid, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
declare d drivers;
begin
  select * into d from drivers where link_token = p_token and link_enabled and active;
  if not found then raise exception 'Link not valid'; end if;
  update stops set status = case when p_done then 'done' else 'pending' end,
    done_at = case when p_done then now() else null end
  where id = p_stop and driver_id = d.id
    and exists (select 1 from businesses b where b.id = d.business_id and b.status = 'active');
end $$;

create or replace function public.driver_set_order(p_token text, p_day date, p_order jsonb, p_here jsonb, p_etas jsonb, p_fin int)
returns void language plpgsql security definer set search_path = public as $$
declare d drivers;
begin
  select * into d from drivers where link_token = p_token and link_enabled and active;
  if not found then raise exception 'Link not valid'; end if;
  update routes set driver_order = p_order, driver_here = coalesce(p_here, driver_here),
    finish_min = coalesce(p_fin, finish_min), updated_at = now()
  where driver_id = d.id and day = p_day;
  if p_etas is not null then
    update stops s set eta_min = (p_etas ->> s.id::text)::int
    where s.driver_id = d.id and s.day = p_day and p_etas ? s.id::text;
  end if;
end $$;

-- ---------- Command Centre ----------
create or replace function public.cc_set_business(p_id uuid, p_status text, p_features jsonb, p_branding jsonb default null, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Not allowed'; end if;
  update businesses set status = coalesce(p_status, status), features = coalesce(p_features, features),
    branding = coalesce(p_branding, branding), name = coalesce(nullif(p_name, ''), name),
    activated_at = case when p_status = 'active' and activated_at is null then now() else activated_at end
  where id = p_id;
end $$;

create or replace function public.cc_overview()
returns table (id uuid, name text, status text, features jsonb, branding jsonb, contact_email text, contact_name text, phone text,
  created_at timestamptz, activated_at timestamptz, drivers bigint, stops_30d bigint, done_30d bigint, last_activity timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Not allowed'; end if;
  return query select b.id, b.name, b.status, b.features, b.branding, b.contact_email, b.contact_name, b.phone, b.created_at, b.activated_at,
    (select count(*) from drivers d where d.business_id = b.id),
    (select count(*) from stops s where s.business_id = b.id and s.day > current_date - 30),
    (select count(*) from stops s where s.business_id = b.id and s.day > current_date - 30 and s.status = 'done'),
    (select max(s.created_at) from stops s where s.business_id = b.id)
  from businesses b
  where not exists (select 1 from profiles p where p.business_id = b.id and p.role = 'creator')
  order by (b.status = 'pending') desc, b.created_at desc;
end $$;

-- table permissions (newer Supabase projects don't grant these automatically; row level security still applies)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.drivers, public.stops, public.routes to authenticated;
grant select on public.profiles, public.businesses to authenticated;
grant update, delete on public.businesses to authenticated;
grant select, insert, update, delete on public.features to authenticated;

-- function permissions
revoke execute on all functions in schema public from public, anon;
grant execute on function public.driver_day(text, date), public.driver_set_done(text, uuid, boolean),
  public.driver_set_order(text, date, jsonb, jsonb, jsonb, int) to anon, authenticated;
grant execute on function public.is_creator(), public.my_business(), public.update_my_business(text, jsonb, text),
  public.cc_set_business(uuid, text, jsonb, jsonb, text), public.cc_overview() to authenticated;

-- starting feature list (the creator can add more in the Command Centre)
insert into public.features (key, name, description, default_on, sort) values
  ('reports', 'Reports', 'Inspections, km and drive time by day, week, month and year.', true, 10),
  ('week_planning', 'Week planning', 'Load and plan a whole week from one spreadsheet.', true, 20),
  ('driver_reorder', 'Driver can change order', 'Drivers can move stops and re-optimise from where they are.', true, 30),
  ('live_progress', 'Live progress', 'See completed stops on the Routes page as drivers work.', true, 40),
  ('google_maps', 'Google Maps key', 'Business can use its own Google Maps API key for addresses and road times.', false, 50);

-- ---------- logos (white label) ----------
insert into storage.buckets (id, name, public) values ('logos', 'logos', true) on conflict (id) do nothing;
create policy logos_read on storage.objects for select using (bucket_id = 'logos');
create policy logos_creator_write on storage.objects for insert to authenticated with check (bucket_id = 'logos' and public.is_creator());
create policy logos_creator_update on storage.objects for update to authenticated using (bucket_id = 'logos' and public.is_creator());
create policy logos_creator_delete on storage.objects for delete to authenticated using (bucket_id = 'logos' and public.is_creator());
