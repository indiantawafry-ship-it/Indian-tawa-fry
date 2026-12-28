import { requireStaffNotKitchen } from '@/server/auth';
import { requestBill } from '@/server/bill-request';
import { getOrder } from '@/server/data';
import { ApiError, json, route } from '@/server/http';
import { assertCanOpen } from '@/server/order-lock';
import { joinedTablesByMain } from '@/server/orders';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';

// Captain: the guests are done, ask the manager / admin to print the bill. The table stays
// occupied until the bill is made in Billing.
export const POST = route(async (_req, { id }) => {
  const ctx = await requireStaffNotKitchen();
  const order = await getOrder(id, ctx.restaurantId);
  if (!order || ['completed', 'cancelled'].includes(order.status)) throw new ApiError(404, 'Order not found or already closed');
  assertCanOpen(ctx, order);
  if (order.orderType === 'takeaway') throw new ApiError(400, 'Only a table can be sent for the bill');
  if (!order.items.length) throw new ApiError(400, 'This order has no dishes');

  const first = await requestBill(order._id, ctx.restaurantId);
  const updated = (await getOrder(order._id, ctx.restaurantId))!;
  if (first) {
    const joinedTables = (updated.tableNumber && (await joinedTablesByMain(ctx.restaurantId)).get(updated.tableNumber)) || [];
    const { id: userId, name, role } = ctx.user;
    const sender = role === 'waiter' && !/^captain/i.test(name) ? `Captain ${name}` : name;
    await broadcast([
      staffMessage(ctx.restaurantId, 'bill-requested', { order: { ...updated, joinedTables }, by: { id: userId, name: sender } }),
      ...orderMessages('order-updated', updated),
      staffMessage(ctx.restaurantId, 'table-updated'),
    ]);
  } else if (!updated.billRequested) {
    throw new ApiError(404, 'Order not found or already closed');
  }
  return json(updated);
}, 400);
