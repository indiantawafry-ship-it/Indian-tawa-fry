import 'server-only';
import { db, must } from './db';
import { isUuid } from './http';
import { billDoc, orderDoc } from './mappers';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const ORDER_SELECT = '*, order_items(*)';
export const BILL_SELECT = '*, bill_items(*)';
export const ACTIVE_STATUSES_FILTER = '("completed","cancelled")';

export async function getOrderRow(orderId: string, restaurantId: string) {
  if (!isUuid(orderId)) return null;
  return must(await db().from('orders').select(ORDER_SELECT).eq('id', orderId).eq('restaurant_id', restaurantId).maybeSingle()) as any;
}

export async function getOrder(orderId: string, restaurantId: string) {
  const row = await getOrderRow(orderId, restaurantId);
  return row ? orderDoc(row) : null;
}

export async function getBill(billId: string, restaurantId: string) {
  if (!isUuid(billId)) return null;
  const row = must(await db().from('bills').select(BILL_SELECT).eq('id', billId).eq('restaurant_id', restaurantId).maybeSingle());
  return row ? billDoc(row) : null;
}
