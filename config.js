// SHO RYDERS MC Arizona — pilot configuration
// Fill these in from Supabase Dashboard > Project Settings > API.
// If Supabase tables/RLS are not reachable yet, the app falls back to
// LOCAL PILOT MODE: data stored in this browser/device only (localStorage),
// seeded with Quix (full admin) and an otherwise empty roster.
// Never put the Supabase service-role key here. Anon key only.
window.SHO_CONFIG = {
  SUPABASE_URL: "https://hmzrnkcwdvesvwumlsks.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_0oShf6qvV76Xqyd90eaIug_9E5W9mtV", // publishable (public) key only
  // Optional club art hosted in Supabase Storage (public bucket).
  // Leave blank to use the built-in purple/chrome CSS art.
  HOME_PHOTO_URL: "",      // e.g. Supabase Storage public URL for the home photo
  LOGO_URL: "",
  CLUB: {
    name: "SHO RYDERS MC Arizona",
    cashApp: "$shorydersmc",
    cashAppUrl: "https://cash.app/$shorydersmc",
    zelle: "520-270-3180",             // Treasurer / VP / President enters Zelle destination in-app
    duesActiveMonthly: 40, // dollars
    lateFee: 2,            // dollars, after the 2nd Saturday
    meetingRule: "Second Saturday of every month, 11:00 a.m."
  }
};
