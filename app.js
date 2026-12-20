"use strict";
/* SHO RYDERS MC Arizona — officers pilot
   Supabase REST sync (publishable key) with localStorage fallback:
   if tables are missing or RLS returns no shared rows, the app keeps
   working in local pilot mode and says so in the banner. Privacy rules
   are enforced in the UI and, once Supabase Auth invites exist, by RLS.
   No real SMS/email delivery is claimed or attempted in this build. */
const CFG = window.SHO_CONFIG || {};
const CLUB = CFG.CLUB || { cashApp: "$shorydersmc", cashAppUrl: "https://cash.app/$shorydersmc", zelle: "", duesActiveMonthly: 40, lateFee: 2 };
const SUPABASE_READY = Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
const OFFICERS = ["President", "Vice President", "Secretary", "Treasurer", "Sergeant at Arms", "Road Captain"];
const DUES_VIEWERS = ["President", "Vice President", "Sergeant at Arms", "Treasurer"]; // + Quix full admin
const $ = (s, r) => (r || document).querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + Number(n || 0).toFixed(2);
const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");
function hashPin(pin) { let h = 5381; const s = "sho:" + pin; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return "h" + h.toString(36); }

/* ---------- Store (local pilot; swap for Supabase later) ---------- */
const KEY = "sho-ryders-pilot-v1";
function seed() {
  return {
    members: [{ id: "quix", roadName: "Quix", govName: "", title: "Member", secondaryTitle: "", status: "active", phone: "", email: "", emergencyName: "", emergencyPhone: "", emergencyRel: "", birthday: "", anniversary: "", about: "", bloodType: "", allergies: "", prospectDues: null, sponsor: "", prospectSince: "", fullAdmin: true, pinHash: null, balance: 0 }],
    events: [], rsvps: [], attendance: [], announcements: [], votes: [], minutes: [],
    documents: [{ id: uid(), title: "Club bylaws", note: "Upload the signed bylaws file in Supabase Storage and link it here.", url: "" }],
    suspensions: [], fines: [], paymentsPending: [], ledger: [], mileage: [], alerts: [],
    settings: { zelle: CLUB.zelle || "", cashApp: CLUB.cashApp, cashAppUrl: CLUB.cashAppUrl }
  };
}
let DB;
try { DB = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch (e) { DB = seed(); }
function save() { localStorage.setItem(KEY, JSON.stringify(DB)); }
save();
let me = null, tab = "home";

/* ---------- Supabase REST sync (graceful local fallback) ---------- */
let syncState = SUPABASE_READY ? "checking" : "local"; // checking|shared|tables-missing|rls-empty|offline|local
function syncBannerText() {
  return {
    shared: "Connected to Supabase: shared club data is loaded" + (authSession && authSession.user ? " as " + authSession.user.email : "") + ". Changes sync when your role allows them; anything blocked stays saved on this device.",
    "tables-missing": "Local pilot mode: Supabase is connected but the club tables are not created yet (run supabase/schema.sql in the SQL editor). Data saves on this device only for now.",
    "rls-empty": authSession ? "Signed in, but no member record is linked to this email yet — an officer must add your email to the roster (and auth-policies.sql must be run) before shared data loads. Data saves on this device meanwhile." : "Local pilot mode: sign in with the shared email login to load shared club data. PIN login is this-device only.",
    offline: "Local pilot mode: could not reach Supabase. Data saves on this device only and will re-check next open.",
    checking: "Checking Supabase connection… data saves on this device meanwhile.",
    local: "Pilot mode: data saves on this device only until Supabase keys are added in config.js."
  }[syncState];
}
function refreshBanner() { const b = $("#pilotBanner"); if (b && me) b.textContent = syncBannerText(); }
let authSession = null;
try { authSession = JSON.parse(localStorage.getItem("sho-auth-session") || "null"); } catch (e) {}
function authToken() { return authSession && authSession.access_token ? authSession.access_token : CFG.SUPABASE_ANON_KEY; }
async function sbFetch(path, opts) {
  const r = await fetch(CFG.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/" + path, Object.assign({
    headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: "Bearer " + authToken(), "Content-Type": "application/json", Prefer: "return=representation" }
  }, opts || {}));
  const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) {}
  return { ok: r.ok, status: r.status, data };
}
/* Fire-and-forget write: local save already happened; a blocked write
   (missing table / RLS) never breaks the UI. */
