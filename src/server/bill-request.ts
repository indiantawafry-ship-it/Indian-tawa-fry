import 'server-only';
import { db, must } from './db';

/**
 * "Send for Bill": marks the order and its table. True only for the tap that marked it, so two
 * taps (or two phones) ask the manager once.
 */
export async function requestBill(orderId: string, restaurantId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const marked = must(await db().from('orders').update({ bill_requested: true, bill_requested_at: now })
    .eq('id', orderId).eq('restaurant_id', restaurantId).eq('bill_requested', false)
    .not('status', 'in', '("completed","cancelled")').select('id')) as { id: string }[];
  if (!marked.length) return false;
  must(await db().from('restaurant_tables').update({ bill_requested: true, bill_requested_at: now }).eq('current_order_id', orderId).select('id'));
  return true;
}

/** More dishes were ordered after "Send for Bill": the captain asks again when the guests are done. */
export async function clearBillRequest(orderId: string) {
  const cleared = must(await db().from('orders').update({ bill_requested: false, bill_requested_at: null })
    .eq('id', orderId).eq('bill_requested', true).select('id')) as { id: string }[];
  if (!cleared.length) return false;
  must(await db().from('restaurant_tables').update({ bill_requested: false, bill_requested_at: null }).eq('current_order_id', orderId).select('id'));
  return true;
}
