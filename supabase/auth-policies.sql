-- SHO RYDERS MC Arizona — Supabase Auth + officer write policies
-- Run AFTER supabase/schema.sql, in Dashboard > SQL Editor > New query > Run.
-- Safe to re-run (policies/functions are dropped + recreated; grants repeat).
--
-- What this does:
--   * Grants the `authenticated` role table access (RLS still gates rows).
--     The anon/publishable key alone gets NOTHING (revoked below).
--   * Officer write policies per club rules. Privacy preserved:
--       - own balance/ledger only; President/VP/Sergeant at Arms/Treasurer
--         (+ Quix full admin) see all dues (dues_balances() function).
--       - gov_name / emergency_* / blood_type / allergies are NOT granted
--         as columns to authenticated; officers read them only through
--         officer_member_details().
--       - prospects/hang-arounds: events, rides, own dues/RSVP/mileage.
--         No vault, no announcements, no minutes, no votes, no directory.
--       - vault (documents): active + retired read; officers write.
--   * A signed-in user whose email matches a members row (auth_user_id
--     still null) may link that row to themselves — and nothing else.
--   * Roster writes go through upsert_member() (Secretary / President /
--     Vice President / full admin), so members cannot edit their own
--     title/status/balance directly. Profile self-edits: update_my_profile().
--
-- Before inviting officers: put each officer's email on their members row
-- (Dayone President tentative, LL/Latin Lover VP+Treasurer, Menace Sergeant
-- at Arms, Joker Secretary, Uncle EL Road Captain, Quix full admin), then
-- each officer creates their account in the app with that same email.

-- ---------- Helpers ----------
alter table public.members add column if not exists secondary_title text;

create or replace function public.my_member_id()
returns uuid language sql stable security definer set search_path = public as
$$ select id from public.members where auth_user_id = auth.uid() limit 1 $$;

create or replace function public.my_title()
returns text language sql stable security definer set search_path = public as
$$ select title from public.members where auth_user_id = auth.uid() limit 1 $$;

create or replace function public.my_secondary_title()
returns text language sql stable security definer set search_path = public as
$$ select secondary_title from public.members where auth_user_id = auth.uid() limit 1 $$;

create or replace function public.my_status()
returns text language sql stable security definer set search_path = public as
$$ select status from public.members where auth_user_id = auth.uid() limit 1 $$;

create or replace function public.is_full_admin()
returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select full_admin from public.members where auth_user_id = auth.uid() limit 1), false) $$;

create or replace function public.is_officer()
returns boolean language sql stable security definer set search_path = public as
$$ select public.is_full_admin()
   or public.my_title() in ('President','Vice President','Secretary','Treasurer','Sergeant at Arms','Road Captain')
   or public.my_secondary_title() in ('President','Vice President','Secretary','Treasurer','Sergeant at Arms','Road Captain') $$;

create or replace function public.is_dues_viewer()
returns boolean language sql stable security definer set search_path = public as
$$ select public.is_full_admin()
   or public.my_title() in ('President','Vice President','Sergeant at Arms','Treasurer')
   or public.my_secondary_title() in ('President','Vice President','Sergeant at Arms','Treasurer') $$;

create or replace function public.is_treasurer()
returns boolean language sql stable security definer set search_path = public as
$$ select public.is_full_admin() or public.my_title() = 'Treasurer'
   or public.my_secondary_title() = 'Treasurer' $$;

create or replace function public.is_active_retired()
returns boolean language sql stable security definer set search_path = public as
$$ select public.my_status() in ('active','retired') $$;

-- Balances: own row, or all rows for dues viewers. Balance column itself
-- is not granted to authenticated (see column grants below).
create or replace function public.dues_balances()
returns table (member_id uuid, balance numeric)
language sql stable security definer set search_path = public as
$$ select id, balance from public.members
   where public.is_dues_viewer() or id = public.my_member_id() $$;

-- Officer-only details: government name, emergency contact, blood/allergies.
create or replace function public.officer_member_details()
returns table (member_id uuid, gov_name text, emergency_name text,
               emergency_phone text, emergency_relationship text,
               blood_type text, allergies text)
language sql stable security definer set search_path = public as
$$ select id, gov_name, emergency_name, emergency_phone,
          emergency_relationship, blood_type, allergies
   from public.members where public.is_officer() $$;