function sbInsert(table, row) {
  if (!SUPABASE_READY || syncState === "tables-missing") return;
  sbFetch(table, { method: "POST", body: JSON.stringify(row) }).catch(() => {});
}
function sbUpsert(table, row, conflict) {
  if (!SUPABASE_READY || syncState === "tables-missing") return;
  sbFetch(table + "?on_conflict=" + conflict, { method: "POST", headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: "Bearer " + authToken(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(row) }).catch(() => {});
}
const mapMember = (r, prev) => ({ id: r.id, roadName: r.road_name || "", govName: r.gov_name || "", title: r.title || "Member", secondaryTitle: r.secondary_title || (prev ? prev.secondaryTitle || "" : ""),
  status: r.status || "active", phone: r.phone || "", email: r.email || "", emergencyName: r.emergency_name || "",
  emergencyPhone: r.emergency_phone || "", emergencyRel: r.emergency_relationship || "", birthday: r.birthday || "",
  anniversary: r.club_anniversary || "", about: r.about || "", bloodType: r.blood_type || "", allergies: r.allergies || "",
  prospectDues: r.prospect_dues, sponsor: r.sponsor_id || "", prospectSince: r.prospect_since || "",
  fullAdmin: !!r.full_admin, authUserId: r.auth_user_id || null, pinHash: prev ? prev.pinHash : null, balance: Number(r.balance || 0) });
async function syncFromSupabase() {
  if (!SUPABASE_READY) { syncState = "local"; return; }
  try {
    const memberCols = "id,auth_user_id,road_name,title,secondary_title,status,phone,email,birthday,club_anniversary,about,prospect_dues,sponsor_id,prospect_since,full_admin,created_at";
    let probe = await sbFetch("members?select=" + memberCols + "&order=created_at.asc");
    if (!probe.ok) probe = await sbFetch("members?select=" + memberCols.replace("secondary_title,", "") + "&order=created_at.asc"); // pre-migration fallback
    if (probe.status === 404) { syncState = "tables-missing"; refreshBanner(); return; }
    if (!probe.ok) { syncState = (probe.status === 401 || probe.status === 403) ? "rls-empty" : "offline"; refreshBanner(); return; }
    if (!Array.isArray(probe.data) || !probe.data.length) { syncState = "rls-empty"; refreshBanner(); return; }
    const prevById = {}; DB.members.forEach((m) => { prevById[m.id] = m; if (m.roadName) prevById["road:" + m.roadName] = m; });
    DB.members = probe.data.map((r) => mapMember(r, prevById[r.id] || prevById["road:" + (r.road_name || "")]));
    if (authSession) { // balances + officer-only details via RLS-gated functions
      const bal = await sbFetch("rpc/dues_balances", { method: "POST", body: "{}" });
      if (bal.ok && Array.isArray(bal.data)) bal.data.forEach((b) => { const m = memberById(b.member_id); if (m) m.balance = Number(b.balance || 0); });
      const det = await sbFetch("rpc/officer_member_details", { method: "POST", body: "{}" });
      if (det.ok && Array.isArray(det.data)) det.data.forEach((d) => { const m = memberById(d.member_id); if (m) { m.govName = d.gov_name || ""; m.emergencyName = d.emergency_name || ""; m.emergencyPhone = d.emergency_phone || ""; m.emergencyRel = d.emergency_relationship || ""; m.bloodType = d.blood_type || ""; m.allergies = d.allergies || ""; } });
    }
    const tables = { events: "events?select=*&order=starts_at.asc", announcements: "announcements?select=*&order=created_at.desc",
      votes: "votes?select=*&order=created_at.desc", minutes: "minutes?select=*&order=created_at.desc",
      documents: "documents?select=*&order=created_at.asc", suspensions: "suspensions?select=*&order=created_at.desc",
      rsvps: "rsvps?select=*", paymentsPending: "payments_pending?select=*&status=eq.pending&order=created_at.asc",
      ledger: "dues_ledger?select=*&order=created_at.desc", mileage: "mileage_logs?select=*&order=created_at.desc",
      alerts: "alerts?select=*&order=created_at.desc" };
    const got = {};
    for (const k of Object.keys(tables)) { const r = await sbFetch(tables[k]); if (r.ok && Array.isArray(r.data)) got[k] = r.data; }
    const nameOf = (id) => { const m = DB.members.find((x) => x.id === id); return m ? displayName(m) : ""; };
    if (got.events) DB.events = got.events.map((e) => ({ id: e.id, title: e.title, at: new Date(e.starts_at).getTime(), location: e.location || "", zoom: e.zoom_url || "", mandatory: !!e.mandatory }));
    if (got.announcements) DB.announcements = got.announcements.map((a) => ({ id: a.id, title: a.title, body: a.body, by: nameOf(a.created_by), at: new Date(a.created_at).getTime() }));
    if (got.votes) DB.votes = got.votes.map((v) => ({ id: v.id, motion: v.motion, details: v.details || "", yes: v.yes || 0, no: v.no || 0, abstain: v.abstain || 0, result: v.result || "open", at: new Date(v.created_at).getTime() }));
    if (got.minutes) DB.minutes = got.minutes.map((m) => ({ id: m.id, title: m.title, body: m.body, by: nameOf(m.created_by), at: new Date(m.created_at).getTime() }));
    if (got.documents && got.documents.length) DB.documents = got.documents.map((d) => ({ id: d.id, title: d.title, note: d.category || "", url: d.storage_path || "" }));
    if (got.suspensions) DB.suspensions = got.suspensions.map((x) => ({ id: x.id, who: nameOf(x.member_id), reason: x.reason, start: x.starts_on || "", end: x.ends_on || "" }));
    if (got.rsvps) DB.rsvps = got.rsvps.map((r) => ({ id: r.event_id + ":" + r.member_id, eventId: r.event_id, memberId: r.member_id, status: r.status }));
    if (got.paymentsPending) DB.paymentsPending = got.paymentsPending.map((p) => ({ id: p.id, memberId: p.member_id, amount: Number(p.amount), method: p.method, at: new Date(p.created_at).getTime() }));
    if (got.ledger) DB.ledger = got.ledger.map((l) => ({ id: l.id, memberId: l.member_id, amount: Number(l.amount), note: l.note || l.kind, at: new Date(l.created_at).getTime() }));
    if (got.mileage) DB.mileage = got.mileage.map((m) => ({ id: m.id, memberId: m.member_id, miles: Number(m.miles), at: new Date(m.created_at).getTime() }));
    if (got.alerts) DB.alerts = got.alerts.map((a) => ({ id: a.id, text: a.text, ackedBy: a.acknowledged_at ? DB.members.map((m) => m.id) : [] }));
    syncState = "shared"; save();
    if (me) { const fresh = memberById(me.id); if (fresh) me = fresh; render(); }
    refreshLoginList(); refreshBanner();
  } catch (e) { syncState = "offline"; refreshBanner(); }
}


const isOfficer = (m) => m && (m.fullAdmin || OFFICERS.includes(m.title) || OFFICERS.includes(m.secondaryTitle));
const isTreasurer = (m) => m && (m.fullAdmin || m.title === "Treasurer" || m.secondaryTitle === "Treasurer");
const displayTitle = (m) => m.secondaryTitle ? m.title + " / " + m.secondaryTitle : m.title;
const canSeeAllDues = (m) => m && (m.fullAdmin || DUES_VIEWERS.includes(m.title) || DUES_VIEWERS.includes(m.secondaryTitle));
const isProspectLike = (m) => m && (m.status === "prospect" || m.status === "hang-around");
const memberById = (id) => DB.members.find((m) => m.id === id);
const displayName = (m) => m.roadName || m.govName || "Member";
function duesOwed(m) {
  if (m.status === "retired" || m.status === "hang-around") return 0;
  if (m.status === "prospect") return Number(m.prospectDues || 0);
  return CLUB.duesActiveMonthly;
}
function balanceClass(b) { return b > 0 ? "balance-green" : b < 0 ? "balance-red" : "balance-white"; }
function secondSaturday(year, month) { const d = new Date(year, month, 1); const off = (6 - d.getDay() + 7) % 7; return new Date(year, month, 1 + off + 7, 11, 0); }
function nextMeeting() { const now = new Date(); let d = secondSaturday(now.getFullYear(), now.getMonth()); if (d < now) d = secondSaturday(now.getFullYear(), now.getMonth() + 1); return d; }
function fmtDate(d) { return new Date(d).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }

/* ---------- Splash / login ---------- */
if (CFG.HOME_PHOTO_URL) { const img = $("#homePhoto"); img.src = CFG.HOME_PHOTO_URL; img.hidden = false; $(".chrome-ring").style.display = "none"; }
function refreshLoginList() {
  $("#loginMember").innerHTML = DB.members.map((m) => `<option value="${esc(m.id)}">${esc(displayName(m))}${m.fullAdmin ? " (full admin)" : ""}</option>`).join("");
}
$("#showLogin").onclick = () => { refreshLoginList(); $("#splash").classList.add("hidden"); $("#login").classList.remove("hidden"); };
$("#backSplash").onclick = () => { $("#login").classList.add("hidden"); $("#splash").classList.remove("hidden"); };
$("#doLogin").onclick = () => {
  const m = memberById($("#loginMember").value); const pin = $("#loginPin").value.trim(); const msg = $("#loginMsg");
  if (!m) { msg.textContent = "Pick your name first."; return; }
  if (pin.length < 4) { msg.textContent = "PIN must be at least 4 numbers."; return; }
  if (!m.pinHash) { m.pinHash = hashPin(pin); save(); msg.textContent = ""; enter(m); return; } // first login sets PIN
  if (m.pinHash !== hashPin(pin)) { msg.textContent = "That PIN does not match. Try again, or ask Quix/an officer to reset it."; return; }
  enter(m);
};

/* ---------- Supabase Auth (shared login) ---------- */
async function authFetch(path, body) {
  const r = await fetch(CFG.SUPABASE_URL.replace(/\/$/, "") + "/auth/v1/" + path, {
    method: "POST", headers: { apikey: CFG.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) {}
  return { ok: r.ok, status: r.status, data };
}
function saveSession(data) {
  if (data && data.access_token) { authSession = data; localStorage.setItem("sho-auth-session", JSON.stringify(data)); }
}
async function finishAuthLogin(msg) {
  await syncFromSupabase();
  const email = (authSession.user && authSession.user.email || "").toLowerCase();
  const uidAuth = authSession.user && authSession.user.id;
  let m = DB.members.find((x) => x.authUserId && x.authUserId === uidAuth)
       || DB.members.find((x) => (x.email || "").toLowerCase() === email && email);
  if (m && !m.authUserId && isUuid(m.id)) { // link member row to this auth user
    const r = await sbFetch("members?id=eq." + m.id, { method: "PATCH", body: JSON.stringify({ auth_user_id: uidAuth }) });
    if (r.ok) { m.authUserId = uidAuth; await syncFromSupabase(); m = memberById(m.id) || m; }
  }
  if (!m) { // signed in but not on roster yet: local stub, no shared rows until officer adds email
    m = { id: "auth-" + (uidAuth || email), roadName: email.split("@")[0] || "Member", govName: "", title: "Member", secondaryTitle: "",
      status: "active", phone: "", email, emergencyName: "", emergencyPhone: "", emergencyRel: "", birthday: "",
      anniversary: "", about: "", bloodType: "", allergies: "", prospectDues: null, sponsor: "", prospectSince: "",
      fullAdmin: false, pinHash: null, balance: 0 };
    if (!memberById(m.id)) DB.members.push(m);
    save(); if (msg) msg.textContent = "Signed in, but no roster record has this email yet. Ask an officer to add it.";
  }
  enter(m);
}
$("#doAuthLogin").onclick = async () => {
  const email = $("#authEmail").value.trim(), password = $("#authPassword").value, msg = $("#authMsg");
  if (!email || !password) { msg.textContent = "Email and password are both needed."; return; }
  msg.textContent = "Signing in…";
  const r = await authFetch("token?grant_type=password", { email, password });
  if (!r.ok || !r.data.access_token) { msg.textContent = "Sign-in failed: " + ((r.data && (r.data.error_description || r.data.msg || r.data.error)) || "check email/password, or create the account first."); return; }
  saveSession(r.data); msg.textContent = ""; finishAuthLogin(msg);
};
$("#doAuthSignup").onclick = async () => {
  const email = $("#authEmail").value.trim(), password = $("#authPassword").value, msg = $("#authMsg");
  if (!email || password.length < 6) { msg.textContent = "Email and a password of at least 6 characters are needed to create an account."; return; }
  msg.textContent = "Creating account…";
  const r = await authFetch("signup", { email, password });
  if (!r.ok) { msg.textContent = "Sign-up failed: " + ((r.data && (r.data.error_description || r.data.msg || r.data.error)) || r.status); return; }
  if (r.data && r.data.access_token) { saveSession(r.data); msg.textContent = ""; finishAuthLogin(msg); }
  else msg.textContent = "Account created. Check that email to confirm, then sign in above. An officer still must put this email on your roster record.";
};
/* ---------- Password recovery (Supabase reset email link) ---------- */
const recoveryParams = new URLSearchParams((location.hash || "").replace(/^#/, ""));
const recoveryToken = recoveryParams.get("type") === "recovery" ? recoveryParams.get("access_token") : null;
if (recoveryToken) {
  $("#splash").classList.add("hidden"); $("#login").classList.add("hidden"); $("#app").classList.add("hidden");
  $("#recovery").classList.remove("hidden");
}
$("#doRecovery").onclick = async () => {
  const password = $("#recoveryPassword").value, confirm = $("#recoveryPasswordConfirm").value, msg = $("#recoveryMsg");
  if (password.length < 6) { msg.textContent = "Password must be at least 6 characters."; return; }
  if (password !== confirm) { msg.textContent = "Passwords do not match. Type the same password twice."; return; }
  msg.textContent = "Setting new password…";
  try {
    const r = await fetch(CFG.SUPABASE_URL.replace(/\/$/, "") + "/auth/v1/user", {
      method: "PUT",
      headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: "Bearer " + recoveryToken, "Content-Type": "application/json" },
      body: JSON.stringify({ password }) });
    if (!r.ok) { let d = null; try { d = await r.json(); } catch (e) {}
      msg.textContent = "Could not set password: " + ((d && (d.error_description || d.msg || d.error)) || r.status) + ". The reset link may have expired — tap Forgot password? on the login screen for a new one."; return; }
  } catch (e) { msg.textContent = "Could not reach Supabase. Check your connection and try again."; return; }
  history.replaceState(null, "", location.pathname + location.search);
  $("#recovery").classList.add("hidden"); refreshLoginList(); $("#login").classList.remove("hidden");
  $("#authMsg").textContent = "Password updated. Sign in with your email and new password.";
};
$("#doForgotPassword").onclick = async () => {
  const email = $("#authEmail").value.trim(), msg = $("#authMsg");
  if (!email) { msg.textContent = "Type your email above first, then tap Forgot password?"; return; }
  msg.textContent = "Sending reset email…";
  const r = await authFetch("recover", { email });
  msg.textContent = r.ok ? "Check your email for a password reset link, then open it to set a new password."
    : "Could not send reset email: " + ((r.data && (r.data.error_description || r.data.msg || r.data.error)) || r.status);
};
function enter(m) {
  me = m; tab = "home";
  $("#login").classList.add("hidden"); $("#splash").classList.add("hidden"); $("#app").classList.remove("hidden");
  $("#whoami").textContent = " — " + displayName(me) + (me.fullAdmin ? " · Full admin" : " · " + displayTitle(me));
  $("#pilotBanner").textContent = syncBannerText();
  render();
}
$("#logout").onclick = async () => { if (authSession) { try { await fetch(CFG.SUPABASE_URL.replace(/\/$/,"") + "/auth/v1/logout", { method: "POST", headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: "Bearer " + authToken() } }); } catch (e) {} localStorage.removeItem("sho-auth-session"); } location.reload(); };
syncFromSupabase();
if (authSession && authSession.user) { const m = $("#authMsg"); if (m) m.textContent = "Signed in as " + authSession.user.email + " — tap Sign In again if shared data does not load, or use PIN fallback below."; const e = $("#authEmail"); if (e) e.value = authSession.user.email || ""; }

/* ---------- Tabs ---------- */
function tabsFor() {
  if (isProspectLike(me)) return [["home", "Home"], ["events", "Events"], ["financial", "My Dues"], ["myclub", "My Club"]];
  return [["home", "Home"], ["events", "Events"], ["members", "Members"], ["financial", "Financial"], ["votes", "Votes"], ["minutes", "Minutes"], ["vault", "Vault"], ["officers", "Officers"], ["myclub", "My Club"]];
}
function render() {
  $("#tabbar").innerHTML = tabsFor().map(([id, label]) => `<button data-tab="${id}" class="${tab === id ? "active" : ""}">${label}</button>`).join("");
  document.querySelectorAll("#tabbar button").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); });
  ({ home: vHome, events: vEvents, members: vMembers, financial: vFinancial, votes: vVotes, minutes: vMinutes, vault: vVault, officers: vOfficers, myclub: vMyClub }[tab] || vHome)();
}
const screen = (html) => { $("#screen").innerHTML = html; };

