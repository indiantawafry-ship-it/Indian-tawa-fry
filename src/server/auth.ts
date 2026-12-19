import 'server-only';
import { cache } from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { db } from './db';
import { ApiError } from './http';
/* eslint-disable @typescript-eslint/no-explicit-any */

// Sent with 401/403 when the staff login itself is no longer valid (expired, deactivated...)
export const SESSION_INVALID = 'SESSION_INVALID';

export type StaffRow = { id: string; restaurant_id: string; name: string; email: string; role: 'admin' | 'manager' | 'waiter' | 'kitchen'; active: boolean };
export type RestaurantRow = Record<string, any> & { id: string; name: string; gst_rate: number | string; active: boolean };

export type StaffContext = { kind: 'staff'; user: StaffRow; restaurant: RestaurantRow; restaurantId: string };

type StaffLookup =
  | { ok: true; ctx: StaffContext }
  | { ok: false; reason: 'none' | 'invalid' | 'deactivated' | 'restaurant-inactive' | 'unreachable' };

// No internet / database not answering: NOT the same as "logged out". Treating it as logged out
// used to send staff to the login page (and log the app out) whenever the connection dropped.
export function isUnreachable(err: unknown) {
  const e = err as { name?: string; status?: number; message?: string; code?: string } | null;
  if (!e) return false;
  return e.name === 'AuthRetryableFetchError' || e.status === 0
    || /fetch failed|network|timed? ?out|ECONN|ENOTFOUND|EAI_AGAIN|socket|terminated/i.test(`${e.message || ''} ${e.code || ''}`);
}

// Speed: the staff profile + restaurant is kept for a few seconds per server instance, so a
// screen that loads 4 things at once (and a burst of sidebar clicks) asks the database once,
// not every time. Short on purpose: a deactivated account or changed role applies within
// STAFF_TTL_MS everywhere, and at once on the instance that made the change (forgetStaff).
const STAFF_TTL_MS = 10_000;
const staffCache = new Map<string, { at: number; row: any }>();

export function forgetStaff(userId?: string) {
  if (userId) staffCache.delete(userId);
  else staffCache.clear();
}

// { row } when the database answered (row null = no such staff), { failed } when it could not
async function staffRow(userId: string): Promise<{ row: any; failed?: boolean }> {
  const hit = staffCache.get(userId);
  if (hit && Date.now() - hit.at < STAFF_TTL_MS) return { row: hit.row };
  let data = null;
  let error = null;
  try {
    ({ data, error } = await db().from('staff').select('*, restaurants(*)').eq('id', userId).maybeSingle());
  } catch (err) {
    void err;
    return { row: null, failed: true };
  }
  if (error) return { row: null, failed: true };
  if (staffCache.size > 500) staffCache.clear();
  if (data) staffCache.set(userId, { at: Date.now(), row: data });
  return { row: data };
}

// Resolves the Supabase session cookie into the staff profile and restaurant.
// cache(): within one page render (root layout + section layout) it runs once.
export const lookupStaff = cache(async function lookupStaff(): Promise<StaffLookup> {
  const supabase = await createSupabaseServerClient();
  let claims;
  try {
    claims = await supabase.auth.getClaims();
  } catch (err) {
    return { ok: false, reason: isUnreachable(err) ? 'unreachable' : 'none' };
  }
  const { data, error } = claims;
  const userId = data?.claims?.sub;
  if (error && isUnreachable(error)) return { ok: false, reason: 'unreachable' };
  if (error || !userId) return { ok: false, reason: 'none' };

  const found = await staffRow(userId);
  if (found.failed) return { ok: false, reason: 'unreachable' };
  const staff = found.row;
  // A login whose role no longer exists (e.g. the old queue manager) cannot use the POS
  if (!staff || !['admin', 'manager', 'waiter', 'kitchen'].includes(staff.role)) return { ok: false, reason: 'invalid' };
  if (!staff.active) return { ok: false, reason: 'deactivated' };
  const cached = (staff as any).restaurants as RestaurantRow | null;
  if (!cached || !cached.active) return { ok: false, reason: 'restaurant-inactive' };

  // Copies, so no caller can change the cached row
  const restaurant = { ...cached } as RestaurantRow;
  const user = { ...(staff as any) };
  delete user.restaurants;
  return { ok: true, ctx: { kind: 'staff', user, restaurant, restaurantId: restaurant.id } };
});

// middleware/auth.js `auth`: a valid, active staff login is required.
export async function requireStaff(): Promise<StaffContext> {
  const res = await lookupStaff();
  if (res.ok) return res.ctx;
  switch (res.reason) {
    case 'none': throw new ApiError(401, 'No token provided', SESSION_INVALID);
    case 'invalid': throw new ApiError(401, 'Invalid token', SESSION_INVALID);
    case 'deactivated': throw new ApiError(403, 'Account is deactivated', SESSION_INVALID);
    // The login is fine; the database just can't be reached right now (no internet): never log out
    case 'unreachable': throw new ApiError(503, 'The POS can\'t reach the database right now. Check the internet and try again.');
    default: throw new ApiError(403, 'This restaurant account is inactive. Please contact support.', SESSION_INVALID);
  }
}

export function assertAdmin(ctx: StaffContext) {
  if (ctx.user.role !== 'admin') throw new ApiError(403, 'Admin access required');
}

// Admin or manager: everything except Staff and Settings, which stay admin-only.
export const MANAGER_ROLES = ['admin', 'manager'];
export const isManagerRole = (role: string) => MANAGER_ROLES.includes(role);

export function assertManager(ctx: StaffContext) {
  if (!isManagerRole(ctx.user.role)) throw new ApiError(403, 'Manager access required');
}

// "Waiter-level" actions (orders, tables). The kitchen has its own screen and may not do these.
export function assertNotKitchen(ctx: StaffContext) {
  if (ctx.user.role === 'kitchen') throw new ApiError(403, 'Not authorized');
}

export async function requireAdmin(): Promise<StaffContext> {
  const ctx = await requireStaff();
  assertAdmin(ctx);
  return ctx;
}

// For everything the manager may also do (billing, menu, tables, orders, customers...)
export async function requireManager(): Promise<StaffContext> {
  const ctx = await requireStaff();
  assertManager(ctx);
  return ctx;
}

export async function requireStaffNotKitchen(): Promise<StaffContext> {
  const ctx = await requireStaff();
  assertNotKitchen(ctx);
  return ctx;
}

export async function activeRestaurant(): Promise<RestaurantRow | null> {
  const { data } = await db().from('restaurants').select('*').eq('active', true).order('created_at').limit(1).maybeSingle();
  return (data as RestaurantRow) || null;
}

// middleware/auth.js `optionalAuth`: staff if signed in, otherwise the single active restaurant.
export async function optionalStaff(): Promise<{ staff: StaffContext | null; restaurant: RestaurantRow | null }> {
  const res = await lookupStaff();
  if (res.ok) return { staff: res.ctx, restaurant: res.ctx.restaurant };
  return { staff: null, restaurant: await activeRestaurant() };
}
