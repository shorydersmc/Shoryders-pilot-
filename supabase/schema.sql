-- SHO RYDERS MC Arizona — Supabase schema (officers pilot)
-- Paste this whole file into Supabase Dashboard > SQL Editor > New query > Run.
-- Safe to re-run: tables use IF NOT EXISTS. Review policies before full launch.
-- Privacy model:
--   * Members see only their own balance/ledger.
--   * President, Vice President, Sergeant at Arms, Treasurer (+ full admin)
--     see everybody's dues status.
--   * Emergency contacts + government names: officers only.
--   * Prospects/hang-arounds: events, rides, own dues only. No vault,
--     no announcements.
-- NOTE: starter policies below assume Supabase Auth users linked to
-- members.auth_user_id. Tighten with officer-role checks before inviting
-- the full roster. The service-role key must never ship in the web app.

create extension if not exists pgcrypto;

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,                 -- Supabase Auth user, once invited
  road_name text,                           -- required for active/retired
  gov_name text,                            -- officers-only; required prospect/hang-around
  title text not null default 'Member',     -- President/VP/Secretary/Treasurer/Sergeant at Arms/Road Captain/Member/Retired member/Prospect/Hang-around
  secondary_title text,                     -- optional second office (e.g. LL: Vice President + Treasurer)
  status text not null default 'active' check (status in ('active','retired','prospect','hang-around')),
  phone text not null,
  email text,
  emergency_name text not null,             -- officers-only
  emergency_phone text not null,            -- officers-only
  emergency_relationship text not null,     -- officers-only
  birthday date, club_anniversary date, about text,
  blood_type text, allergies text,          -- officers-only emergency card
  prospect_dues numeric(10,2),              -- variable per prospect (Treasurer sets)
  sponsor_id uuid references public.members(id),
  prospect_since date,
  full_admin boolean not null default false, -- Quix
  balance numeric(10,2) not null default 0, -- + ahead (green), - behind (red), 0 current (white)
  created_at timestamptz not null default now()
);

alter table public.members add column if not exists secondary_title text;

create table if not exists public.dues_ledger (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  amount numeric(10,2) not null,            -- + payment/credit, - charge/late fee/fine
  kind text not null default 'dues',        -- dues/late_fee/fine/payment/credit
  note text, created_by uuid references public.members(id),
  created_at timestamptz not null default now()
);

create table if not exists public.payments_pending (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  amount numeric(10,2) not null,
  method text not null,                     -- Cash App / Zelle / cash / Apple Pay
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  confirmed_by uuid references public.members(id), -- Treasurer confirms
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null, starts_at timestamptz not null,
  location text, zoom_url text,
  mandatory boolean not null default false, -- meetings: Secretary/Pres/VP/SAA; runs: Road Captain
  kind text not null default 'event',       -- meeting/run/bike_night/charity
  created_by uuid references public.members(id),
  created_at timestamptz not null default now()
);

create table if not exists public.rsvps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  member_id uuid not null references public.members(id),
  status text not null check (status in ('going','maybe','cant')),
  unique (event_id, member_id)
);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  member_id uuid not null references public.members(id),
  present boolean not null default false,   -- Secretary marks
  marked_by uuid references public.members(id),
  unique (event_id, member_id)
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  motion text not null, details text,
  vote_type text not null default 'standard', -- standard / prospect_to_member (100% + President votes)
  yes int not null default 0, no int not null default 0, abstain int not null default 0,
  result text check (result in ('passed','did_not_pass','open')) default 'open',
  created_at timestamptz not null default now()
);

create table if not exists public.vote_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  vote_id uuid not null references public.votes(id) on delete cascade,
  member_id uuid not null references public.members(id),
  acknowledged_at timestamptz not null default now(),
  unique (vote_id, member_id)
);

create table if not exists public.minutes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events(id),
  title text not null, body text not null,  -- clean notes + action items
  transcript text, audio_url text,          -- Supabase Storage, if recorded
  sent_to_active boolean not null default false,
  created_by uuid references public.members(id), -- Secretary (Pres/VP can step in)
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null, body text not null,  -- President/Secretary/full admin post
  created_by uuid references public.members(id),
  created_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null, category text,       -- bylaws/rules/forms/other
  storage_path text,                        -- Supabase Storage path (vault bucket)
  uploaded_by uuid references public.members(id), -- officers upload/manage
  created_at timestamptz not null default now()
  -- Vault access: active + retired members only. No prospect/hang-around.
);

create table if not exists public.suspensions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  reason text not null, starts_on date not null, ends_on date,
  created_by uuid references public.members(id), -- SAA/President/VP only
  created_at timestamptz not null default now()
);