/* ---------- Home ---------- */
function vHome() {
  const nm = nextMeeting();
  const ann = isProspectLike(me) ? "" : `<div class="card"><h3>Announcements</h3>${DB.announcements.length ? "<ul class='clean'>" + DB.announcements.map((a) => `<li><strong>${esc(a.title)}</strong><br>${esc(a.body)}<br><span class="tiny muted">${esc(a.by)} · ${fmtDate(a.at)}</span></li>`).join("") + "</ul>" : "<p class='muted'>No announcements yet.</p>"}
  ${(me.fullAdmin || ["President", "Secretary"].includes(me.title)) ? `<input id="annTitle" placeholder="Announcement title"><textarea id="annBody" placeholder="Announcement"></textarea><button class="btn btn-primary" id="annPost">Post announcement</button>` : ""}</div>`;
  const alerts = DB.alerts.filter((a) => !a.ackedBy || !a.ackedBy.includes(me.id));
  screen(`<h2>Home</h2>
  <div class="card"><h3>Next mandatory meeting</h3><p><strong>${fmtDate(nm)}</strong><br><span class="muted">Second Saturday, 11:00 a.m. Location / Zoom link is posted with the event.</span></p>
  <button class="btn" onclick="document.querySelector('[data-tab=events]').click()">See events &amp; RSVP</button></div>
  <div class="card"><h3>Alerts ${alerts.length ? `<span class="badge red">${alerts.length}</span>` : ""}</h3>
  ${alerts.length ? "<ul class='clean'>" + alerts.map((a) => `<li>${esc(a.text)} <button class="btn btn-small" data-ack="${a.id}">Acknowledge</button></li>`).join("") + "</ul>" : "<p class='muted'>Nothing needs your attention.</p>"}</div>
  ${ann}
  <div class="card"><h3>Your dues</h3><p>Balance: <span class="${balanceClass(me.balance)}">${money(me.balance)}</span> <span class="muted">(green = ahead, red = behind, white = current). Only you${canSeeAllDues(me) ? " and dues officers" : ""} can see this.</span></p></div>`);
  document.querySelectorAll("[data-ack]").forEach((b) => b.onclick = () => { const a = DB.alerts.find((x) => x.id === b.dataset.ack); a.ackedBy = a.ackedBy || []; a.ackedBy.push(me.id); save(); render(); });
  const post = $("#annPost"); if (post) post.onclick = () => { const t = $("#annTitle").value.trim(), b = $("#annBody").value.trim(); if (!t || !b) return alert("Title and announcement are both needed."); const ann = { id: uid(), title: t, body: b, by: displayName(me), at: Date.now() }; DB.announcements.unshift(ann); save(); sbInsert("announcements", { id: ann.id, title: t, body: b, created_by: isUuid(me.id) ? me.id : null }); render(); };
}

