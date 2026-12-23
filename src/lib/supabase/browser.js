import { createClient } from '@supabase/supabase-js';

let client = null;
let pass = null; // { token, expiresAt }
let asking = null;

// The short pass for live updates, from the server (the login cookie itself is hidden from the
// page). Asked for again when it has under 80 seconds left: the server has renewed it by then.
async function realtimePass() {
  if (pass && pass.expiresAt * 1000 - Date.now() > 80_000) return pass.token;
  asking ||= (async () => {
    const res = await fetch('/api/realtime/token', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error(`Live updates pass: ${res.status}`);
    const next = await res.json();
    pass = next;
    return next.token;
  })().finally(() => { asking = null; });
  return asking;
}

// Another person signs in or out on this device: never reuse the last person's pass
export function forgetRealtimePass() {
  pass = null;
  asking = null;
}

// Browser Supabase client (public anon key only), used only for Realtime subscriptions; all data
// and the staff login go through the /api routes.
export function getSupabaseBrowser() {
  if (!client) {
    client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      { accessToken: realtimePass }
    );
  }
  return client;
}
