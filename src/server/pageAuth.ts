import 'server-only';
import { redirect, unstable_rethrow } from 'next/navigation';
import { lookupStaff } from './auth';
import { restaurantInfo, staffUser } from './mappers';

// Session for the root layout (null when signed out or Supabase isn't configured yet).
export async function currentSession() {
  try {
    const res = await lookupStaff();
    if (!res.ok) return null;
    return { user: staffUser(res.ctx.user), restaurant: restaurantInfo(res.ctx.restaurant) };
  } catch (err) {
    unstable_rethrow(err); // let Next.js handle its own control-flow errors
    console.error('Could not read the staff session:', err);
    return null;
  }
}

// Server-side route protection for the staff areas (ProtectedRoute in App.js).
// No internet (database not reachable): open Offline Billing, not the login page.
export async function requirePageRole(roles: string[], offlinePath = '/offline-billing') {
  const session = await currentSession();
  if (!session) {
    let unreachable = false;
    try { const res = await lookupStaff(); unreachable = !res.ok && res.reason === 'unreachable'; } catch (err) { unstable_rethrow(err); unreachable = true; }
    redirect(unreachable ? offlinePath : '/login');
  }
  if (!roles.includes(session.user.role)) redirect('/');
  return session;
}

export function homeFor(role: string) {
  return role === 'admin' || role === 'manager' ? '/admin/dashboard'
    : role === 'waiter' ? '/waiter/tables'
    : '/kitchen/orders';
}
