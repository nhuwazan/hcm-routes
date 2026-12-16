-- Mid-day changes: a claim can be cancelled without re-planning everyone's day.
alter table public.stops drop constraint if exists stops_status_check;
alter table public.stops add constraint stops_status_check check (status in ('pending', 'done', 'cancelled'));

-- "What's new" announcements: written in the Command Centre, shown to business admins.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  audience uuid[],              -- null = every business
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists ann_creator_all on public.announcements;
create policy ann_creator_all on public.announcements for all to authenticated using (is_creator()) with check (is_creator());
drop policy if exists ann_owner_read on public.announcements;
create policy ann_owner_read on public.announcements for select to authenticated
  using (active and my_business() is not null and (audience is null or my_business() = any (audience)));
grant select, insert, update, delete on public.announcements to authenticated;

-- a first one, saved switched off so you can check the wording before clients see it
insert into public.announcements (title, body, active)
select 'Mid-day changes now update your inspectors automatically',
  'Cancel a claim or add a new one during the day and only that inspector''s route changes. Their link refreshes by itself within a minute and shows "Your route was updated by the office". No need to re-plan the day or resend links.',
  false
where not exists (select 1 from public.announcements);
