import { requireAdmin, requireManager } from '@/server/auth';
import { localDay, todaysDiscount } from '@/server/billing';
import { db, must } from '@/server/db';
import { ApiError, json, readBody, route } from '@/server/http';

/* eslint-disable @typescript-eslint/no-explicit-any */
const offerDoc = (d: any) => ({ _id: d.id, from: d.day, to: d.end_day || d.day, percent: Number(d.percent), reason: d.reason || '' });
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

// Discount offers (Settings): a % discount on every bill from one date to another.
//   GET -> today's date, today's offer (if any) and the offers that have not ended yet
export const GET = route(async () => {
  const ctx = await requireManager();
  const today = localDay();
  const rows = must(await db().from('discount_days').select('*')
    .eq('restaurant_id', ctx.restaurantId).gte('end_day', today).order('day'));
  return json({ today, todayDiscount: await todaysDiscount(ctx.restaurantId), days: rows.map(offerDoc) });
});

// Admin: add an offer.  body: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', percent, reason? }
export const POST = route(async (req) => {
  const ctx = await requireAdmin();
  const body = await readBody(req);
  const from = String(body.from || '');
  const to = String(body.to || body.from || '');
  if (!isDate(from)) throw new ApiError(400, 'Choose the From date');
  if (!isDate(to)) throw new ApiError(400, 'Choose the To date');
  if (from < localDay()) throw new ApiError(400, 'The From date must be today or later');
  if (to < from) throw new ApiError(400, 'The To date must be on or after the From date');
  const percent = Number(body.percent);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) throw new ApiError(400, 'Enter a discount between 1 and 100 %');
  const reason = String(body.reason || '').trim().slice(0, 80);

  // Only one offer per day, so a bill never has to choose between two
  const clash = must(await db().from('discount_days').select('day, end_day, percent')
    .eq('restaurant_id', ctx.restaurantId).lte('day', to).gte('end_day', from).limit(1));
  if (clash.length) {
    const c = clash[0] as any;
    throw new ApiError(400, `These dates overlap the ${Number(c.percent)}% offer (${c.day} to ${c.end_day}). Remove that one first.`);
  }

  const { data, error } = await db().from('discount_days')
    .insert({ restaurant_id: ctx.restaurantId, day: from, end_day: to, percent: Math.round(percent * 100) / 100, reason, created_by: ctx.user.id })
    .select('*').single();
  if (error) throw new ApiError(400, error.code === '23505' ? 'An offer already starts on that date.' : error.message);
  return json(offerDoc(data), 201);
}, 400);
