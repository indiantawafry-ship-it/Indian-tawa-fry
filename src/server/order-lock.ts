import 'server-only';
import type { StaffContext } from './auth';
import { db, must, rpc } from './db';
import { ApiError } from './http';
import type { OrderDoc } from './mappers';
import { canOpenOrder, lockedMessage } from '@/lib/my-order';

type Owned = { tableNumber?: number | null; waiterId?: string | null; waiterName?: string | null };

/** Refuses a captain who tries to use another captain's order. */
export function assertCanOpen(ctx: StaffContext, order: Owned, tableNumber?: number | null) {
  if (!canOpenOrder(order, ctx.user)) throw new ApiError(403, lockedMessage(order, tableNumber ?? order.tableNumber), 'TABLE_LOCKED');
}

/** The same for tables: none of them (or their main table) may run with another captain. */
export async function assertTablesOpen(ctx: StaffContext, tableNumbers: number[]) {
  if (ctx.user.role !== 'waiter' || !tableNumbers.length) return;
  type Row = { table_number: number; current_order_id: string | null; merged_into: number | null };
  const read = async (numbers: number[]) => (numbers.length
    ? must(await db().from('restaurant_tables').select('table_number, current_order_id, merged_into')
        .eq('restaurant_id', ctx.restaurantId).in('table_number', numbers)) as Row[]
    : []);
  const asked = await read(tableNumbers);
  const mains = await read(asked.map(t => t.merged_into).filter((n): n is number => Boolean(n)));
  const ids = [...asked, ...mains].map(t => t.current_order_id).filter((id): id is string => Boolean(id));
  if (!ids.length) return;
  const orders = must(await db().from('orders').select('table_number, waiter_id, waiter_name').eq('restaurant_id', ctx.restaurantId).in('id', ids)) as { table_number: number | null; waiter_id: string | null; waiter_name: string | null }[];
  orders.forEach(o => assertCanOpen(ctx, { tableNumber: o.table_number, waiterId: o.waiter_id, waiterName: o.waiter_name }));
}

/** What a captain gets of another captain's running table: that it is running and with whom, no dishes or amount. */
export const lockedStub = (o: OrderDoc & { joinedTables: number[] }) => ({
  _id: o._id, orderType: o.orderType, tableNumber: o.tableNumber, joinedTables: o.joinedTables,
  waiterId: o.waiterId, waiterName: o.waiterName, status: o.status, createdAt: o.createdAt,
  items: [], totalAmount: 0, locked: true,
});

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Opens a free table for one order at a time. Two captains sending the first order of the same
 * table together would otherwise both land on one order: the second one waits here until the
 * first is saved, and is then refused like on any table that runs with another captain.
 */
export async function openingTable<T>(ctx: StaffContext, tableId: string, place: () => Promise<T>): Promise<T> {
  const currentOrder = async () => {
    const t = must(await db().from('restaurant_tables').select('current_order_id').eq('id', tableId).maybeSingle()) as { current_order_id: string | null } | null;
    if (!t?.current_order_id) return null;
    return must(await db().from('orders').select('table_number, waiter_id, waiter_name').eq('id', t.current_order_id).maybeSingle()) as { table_number: number | null; waiter_id: string | null; waiter_name: string | null } | null;
  };
  const check = (o: Awaited<ReturnType<typeof currentOrder>>) => {
    if (o) assertCanOpen(ctx, { tableNumber: o.table_number, waiterId: o.waiter_id, waiterName: o.waiter_name });
  };

  const running = await currentOrder();
  check(running);
  if (running) return place();

  // One key per table, taken by the first request; it frees itself after 10 s if that request died
  const key = `table-open:${tableId}`;
  let mine = false;
  for (let i = 0; i < 60 && !mine; i++) {
    mine = (await rpc('hit_rate_limit', { p_key: key, p_window_seconds: 10, p_max: 1 }) as { allowed: boolean }).allowed;
    if (!mine) await pause(200);
  }
  if (!mine) throw new ApiError(409, 'Someone is ordering on this table right now. Try again in a moment.');
  try {
    check(await currentOrder());
    return await place();
  } finally {
    await db().from('rate_limits').delete().eq('key', key);
  }
}