/* ---------- Events + RSVP ---------- */
function vEvents() {
  const canAddMandatory = me.fullAdmin || ["Secretary", "President", "Vice President", "Sergeant at Arms", "Road Captain"].includes(me.title);
  screen(`<h2>Events &amp; Rides</h2>
  <div class="card"><h3>Mandatory meeting</h3><p>${fmtDate(nextMeeting())} — second Saturday, 11:00 a.m.</p><p class="muted">Reminders (when texting is connected): one month ahead, no less than two weeks, week-of, and day-before. Texting is not live in this pilot build.</p></div>
  ${DB.events.length ? DB.events.map((e) => {
    const rs = DB.rsvps.filter((r) => r.eventId === e.id);
    const count = (s) => rs.filter((r) => r.status === s).length;
    const mine = rs.find((r) => r.memberId === me.id);
    return `<div class="card"><h3>${esc(e.title)} ${e.mandatory ? '<span class="badge">Mandatory</span>' : ""}</h3>
    <p>${fmtDate(e.at)}<br><span class="muted">${esc(e.location || "")} ${e.zoom ? "· Zoom: " + esc(e.zoom) : ""}</span></p>
    <p><span class="badge green">${count("going")} going</span> <span class="badge grey">${count("maybe")} maybe</span> <span class="badge red">${count("cant")} can't</span></p>
    <div class="row">${["going", "maybe", "cant"].map((s) => `<button class="btn ${mine && mine.status === s ? "btn-primary" : ""}" data-rsvp="${e.id}:${s}">${s === "going" ? "Going" : s === "maybe" ? "Maybe" : "Can't make it"}</button>`).join("")}</div></div>`;
  }).join("") : "<div class='card'><p class='muted'>No events posted yet. Other clubs' bike nights and charity events can be added by any member.</p></div>"}
  <div class="card"><h3>Add event</h3>
  <input id="evTitle" placeholder="Event title"><input id="evAt" type="datetime-local">
  <input id="evLoc" placeholder="Location"><input id="evZoom" placeholder="Zoom link (if any)">
  <label><input type="checkbox" id="evMand" style="width:auto" ${canAddMandatory ? "" : "disabled"}> Mandatory meeting/run ${canAddMandatory ? "" : "(officers only)"}</label>
  <button class="btn btn-primary" id="evAdd">Add event</button></div>`);
  document.querySelectorAll("[data-rsvp]").forEach((b) => b.onclick = () => { const [eid, s] = b.dataset.rsvp.split(":"); DB.rsvps = DB.rsvps.filter((r) => !(r.eventId === eid && r.memberId === me.id)); DB.rsvps.push({ id: uid(), eventId: eid, memberId: me.id, status: s }); save(); if (isUuid(eid) && isUuid(me.id)) sbUpsert("rsvps", { event_id: eid, member_id: me.id, status: s }, "event_id,member_id"); render(); });
  $("#evAdd").onclick = () => { const t = $("#evTitle").value.trim(), at = $("#evAt").value; if (!t || !at) return alert("Title and date/time are needed."); const ev = { id: uid(), title: t, at: new Date(at).getTime(), location: $("#evLoc").value.trim(), zoom: $("#evZoom").value.trim(), mandatory: $("#evMand").checked }; DB.events.push(ev); sbInsert("events", { id: ev.id, title: t, starts_at: new Date(at).toISOString(), location: ev.location, zoom_url: ev.zoom, mandatory: ev.mandatory, created_by: isUuid(me.id) ? me.id : null }); DB.events.sort((a, b) => a.at - b.at); save(); render(); };
}