create table if not exists public.fines (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  amount numeric(10,2) not null, reason text,
  status text not null default 'requested'
    check (status in ('requested','approved','rejected','paid','waived')),
  -- Treasurer requests issue/waive/change/delete; BOTH President AND VP
  -- must approve before it takes effect. Marking paid is direct.
  president_approved boolean not null default false,
  vp_approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.mileage_logs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  miles numeric(10,1) not null,
  source text not null default 'manual',    -- manual/gps (web GPS pauses on screen lock)
  started_at timestamptz, ended_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members(id), -- null = broadcast
  kind text not null,                       -- dues_reminder/vote_passed/minutes/excel_import/event
  text text not null,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

-- Row Level Security: on for every table. Starter policies are
-- authenticated-read where the club rules allow it; writes stay
-- restricted and must be tightened to officer roles before launch.
alter table public.members enable row level security;
alter table public.dues_ledger enable row level security;
alter table public.payments_pending enable row level security;
alter table public.events enable row level security;
alter table public.rsvps enable row level security;
alter table public.attendance enable row level security;
alter table public.votes enable row level security;
alter table public.vote_acknowledgements enable row level security;
alter table public.minutes enable row level security;
alter table public.announcements enable row level security;
alter table public.documents enable row level security;
alter table public.suspensions enable row level security;
alter table public.fines enable row level security;
alter table public.mileage_logs enable row level security;
alter table public.alerts enable row level security;

-- Helper: is the signed-in user a dues viewer / officer / full admin?
create or replace function public.current_member()
returns public.members language sql stable security definer set search_path = public as
$$ select * from public.members where auth_user_id = auth.uid() limit 1 $$;

-- Starter policies (drop + recreate so the file is re-runnable).
do $$
declare t text;
begin
  foreach t in array array['members','dues_ledger','payments_pending','events','rsvps',
    'attendance','votes','vote_acknowledgements','minutes','announcements','documents',
    'suspensions','fines','mileage_logs','alerts']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
  end loop;
end $$;

-- Events/RSVPs: every signed-in member incl. prospects/hang-arounds.
create policy events_read on public.events for select to authenticated using (true);
create policy rsvps_read on public.rsvps for select to authenticated using (true);
create policy rsvps_write on public.rsvps for all to authenticated
  using (member_id = (select id from public.current_member()))
  with check (member_id = (select id from public.current_member()));

-- Own balance/ledger/payments/mileage/alerts; dues viewers see all dues.
create policy dues_ledger_read on public.dues_ledger for select to authenticated using (
  member_id = (select id from public.current_member())
  or (select full_admin or title in ('President','Vice President','Sergeant at Arms','Treasurer')
      or secondary_title in ('President','Vice President','Sergeant at Arms','Treasurer')
      from public.current_member()));
create policy payments_pending_read on public.payments_pending for select to authenticated using (
  member_id = (select id from public.current_member())
  or (select full_admin or title = 'Treasurer' or secondary_title = 'Treasurer' from public.current_member()));
create policy mileage_logs_read on public.mileage_logs for select to authenticated using (true);
create policy mileage_logs_write on public.mileage_logs for all to authenticated
  using (member_id = (select id from public.current_member()))
  with check (member_id = (select id from public.current_member()));
create policy alerts_read on public.alerts for select to authenticated using (
  member_id is null or member_id = (select id from public.current_member()));

-- Members directory: signed-in members can read basic rows. IMPORTANT:
-- gov_name / emergency_* / blood_type / allergies must be moved behind an
-- officers-only view or column grants before full launch — do not expose
-- them to prospects. Starter policy keeps the pilot moving; tighten next.
create policy members_read on public.members for select to authenticated using (
  (select status from public.current_member()) in ('active','retired')
  or id = (select id from public.current_member()));

-- Announcements, minutes, votes, vault: active/retired only (no prospects).
create policy announcements_read on public.announcements for select to authenticated using (
  (select status from public.current_member()) in ('active','retired'));
create policy minutes_read on public.minutes for select to authenticated using (
  (select status from public.current_member()) in ('active','retired'));
create policy votes_read on public.votes for select to authenticated using (
  (select status from public.current_member()) in ('active','retired'));
create policy documents_read on public.documents for select to authenticated using (
  (select status from public.current_member()) in ('active','retired'));
create policy attendance_read on public.attendance for select to authenticated using (
  (select status from public.current_member()) in ('active','retired'));
create policy suspensions_read on public.suspensions for select to authenticated using (
  (select status from public.current_member()) in ('active','retired'));
create policy fines_read on public.fines for select to authenticated using (
  member_id = (select id from public.current_member())
  or (select full_admin or title in ('President','Vice President','Sergeant at Arms','Treasurer')
      or secondary_title in ('President','Vice President','Sergeant at Arms','Treasurer')
      from public.current_member()));
create policy vote_acknowledgements_read on public.vote_acknowledgements
  for select to authenticated using (true);
create policy vote_acknowledgements_write on public.vote_acknowledgements
  for all to authenticated
  using (member_id = (select id from public.current_member()))
  with check (member_id = (select id from public.current_member()));

-- Writes not listed above (events, members, minutes, announcements,
-- documents, suspensions, fines, ledger) intentionally have NO permissive
-- policy yet: add officer-role policies (Secretary roster + Pres/VP
-- approval, Treasurer finance, Road Captain runs, SAA suspensions)
-- during Supabase wiring. Until then only the service role can write.

-- Seed: Quix full admin (fill phone before inviting officers).
insert into public.members (road_name, title, status, phone, emergency_name,
  emergency_phone, emergency_relationship, full_admin)
select 'Quix', 'Member', 'active', '', '', '', '', true
where not exists (select 1 from public.members where road_name = 'Quix');
