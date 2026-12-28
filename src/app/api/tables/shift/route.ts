import { requireStaffNotKitchen } from '@/server/auth';
import { rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, json, readBody, route } from '@/server/http';
import { broadcast, staffMessage } from '@/server/realtime';
import { toPositiveInt } from '@/server/validate';
import { assertTablesOpen } from '@/server/order-lock';
import { tableLabel } from '@/lib/tables';

const SHIFT_ERRORS: Record<string, [number, string]> = {
  SAME_TABLE: [400, 'Choose a different table.'],
  TABLE_NOT_FOUND: [404, 'That table does not exist.'],
  NO_ORDER: [409, 'That table has no running order to shift.'],
  TABLE_MERGED: [400, 'That table is merged. Separate it first, then shift it.'],
  TABLE_NOT_FREE: [409, 'The new table was just taken. Choose another free table.'],
  TABLE_BUSY: [409, 'Someone is ordering or billing on that table right now. Try again in a moment.'],
};

// Captain, manager or admin: guests who already ordered move to another, free table.
//   POST { from, to }
// The same order moves; nothing is printed and the old table becomes free.
export const POST = route(async (req) => {
  const ctx = await requireStaffNotKitchen();
  const body = await readBody(req);
  const from = toPositiveInt(body.from, { min: 1, max: 9999 });
  const to = toPositiveInt(body.to, { min: 1, max: 9999 });
  if (!from || !to) throw new ApiError(400, 'Choose both tables.');

  await assertTablesOpen(ctx, [from, to]);

  let result: { order_id: string };
  try {
    result = await rpc('shift_table', {
      p: {
        restaurant_id: ctx.restaurantId, from, to,
        old_name: `Table ${tableLabel(from)} Guest`, new_name: `Table ${tableLabel(to)} Guest`,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const key = Object.keys(SHIFT_ERRORS).find(k => msg.includes(k));
    if (key) throw new ApiError(...SHIFT_ERRORS[key]);
    if (/PGRST202|Could not find the function/i.test(msg)) throw new ApiError(400, 'Run the Shift Table SQL in Supabase first.');
    throw err;
  }

  const order = await getOrder(result.order_id, ctx.restaurantId);
  await broadcast([
    staffMessage(ctx.restaurantId, 'table-updated'),
    // Own event: "order-updated" would tell the kitchen that dishes were added
    staffMessage(ctx.restaurantId, 'table-shifted', { order, from, to }),
  ]);
  return json({ message: `${tableLabel(from)} shifted to ${tableLabel(to)}`, order });
}, 400);