-- Roster write (Secretary requests / President / VP / full admin in pilot).
-- p_id null = insert. Never sets full_admin or balance.
create or replace function public.upsert_member(
  p_id uuid, p_road_name text, p_gov_name text, p_title text, p_status text,
  p_phone text, p_email text, p_emergency_name text, p_emergency_phone text,
  p_emergency_relationship text, p_prospect_dues numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not (public.is_full_admin() or public.my_title() in ('Secretary','President','Vice President')) then
    raise exception 'Only Secretary, President, Vice President or full admin may change the roster';
  end if;
  if p_id is null then
    insert into public.members (road_name, gov_name, title, status, phone, email,
      emergency_name, emergency_phone, emergency_relationship, prospect_dues)
    values (p_road_name, p_gov_name, p_title, p_status, p_phone, p_email,
      p_emergency_name, p_emergency_phone, p_emergency_relationship, p_prospect_dues)
    returning id into v_id;
  else
    update public.members set road_name = p_road_name, gov_name = p_gov_name,
      title = p_title, status = p_status, phone = p_phone, email = p_email,
      emergency_name = p_emergency_name, emergency_phone = p_emergency_phone,
      emergency_relationship = p_emergency_relationship,
      prospect_dues = coalesce(p_prospect_dues, prospect_dues)
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

-- Self profile edit (own phone/birthday/anniversary/about + own emergency
-- contact; no title/status/balance changes). Emergency_* stays officers-only
-- to read (column grants below + officer_member_details()).
drop function if exists public.update_my_profile(text,date,date,text);
create or replace function public.update_my_profile(
  p_phone text, p_birthday date, p_club_anniversary date, p_about text,
  p_emergency_name text, p_emergency_phone text, p_emergency_relationship text)
returns void language sql security definer set search_path = public as
$$ update public.members set phone = coalesce(p_phone, phone),
     birthday = p_birthday, club_anniversary = p_club_anniversary, about = p_about,
     emergency_name = coalesce(p_emergency_name, emergency_name),
     emergency_phone = coalesce(p_emergency_phone, emergency_phone),
     emergency_relationship = coalesce(p_emergency_relationship, emergency_relationship)
   where auth_user_id = auth.uid() $$;

-- ---------- Grants ----------
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.dues_ledger, public.payments_pending, public.events, public.rsvps,
  public.attendance, public.votes, public.vote_acknowledgements,
  public.minutes, public.announcements, public.documents,
  public.suspensions, public.fines, public.mileage_logs, public.alerts
  to authenticated;
-- Members: column-level only. No gov/emergency/blood/allergies/balance.
revoke all on public.members from authenticated;
grant select (id, auth_user_id, road_name, title, secondary_title, status, phone, email,
  birthday, club_anniversary, about, prospect_dues, sponsor_id,
  prospect_since, full_admin, created_at) on public.members to authenticated;
grant update (auth_user_id) on public.members to authenticated; -- self-link only (policy below)
grant execute on function public.my_member_id(), public.my_title(), public.my_secondary_title(), public.is_treasurer(),
  public.my_status(), public.is_full_admin(), public.is_officer(),
  public.is_dues_viewer(), public.is_active_retired(), public.dues_balances(),
  public.officer_member_details(), public.upsert_member(uuid,text,text,text,text,text,text,text,text,text,numeric),
  public.update_my_profile(text,date,date,text,text,text,text) to authenticated;
revoke execute on function public.dues_balances(), public.officer_member_details(),
  public.upsert_member(uuid,text,text,text,text,text,text,text,text,text,numeric),
  public.update_my_profile(text,date,date,text,text,text,text) from anon, public;

-- ---------- Policies (drop + recreate) ----------
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Members directory + self-link by matching email.
create policy members_read on public.members for select to authenticated using (
  public.is_active_retired() or id = public.my_member_id()
  or (auth_user_id is null and email is not null
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email',''))));
create policy members_self_link on public.members for update to authenticated
  using (auth_user_id is null and email is not null
         and lower(email) = lower(coalesce(auth.jwt() ->> 'email','')))
  with check (auth_user_id = auth.uid());

-- Events: all signed-in read (incl. prospects). Mandatory: Secretary/Pres/
-- VP/Sergeant at Arms (meetings) or Road Captain (runs); other events any
-- active/retired member. Edit/delete: creator or officer.
create policy events_read on public.events for select to authenticated
  using (public.my_member_id() is not null);
create policy events_insert on public.events for insert to authenticated with check (
  public.is_full_admin()
  or (mandatory and public.my_title() in ('Secretary','President','Vice President','Sergeant at Arms','Road Captain'))
  or (not mandatory and public.is_active_retired()));
create policy events_update on public.events for update to authenticated
  using (created_by = public.my_member_id() or public.is_officer())
  with check (created_by = public.my_member_id() or public.is_officer());
create policy events_delete on public.events for delete to authenticated
  using (created_by = public.my_member_id() or public.is_officer());

-- RSVPs / mileage / vote acks: own rows; read counts for signed-in members.
create policy rsvps_read on public.rsvps for select to authenticated
  using (public.my_member_id() is not null);
create policy rsvps_write on public.rsvps for all to authenticated
  using (member_id = public.my_member_id())
  with check (member_id = public.my_member_id());
create policy mileage_read on public.mileage_logs for select to authenticated
  using (public.is_active_retired() or member_id = public.my_member_id());
create policy mileage_write on public.mileage_logs for all to authenticated
  using (member_id = public.my_member_id())
  with check (member_id = public.my_member_id());
create policy vote_ack_read on public.vote_acknowledgements for select to authenticated
  using (public.is_active_retired());
create policy vote_ack_write on public.vote_acknowledgements for all to authenticated
  using (member_id = public.my_member_id())
  with check (member_id = public.my_member_id());

-- Finance: ledger own/dues-viewers read, Treasurer (+full admin) writes.
-- Pending payments: member records own; Treasurer confirms/rejects.
create policy ledger_read on public.dues_ledger for select to authenticated
  using (member_id = public.my_member_id() or public.is_dues_viewer());
create policy ledger_write on public.dues_ledger for all to authenticated
  using (public.is_treasurer())
  with check (public.is_treasurer());
create policy payments_read on public.payments_pending for select to authenticated
  using (member_id = public.my_member_id() or public.is_treasurer());
create policy payments_insert on public.payments_pending for insert to authenticated
  with check (member_id = public.my_member_id());
create policy payments_update on public.payments_pending for update to authenticated
  using (public.is_treasurer())
  with check (public.is_treasurer());
create policy payments_delete on public.payments_pending for delete to authenticated
  using (public.is_treasurer());

-- Fines: Treasurer requests/changes; President + VP approve (their updates);
-- read own or dues viewers. App enforces both-approvals before effect.
create policy fines_read on public.fines for select to authenticated
  using (member_id = public.my_member_id() or public.is_dues_viewer());
create policy fines_insert on public.fines for insert to authenticated
  with check (public.is_treasurer());
create policy fines_update on public.fines for update to authenticated
  using (public.is_treasurer() or public.my_title() in ('President','Vice President'))
  with check (public.is_treasurer() or public.my_title() in ('President','Vice President'));
create policy fines_delete on public.fines for delete to authenticated
  using (public.is_treasurer());

-- Announcements: active/retired read; President/Secretary/full admin post.
create policy announcements_read on public.announcements for select to authenticated
  using (public.is_active_retired());
create policy announcements_insert on public.announcements for insert to authenticated
  with check (public.is_full_admin() or public.my_title() in ('President','Secretary'));
create policy announcements_update on public.announcements for update to authenticated
  using (created_by = public.my_member_id() or public.is_full_admin())
  with check (created_by = public.my_member_id() or public.is_full_admin());
create policy announcements_delete on public.announcements for delete to authenticated
  using (created_by = public.my_member_id() or public.is_full_admin());

-- Minutes: active/retired read; Secretary/President/VP/full admin write.
create policy minutes_read on public.minutes for select to authenticated
  using (public.is_active_retired());
create policy minutes_write on public.minutes for all to authenticated
  using (public.is_full_admin() or public.my_title() in ('Secretary','President','Vice President'))
  with check (public.is_full_admin() or public.my_title() in ('Secretary','President','Vice President'));

-- Votes: active/retired read; officers record/update results.
create policy votes_read on public.votes for select to authenticated
  using (public.is_active_retired());
create policy votes_write on public.votes for all to authenticated
  using (public.is_officer()) with check (public.is_officer());

-- Vault: active/retired read only; officers upload/manage.
create policy documents_read on public.documents for select to authenticated
  using (public.is_active_retired());
create policy documents_write on public.documents for all to authenticated
  using (public.is_officer()) with check (public.is_officer());

-- Suspensions: active/retired read; Sergeant at Arms/President/VP write.
create policy suspensions_read on public.suspensions for select to authenticated
  using (public.is_active_retired());
create policy suspensions_write on public.suspensions for all to authenticated
  using (public.is_full_admin() or public.my_title() in ('Sergeant at Arms','President','Vice President'))
  with check (public.is_full_admin() or public.my_title() in ('Sergeant at Arms','President','Vice President'));

-- Attendance: active/retired read; Secretary/President/VP/full admin mark.
create policy attendance_read on public.attendance for select to authenticated
  using (public.is_active_retired());
create policy attendance_write on public.attendance for all to authenticated
  using (public.is_full_admin() or public.my_title() in ('Secretary','President','Vice President'))
  with check (public.is_full_admin() or public.my_title() in ('Secretary','President','Vice President'));

-- Alerts: own or broadcast read; officers/full admin create; ack own/broadcast.
create policy alerts_read on public.alerts for select to authenticated
  using (member_id is null or member_id = public.my_member_id());
create policy alerts_insert on public.alerts for insert to authenticated
  with check (public.is_officer());
create policy alerts_update on public.alerts for update to authenticated
  using (member_id is null or member_id = public.my_member_id() or public.is_officer())
  with check (member_id is null or member_id = public.my_member_id() or public.is_officer());
create policy alerts_delete on public.alerts for delete to authenticated
  using (public.is_officer());

-- Ask PostgREST to reload so new policies/grants take effect immediately.
notify pgrst, 'reload schema';
