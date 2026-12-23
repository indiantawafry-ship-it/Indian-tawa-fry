import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireStaff } from '@/server/auth';
import { ApiError, json, route } from '@/server/http';

// The login cookie is hidden from the browser, but live updates (Supabase Realtime) need proof of
// who is connecting. This hands out only the short pass (valid up to an hour, renewed while the
// screen is open), never the long-lasting login itself.
export const GET = route(async () => {
  await requireStaff();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ApiError(503, 'Live updates are not available right now');
  const res = json({ token: data.session.access_token, expiresAt: data.session.expires_at ?? 0 });
  res.headers.set('Cache-Control', 'no-store');
  return res;
});
