# SHO RYDERS MC Arizona — Officers Pilot Web App

Plain HTML/CSS/JavaScript. No build step. Deploys on Vercel as-is,
backed by Supabase once keys are added.

**Pilot phase 1 (this build):** the app runs in local pilot mode —
data saves in the browser/device (`localStorage`), seeded with only
**Quix (full admin)** and an otherwise empty roster. Officers can test
every screen right after deploy. Real text/email codes, reminders and
shared live data turn on in the Supabase wiring step — nothing in this
build sends texts or emails.

## What's in here

- `index.html` — splash (SHO RYDERS MC Arizona + Login), PIN login, app shell
- `styles.css` — purple/chrome/black club theme
- `config.js` — Supabase URL/anon key + club settings (Cash App, dues)
- `app.js` — all screens: Home, Events/RSVP, Members, Financial Report
  (Pay Dues at top), Votes, Minutes, Vault, Officers, My Club
- `supabase/schema.sql` — full database tables + row-level security
- `vercel.json` — static hosting settings

## Deploy on Vercel (owner steps)

1. Push these files to the GitHub repo `shorydersmc/Shoryders-pilot-`.
2. In Vercel, **Add New → Project → Import** that repository.
3. Framework preset: **Other**. Build command: leave empty.
   Output directory: leave empty (root). Click **Deploy**.
4. Open the Vercel link it gives you. You should see the SHO RYDERS
   splash screen. Tap **Login**, pick **Quix**, and set your PIN
   (first login sets it — at least 4 numbers, don't share it).
5. Officers can add the link to their phone home screen so it opens
   like an app.

## Connect Supabase (next step, with help)

1. Supabase Dashboard → your project → **SQL Editor → New query**.
2. Paste the whole `supabase/schema.sql` file and click **Run**.
3. Project Settings → API: copy the **Project URL** and **anon key**.
4. Paste them into `config.js` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`).
   Never paste the service-role key into the app.
5. Commit/push — Vercel redeploys automatically.
6. Then the app code swaps its local store for Supabase queries,
   officer invites go out, and texting/email reminders get connected.

## Club photo / logo

Binary images are not in this repo. Upload the home photo and logo to
**Supabase Storage** (create a public bucket, e.g. `club-art`), copy the
public URLs, and paste them into `config.js` as `HOME_PHOTO_URL` and
`LOGO_URL`. Until then the splash uses built-in purple/chrome art and
still looks finished.

## Club rules baked in

- Active dues **$40/month**, due by the **second Saturday**, **$2 late
  fee** after. Retired and hang-arounds pay $0. Prospect dues vary.
- Mandatory meeting: **second Saturday, 11:00 a.m.**
- Pay Dues: Cash App **$shorydersmc** (https://cash.app/$shorydersmc);
  Zelle destination is entered in-app by the Treasurer/VP/President.
  Payments sit as *pending* until the Treasurer confirms them.
- All finance is Treasurer-only. Fine changes need **both** President
  and Vice President approval. Roster changes by the Secretary need
  President + VP approval (enforced at Supabase wiring).
- Members see only their own balance. President, VP, Sergeant at Arms
  and Treasurer see everybody's dues status. Emergency contacts and
  government names are officers-only.
- Prospects/hang-arounds see only events, rides and their own dues —
  no Vault, no announcements. Vault is active + retired members.
- President votes only as tiebreaker, except prospect-to-member votes
  (100% of active members, President votes normally).
- Web GPS mileage pauses when the phone screen locks; background GPS
  needs a native app later.

## Officer pilot checklist

- [ ] Deploy on Vercel and open the link on a phone
- [ ] Quix logs in and sets PIN
- [ ] Add officers (Members tab) with required contact/emergency info
- [ ] Treasurer enters Zelle destination (Financial Report)
- [ ] Post the next mandatory meeting event; test RSVP
- [ ] Test Pay Dues → Cash App link; record a test payment; Treasurer confirms
- [ ] Run one meeting cycle: attendance, minutes, a vote
- [ ] Paste `supabase/schema.sql` in Supabase and add keys to `config.js`
- [ ] Upload home photo/logo to Supabase Storage; add URLs to `config.js`
- [ ] Only after the pilot cycle: invite the full roster

## Still needed from Lavar / officers

- Supabase Project URL + anon key (from the club Supabase project)
- Zelle destination (Treasurer/VP/President)
- Officer roster: road names, titles, phone numbers, emergency contacts
- Home photo / logo uploaded to Supabase Storage
