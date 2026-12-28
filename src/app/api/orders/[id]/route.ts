import { isManagerRole, requireStaff, requireStaffNotKitchen } from '@/server/auth';
import { db, rpc } from '@/server/db';
import { getOrder, getOrderRow } from '@/server/data';
import { ApiError, json, readBody, route } from '@/server/http';
import { orderDoc } from '@/server/mappers';
import { checkForTable, mergeOrderItems, restoreItemTables } from '@/server/orders';
import { cancellationMessages, recordCancellations } from '@/server/cancellations';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { toPositiveInt } from '@/server/validate';
import { assertCanOpen } from '@/server/order-lock';
import { clearBillRequest } from '@/server/bill-request';

export const GET = route(async (_req, { id }) => {
  const ctx = await requireStaff();
  const order = await getOrder(id, ctx.restaurantId);
  if (!order) throw new ApiError(404, 'Order not found');
  assertCanOpen(ctx, order);
  return json(order);
});

// Waiter edits the items of an open order — batch-aware merge (see src/server/orders.ts).
export const PUT = route(async (req, { id }) => {
  const ctx = await requireStaffNotKitchen();
  const body = await readBody(req);

  const row = await getOrderRow(id, ctx.restaurantId);
  if (!row || ['completed', 'cancelled'].includes(row.status)) throw new ApiError(404, 'Order not found or already closed');
  const order = orderDoc(row);
  assertCanOpen(ctx, order);

  let removed: Awaited<ReturnType<typeof mergeOrderItems>>['removed'] = [];
  const p: Record<string, unknown> = {
    order_id: order._id,
    restaurant_id: ctx.restaurantId,
    expected_version: row.version,
    items: null,
  };

  if (Array.isArray(body.items)) {
    const merged = await mergeOrderItems(order, body.items, ctx.restaurantId);
    if (merged.items.length === 0) {
      throw new ApiError(400, 'An order needs at least one item. Cancel the order instead.');
    }
    if (merged.removed.length && !isManagerRole(ctx.user.role)) {
      throw new ApiError(403, 'Only the admin or manager can cancel dishes that were sent to the kitchen.');
    }
    p.items = merged.items;
    removed = merged.removed;
    if (merged.addedNewBatch) {
      p.batch_count = merged.nextBatch;
      // More dishes for the table: the ticket goes back to the kitchen's New tab, whatever stage
      // the order was at. The chef taps Start Cooking -> Cooking -> Ready, like a first order.
      p.status = 'pending';
    }
    p.last_updated_by_waiter = new Date().toISOString();
  } else if (order.items.length === 0) {
    throw new ApiError(400, 'An order needs at least one item. Cancel the order instead.');
  }

  if (body.notes !== undefined) p.notes = String(body.notes).slice(0, 300);
  const customerCount = toPositiveInt(body.customerCount, { min: 1, max: 100 });
  if (customerCount) p.customer_count = customerCount;

  // Merged tables: new dishes are for the table the captain is ordering from
  const forTable = await checkForTable(ctx.restaurantId, order.tableNumber, body.forTable);

  try {
    await rpc('edit_order', { p });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('ORDER_NOT_FOUND')) throw new ApiError(404, 'Order not found or already closed');
    if (msg.includes('ORDER_CHANGED')) throw new ApiError(409, 'This order was just changed by someone else. Please reopen it and try again.');
    throw err;
  }

  await restoreItemTables(order._id, order.items, p.batch_count ? { batch: Number(p.batch_count), forTable } : undefined);
  // Saving the order re-creates its dishes: keep the kitchen's "started cooking" marks
  const startedIds = order.items.filter(i => i.started).map(i => i._id);
  if (startedIds.length) {
    await db().from('order_items').update({ started: true }).eq('order_id', order._id).in('id', startedIds);
  }
  const requestCleared = p.batch_count ? await clearBillRequest(order._id) : false;
  const updated = (await getOrder(order._id, ctx.restaurantId))!;
  // Dishes taken off while editing are cancellations too: record them and tell the kitchen
  await recordCancellations(ctx, order, removed, 'Removed while editing the order', false);
  await broadcast([...orderMessages('order-updated', updated), ...(removed.length ? cancellationMessages(updated, removed, false, ctx.user.name) : []), ...(requestCleared ? [staffMessage(ctx.restaurantId, 'table-updated')] : [])]);
  return json(updated);
}, 400);