/* ---------- Members ---------- */
function vMembers() {
  const groups = [["active", "Active members"], ["retired", "Retired members"], ["prospect", "Prospects"], ["hang-around", "Hang-arounds"]];
  const officer = isOfficer(me);
  screen(`<h2>Members</h2>` + groups.map(([st, label]) => {
    const list = DB.members.filter((m) => m.status === st);
    return `<div class="card"><h3>${label} (${list.length})</h3>${list.length ? "<ul class='clean'>" + list.map((m) => `<li><strong>${esc(displayName(m))}</strong> <span class="badge grey">${esc(displayTitle(m))}</span>
      ${canSeeAllDues(me) ? `<br>Dues balance: <span class="${balanceClass(m.balance)}">${money(m.balance)}</span>` : ""}
      ${officer && m.emergencyName ? `<br><span class="tiny">Emergency (officers only): ${esc(m.emergencyName)} · ${esc(m.emergencyPhone)} · ${esc(m.emergencyRel)}</span>` : ""}
      ${officer && m.govName ? `<br><span class="tiny muted">Government name (officers only): ${esc(m.govName)}</span>` : ""}</li>`).join("") + "</ul>" : "<p class='muted'>None yet.</p>"}</div>`;
  }).join("") + `
  <div class="card"><h3>Add member</h3>
  <p class="tiny muted">Active/retired: road name, contact number and emergency contact required; government name optional. Prospects/hang-arounds: government name required, no road name. Roster changes by the Secretary need President + Vice President approval; in this pilot, Quix/officers add directly for testing. New members sync to Supabase when the database allows it.</p>
  <label>Title / Office<select id="nmTitle">${[...OFFICERS, "Member", "Retired member", "Prospect", "Hang-around"].map((t) => `<option>${t}</option>`).join("")}</select></label>
  <input id="nmRoad" placeholder="Road name"><input id="nmGov" placeholder="Government name (e.g. John Smith)">
  <input id="nmPhone" placeholder="Contact number *" inputmode="tel"><input id="nmEmail" placeholder="Email">
  <input id="nmEmName" placeholder="Emergency contact name *"><input id="nmEmPhone" placeholder="Emergency contact phone *" inputmode="tel">
  <input id="nmEmRel" placeholder="Emergency contact relationship *">
  <button class="btn btn-primary" id="nmAdd">Add member</button></div>`);
  $("#nmAdd").onclick = () => {
    const title = $("#nmTitle").value;
    const status = title === "Retired member" ? "retired" : title === "Prospect" ? "prospect" : title === "Hang-around" ? "hang-around" : "active";
    const road = $("#nmRoad").value.trim(), gov = $("#nmGov").value.trim(), phone = $("#nmPhone").value.trim();
    const en = $("#nmEmName").value.trim(), ep = $("#nmEmPhone").value.trim(), er = $("#nmEmRel").value.trim();
    if (!phone || !en || !ep || !er) return alert("Contact number and full emergency contact are required.");
    if ((status === "prospect" || status === "hang-around") && !gov) return alert("Government name is required for prospects and hang-arounds.");
    if ((status === "active" || status === "retired") && !road) return alert("Road name is required for active/retired members.");
    const nm = { id: uid(), roadName: (status === "prospect" || status === "hang-around") ? "" : road, govName: gov, title, secondaryTitle: "", status, phone, email: $("#nmEmail").value.trim(), emergencyName: en, emergencyPhone: ep, emergencyRel: er, birthday: "", anniversary: "", about: "", bloodType: "", allergies: "", prospectDues: null, sponsor: "", prospectSince: "", fullAdmin: false, pinHash: null, balance: 0 };
    DB.members.push(nm);
    if (authSession) sbFetch("rpc/upsert_member", { method: "POST", body: JSON.stringify({ p_id: null, p_road_name: nm.roadName || null, p_gov_name: gov || null, p_title: title, p_status: status, p_phone: phone, p_email: nm.email || null, p_emergency_name: en, p_emergency_phone: ep, p_emergency_relationship: er, p_prospect_dues: null }) }).catch(() => {});
    save(); render();
  };
}

