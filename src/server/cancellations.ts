import 'server-only';
import type { StaffContext } from './auth';
import { db } from './db';
import type { OrderDoc } from './mappers';
import type { RemovedLine } from './orders';
import { staffMessage } from './realtime';

export const CANCEL_REASONS = ['Customer changed mind', 'Wrong order', 'Item not available', 'Other'];

// One row per cancelled dish line: what, how many, why, who.
export async function recordCancellations(ctx: StaffContext, order: OrderDoc, removed: RemovedLine[], reason: string, wholeOrder: boolean) {
  if (!removed.length) return;
  // The dish is already off the order: a failed record must not turn the cancel into an error
  const { error } = await db().from('order_cancellations').insert(removed.map(r => ({
    restaurant_id: ctx.restaurantId,
    order_id: order._id,
    order_number: order.orderNumber,
    table_number: order.tableNumber ?? null,
    item_name: r.name,
    quantity: r.quantity,
    price: r.price,
    was_served: r.served,
    whole_order: wholeOrder,
    reason,
    cancelled_by: ctx.user.id,
    cancelled_by_name: ctx.user.name,
  })));
  if (error) console.error('Could not record cancelled dishes:', error.message);
}

// Kitchen and waiters get a red alert; the guest's phone gets a short note (no staff name).
export function cancellationMessages(order: OrderDoc, removed: RemovedLine[], wholeOrder: boolean, byName: string) {
  const items = removed.map(r => ({ name: r.name, quantity: r.quantity }));
  const payload = { orderId: order._id, orderNumber: order.orderNumber, tableNumber: order.tableNumber, takeawayToken: order.takeawayToken, items, wholeOrder };
  return [
    staffMessage(order.restaurantId, 'items-cancelled', { ...payload, byName }),
  ];
}
