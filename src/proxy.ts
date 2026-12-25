import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isHttps, safeCookie } from '@/lib/supabase/cookie-safety';

// Keeps the Supabase Auth session cookie fresh on every request and sends signed-out
// visitors of the staff areas to /login. Role checks happen in the server layouts and in
// every API route; this is only the first line.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const https = isHttps(request.headers, request.nextUrl.protocol);
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, safeCookie(options, https)));
      },
    },
  });

  let signedIn = false;
  let unreachable = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
    unreachable = !signedIn && Boolean(error) && isUnreachableError(error);
  } catch (err) {
    unreachable = isUnreachableError(err);
  }
  const path = request.nextUrl.pathname;
  if (!signedIn && /^\/(admin|waiter|kitchen)(\/|$)/.test(path)) {
    // Logged in, but no internet to check it: Offline Billing instead of the login page
    const hasLogin = request.cookies.getAll().some(c => c.name.startsWith('sb-') && c.name.includes('auth-token'));
    const to = request.nextUrl.clone();
    to.pathname = unreachable && hasLogin ? (path.startsWith('/waiter') ? '/offline-orders' : path.startsWith('/kitchen') ? '/offline-kitchen' : '/offline-billing') : '/login';
    to.search = '';
    return NextResponse.redirect(to);
  }
  return response;
}

function isUnreachableError(err: unknown) {
  const e = err as { name?: string; status?: number; message?: string } | null;
  return Boolean(e) && (e!.name === 'AuthRetryableFetchError' || e!.status === 0
    || /fetch failed|network|timed? ?out|ECONN|ENOTFOUND|EAI_AGAIN|socket|terminated/i.test(e!.message || ''));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