/* ---------- Financial Report ---------- */
function vFinancial() {
  const owed = Math.max(0, duesOwed(me) - Math.max(0, me.balance));
  const treasurer = isTreasurer(me);
  screen(`<h2>Financial Report</h2>
  <div class="card"><h3>Pay Dues</h3>
    <p>Your balance: <span class="${balanceClass(me.balance)}">${money(me.balance)}</span><br>
    <span class="muted">Active dues ${money(CLUB.duesActiveMonthly)}/month, due by the second Saturday; ${money(CLUB.lateFee)} late fee after that. Retired and hang-arounds pay $0. Prospect dues vary per prospect.</span></p>
    <div class="row">
      <a class="btn btn-primary" style="text-align:center;text-decoration:none" href="${esc(DB.settings.cashAppUrl)}" target="_blank" rel="noopener">Pay with Cash App ${esc(DB.settings.cashApp)}</a>
      <button class="btn" id="payZelle">Pay with Zelle</button>
    </div>
    <p id="zelleInfo" class="muted">${DB.settings.zelle ? "Zelle: " + esc(DB.settings.zelle) : "Zelle info has not been entered yet — the Treasurer, Vice President or President adds it."}</p>
    <p class="tiny muted">Cash, Apple Pay also accepted. Cash App/Zelle payments are recorded as pending until the Treasurer confirms them.</p>
    <div class="row"><input id="payAmt" type="number" min="0" step="0.01" placeholder="Amount paid" value="${owed || ""}"><button class="btn" id="payRecord">Record payment for Treasurer confirmation</button></div>
  </div>
  ${canSeeAllDues(me) ? `<div class="card"><h3>All dues status</h3><table><tr><th>Member</th><th>Status</th><th>Balance</th></tr>
    ${DB.members.map((m) => `<tr><td>${esc(displayName(m))}</td><td>${esc(m.status)}</td><td class="${balanceClass(m.balance)}">${money(m.balance)}</td></tr>`).join("")}</table>
    <p class="tiny muted">Visible to President, Vice President, Sergeant at Arms, Treasurer and Quix only. Members see only their own balance.</p></div>` : ""}
  ${treasurer ? `<div class="card"><h3>Treasurer</h3>
    <p class="muted">All finance — dues, late fees, fines, payments, ledger, prospect dues — is Treasurer-only. Fine changes need President + Vice President approval.</p>
    <h4>Pending payments</h4>${DB.paymentsPending.length ? "<ul class='clean'>" + DB.paymentsPending.map((p) => `<li>${esc(displayName(memberById(p.memberId) || {}))} — ${money(p.amount)} via ${esc(p.method)} <button class="btn btn-small" data-confirm="${p.id}">Confirm received</button></li>`).join("") + "</ul>" : "<p class='muted'>None pending.</p>"}
    <h4>Payment destinations</h4><input id="setZelle" placeholder="Zelle destination" value="${esc(DB.settings.zelle)}">
    <input id="setCash" placeholder="Cash App $cashtag" value="${esc(DB.settings.cashApp)}">
    <button class="btn" id="setSave">Save destinations</button>
    <h4>Excel import</h4><p class="muted">Treasurer Excel/CSV import (Member, Dues Paid, Dues Owed) is still to wire up. President, Vice President and Sergeant at Arms get a notification on every import. Not live in this pilot build.</p></div>` : ""}
  <div class="card"><h3>Your ledger</h3>${DB.ledger.filter((l) => l.memberId === me.id).length ? "<ul class='clean'>" + DB.ledger.filter((l) => l.memberId === me.id).map((l) => `<li>${fmtDate(l.at)} — ${esc(l.note)}: ${money(l.amount)}</li>`).join("") + "</ul>" : "<p class='muted'>No entries yet.</p>"}</div>`);
  $("#payZelle").onclick = () => alert(DB.settings.zelle ? "Send Zelle to: " + DB.settings.zelle : "Zelle info has not been entered yet. Ask the Treasurer.");
  $("#payRecord").onclick = () => { const amt = Number($("#payAmt").value); if (!(amt > 0)) return alert("Enter the amount you paid."); const pp = { id: uid(), memberId: me.id, amount: amt, method: "Cash App/Zelle/cash", at: Date.now() }; DB.paymentsPending.push(pp); if (isUuid(me.id)) sbInsert("payments_pending", { id: pp.id, member_id: me.id, amount: amt, method: pp.method }); save(); alert("Recorded as pending. The Treasurer confirms it before it hits your ledger."); render(); };
  document.querySelectorAll("[data-confirm]").forEach((b) => b.onclick = () => { const p = DB.paymentsPending.find((x) => x.id === b.dataset.confirm); const m = memberById(p.memberId); if (m) m.balance = Number(m.balance || 0) + p.amount; DB.ledger.unshift({ id: uid(), memberId: p.memberId, amount: p.amount, note: "Dues payment confirmed (" + p.method + ")", at: Date.now() }); DB.paymentsPending = DB.paymentsPending.filter((x) => x.id !== p.id); save(); render(); });
  const ss = $("#setSave"); if (ss) ss.onclick = () => { DB.settings.zelle = $("#setZelle").value.trim(); DB.settings.cashApp = $("#setCash").value.trim() || "$shorydersmc"; DB.settings.cashAppUrl = "https://cash.app/" + DB.settings.cashApp.replace(/^\$/, "$"); save(); render(); };
}

