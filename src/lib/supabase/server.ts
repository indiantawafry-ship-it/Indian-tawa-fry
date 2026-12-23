import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies, headers } from 'next/headers';
import { isHttps, safeCookie } from './cookie-safety';

// Supabase client bound to the signed-in staff member's session cookies.
// Used for authentication only; data access goes through src/server/db.ts after the
// route has authorised the request.
export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  const https = isHttps(await headers());
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, safeCookie(options, https)));
          } catch {
            // Called from a Server Component: cookies are read-only there. The proxy refreshes them.
          }
        },
      },
    }
  );
}