/* ---------- Votes ---------- */
function vVotes() {
  screen(`<h2>Votes</h2>
  <p class="muted">President votes only as tiebreaker — except approving a prospect to become a member, which needs 100% of active members and the President votes normally.</p>
  ${DB.votes.length ? DB.votes.map((v) => `<div class="card"><h3>${esc(v.motion)}</h3><p>${esc(v.details || "")}</p>
    <p>Yes ${v.yes} · No ${v.no} · Abstain ${v.abstain} — <strong>${esc(v.result || "open")}</strong><br><span class="tiny muted">${fmtDate(v.at)}</span></p>
    <div class="row">${["yes", "no", "abstain"].map((s) => `<button class="btn" data-vote="${v.id}:${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join("")}</div></div>`).join("") : "<div class='card'><p class='muted'>No votes recorded yet.</p></div>"}
  <div class="card"><h3>Record a vote</h3><input id="vtMotion" placeholder="Motion"><textarea id="vtDetails" placeholder="Details"></textarea>
  <button class="btn btn-primary" id="vtAdd">Add vote</button></div>`);
  document.querySelectorAll("[data-vote]").forEach((b) => b.onclick = () => { const [id, s] = b.dataset.vote.split(":"); const v = DB.votes.find((x) => x.id === id); v[s]++; save(); render(); });
  $("#vtAdd").onclick = () => { const m = $("#vtMotion").value.trim(); if (!m) return alert("Motion is needed."); const vt = { id: uid(), motion: m, details: $("#vtDetails").value.trim(), yes: 0, no: 0, abstain: 0, result: "open", at: Date.now() }; DB.votes.unshift(vt); sbInsert("votes", { id: vt.id, motion: m, details: vt.details, result: "open" }); save(); render(); };
}

/* ---------- Minutes ---------- */
function vMinutes() {
  const canWrite = me.fullAdmin || ["Secretary", "President", "Vice President"].includes(me.title);
  screen(`<h2>Meeting Minutes</h2>
  ${DB.minutes.length ? DB.minutes.map((m) => `<div class="card"><h3>${esc(m.title)}</h3><p class="tiny muted">${fmtDate(m.at)} · by ${esc(m.by)}</p><p>${esc(m.body)}</p></div>`).join("") : "<div class='card'><p class='muted'>No minutes recorded yet.</p></div>"}
  ${canWrite ? `<div class="card"><h3>Record monthly meeting minutes</h3><input id="mnTitle" placeholder="Meeting title / date"><textarea id="mnBody" rows="6" placeholder="Minutes / notes / action items"></textarea>
  <button class="btn btn-primary" id="mnAdd">Save minutes</button>
  <p class="tiny muted">Audio recording + live transcription and sending notes to active members are not live in this pilot build.</p></div>` : "<p class='muted'>Secretary records minutes; President/VP can step in. Everyone can read.</p>"}`);
  const add = $("#mnAdd"); if (add) add.onclick = () => { const t = $("#mnTitle").value.trim(), b = $("#mnBody").value.trim(); if (!t || !b) return alert("Title and minutes are both needed."); const mn = { id: uid(), title: t, body: b, by: displayName(me), at: Date.now() }; DB.minutes.unshift(mn); sbInsert("minutes", { id: mn.id, title: t, body: b, created_by: isUuid(me.id) ? me.id : null }); save(); render(); };
}

/* ---------- Vault ---------- */
function vVault() {
  if (isProspectLike(me)) { screen("<h2>Vault</h2><div class='card'><p>Prospects and hang-arounds do not have vault access.</p></div>"); return; }
  screen(`<h2>Vault</h2><p class="muted">All active and retired members can see the vault. Officers upload/manage documents. Prospects and hang-arounds have no access.</p>
  ${DB.documents.map((d) => `<div class="card"><h3>${esc(d.title)}</h3><p>${esc(d.note || "")}</p>${d.url ? `<a class="btn" href="${esc(d.url)}" target="_blank" rel="noopener">Open / download</a>` : "<p class='tiny muted'>File link not added yet (Supabase Storage).</p>"}</div>`).join("")}
  ${isOfficer(me) ? `<div class="card"><h3>Add document link</h3><input id="docTitle" placeholder="Title (bylaws, rules, form...)"><input id="docUrl" placeholder="Supabase Storage file URL"><button class="btn btn-primary" id="docAdd">Add</button></div>` : ""}`);
  const add = $("#docAdd"); if (add) add.onclick = () => { const t = $("#docTitle").value.trim(); if (!t) return alert("Title is needed."); const dc = { id: uid(), title: t, url: $("#docUrl").value.trim(), note: "" }; DB.documents.push(dc); sbInsert("documents", { id: dc.id, title: t, storage_path: dc.url || null, uploaded_by: isUuid(me.id) ? me.id : null }); save(); render(); };
}

/* ---------- Officers ---------- */
const DUTIES = {
  "President": "Leads the club. Approves roster + fine changes with the VP. Votes only as tiebreaker (except prospect-to-member, 100% rule).",
  "Vice President": "Second in command. Approves roster + fine changes with the President.",
  "Secretary": "Member status, attendance, meeting minutes, roster requests, sends member access codes.",
  "Treasurer": "ALL finance: dues, late fees, fines, payments, ledger, prospect dues, Excel import.",
  "Sergeant at Arms": "Discipline and suspensions. No finance. Sees all dues status.",
  "Road Captain": "Only person who adds/adjusts mandatory rides and runs."
};
function vOfficers() {
  const canSuspend = me.fullAdmin || ["Sergeant at Arms", "President", "Vice President"].includes(me.title);
  screen(`<h2>Officers</h2>
  <div class="card"><h3>Suspensions</h3>${DB.suspensions.length ? "<ul class='clean'>" + DB.suspensions.map((s) => `<li><strong>${esc(s.who)}</strong> — ${esc(s.reason)}<br><span class="tiny muted">${esc(s.start)} to ${esc(s.end || "open")}</span></li>`).join("") + "</ul>" : "<p class='muted'>No one is suspended.</p>"}
  ${canSuspend ? `<input id="susWho" placeholder="Member road name"><input id="susReason" placeholder="Reason"><div class="row"><input id="susStart" type="date"><input id="susEnd" type="date"></div><button class="btn" id="susAdd">Add suspension</button>` : "<p class='tiny muted'>Only President, Vice President and Sergeant at Arms adjust suspensions.</p>"}</div>
  ${OFFICERS.map((o) => { const holder = DB.members.find((m) => m.title === o || m.secondaryTitle === o); return `<div class="card"><h3>${o}</h3><p><strong>${holder ? esc(displayName(holder)) : "Not assigned yet"}</strong></p><p class="muted">${DUTIES[o]}</p></div>`; }).join("")}
  <div class="card"><h3>Privacy rules</h3><p>Members see only their own balance. President, Vice President, Sergeant at Arms and Treasurer see everybody's dues status. Emergency contacts and government names are officers-only. Prospects see only events, rides and their own dues — no vault, no announcements. Quix has full admin access.</p></div>`);
  const add = $("#susAdd"); if (add) add.onclick = () => { const w = $("#susWho").value.trim(), r = $("#susReason").value.trim(); if (!w || !r) return alert("Member and reason are needed."); DB.suspensions.unshift({ id: uid(), who: w, reason: r, start: $("#susStart").value, end: $("#susEnd").value }); save(); render(); };
}

/* ---------- My Club (compact) ---------- */
function vMyClub() {
  const myMiles = DB.mileage.filter((x) => x.memberId === me.id).reduce((a, x) => a + Number(x.miles || 0), 0);
  const alerts = DB.alerts.filter((a) => !a.ackedBy || !a.ackedBy.includes(me.id)).length;
  screen(`<h2>My Club</h2>
  <div class="card"><h3>${esc(displayName(me))}</h3><p>${esc(displayTitle(me))}${me.fullAdmin ? " · Full admin" : ""} · ${esc(me.status)}<br>
  Dues balance: <span class="${balanceClass(me.balance)}">${money(me.balance)}</span></p>
  <div class="row"><button class="btn btn-primary" id="quickMiles">Log Miles</button><button class="btn btn-primary" id="quickPay">Pay Dues</button></div></div>
  <details class="card"><summary>Profile Details</summary>
    <p>Phone: ${esc(me.phone || "—")}<br>Email: ${esc(me.email || "—")}<br>Birthday: ${esc(me.birthday || "—")}<br>Club anniversary: ${esc(me.anniversary || "—")}<br>About: ${esc(me.about || "—")}</p>
    <input id="pfPhone" placeholder="Phone" value="${esc(me.phone)}"><input id="pfEmail" placeholder="Email" value="${esc(me.email)}">
    <label>Birthday<input id="pfBday" type="date" value="${esc(me.birthday)}"></label>
    <label>Club anniversary<input id="pfAnn" type="date" value="${esc(me.anniversary)}"></label>
    <textarea id="pfAbout" placeholder="About me">${esc(me.about)}</textarea>
    <h4>Emergency contact</h4>
    <input id="pfEmName" placeholder="Emergency contact name" value="${esc(me.emergencyName)}">
    <input id="pfEmPhone" placeholder="Emergency contact phone" inputmode="tel" value="${esc(me.emergencyPhone)}">
    <input id="pfEmRel" placeholder="Emergency contact relationship" value="${esc(me.emergencyRel)}">
    <button class="btn" id="pfSave">Save profile</button>
    <p class="tiny muted">Emergency contact info is officers-only: only officers can see it, and it never shows on your public profile.</p></details>
  <details class="card"><summary>Riding Record</summary>
    <p>Total miles logged: <strong>${myMiles.toFixed(1)}</strong></p>
    <div class="row"><input id="miAmt" type="number" min="0" step="0.1" placeholder="Miles"><button class="btn" id="miAdd">Log miles</button></div>
    <p class="tiny muted">GPS Start ride / End ride tracking: web GPS pauses when the phone screen locks. Background GPS needs a native app later.</p>
    ${DB.mileage.filter((x) => x.memberId === me.id).length ? "<ul class='clean'>" + DB.mileage.filter((x) => x.memberId === me.id).map((x) => `<li>${fmtDate(x.at)} — ${Number(x.miles).toFixed(1)} miles</li>`).join("") + "</ul>" : "<p class='muted'>No rides logged yet.</p>"}</details>
  <details class="card"><summary>Alerts ${alerts ? `(${alerts} need attention)` : ""}</summary>
    <p>${alerts ? alerts + " alert(s) need attention on Home." : "Nothing needs attention."}</p>
    <button class="btn" onclick="document.querySelector('[data-tab=home]').click()">Open Home alerts</button></details>
  <details class="card"><summary>Settings</summary>
    <label>New PIN<input id="newPin" type="password" inputmode="numeric" placeholder="At least 4 numbers"></label>
    <button class="btn" id="pinSave">Change PIN</button></details>`);
  $("#quickPay").onclick = () => { tab = "financial"; render(); };
  $("#quickMiles").onclick = () => { const el = $("#miAmt"); if (el) { el.scrollIntoView(); el.focus(); } };
  $("#pfSave").onclick = async () => {
    me.phone = $("#pfPhone").value.trim(); me.email = $("#pfEmail").value.trim();
    me.birthday = $("#pfBday").value; me.anniversary = $("#pfAnn").value; me.about = $("#pfAbout").value.trim();
    me.emergencyName = $("#pfEmName").value.trim(); me.emergencyPhone = $("#pfEmPhone").value.trim(); me.emergencyRel = $("#pfEmRel").value.trim();
    save();
    if (authSession) {
      try {
        const r = await sbFetch("rpc/update_my_profile", { method: "POST", body: JSON.stringify({
          p_phone: me.phone || null, p_birthday: me.birthday || null, p_club_anniversary: me.anniversary || null,
          p_about: me.about || null, p_emergency_name: me.emergencyName || null,
          p_emergency_phone: me.emergencyPhone || null, p_emergency_relationship: me.emergencyRel || null }) });
        if (!r.ok) { alert("Saved on this device, but syncing to the club database failed. Try again when signed in."); render(); return; }
      } catch (e) { alert("Saved on this device, but syncing to the club database failed. Try again when signed in."); render(); return; }
    }
    alert("Profile saved."); render();
  };
  $("#miAdd").onclick = () => { const v = Number($("#miAmt").value); if (!(v > 0)) return alert("Enter miles greater than 0."); const ml = { id: uid(), memberId: me.id, miles: v, at: Date.now() }; DB.mileage.unshift(ml); if (isUuid(me.id)) sbInsert("mileage_logs", { id: ml.id, member_id: me.id, miles: v, source: "manual" }); save(); render(); };
  $("#pinSave").onclick = () => { const p = $("#newPin").value.trim(); if (p.length < 4) return alert("PIN must be at least 4 numbers."); me.pinHash = hashPin(p); save(); alert("PIN changed."); };
}
