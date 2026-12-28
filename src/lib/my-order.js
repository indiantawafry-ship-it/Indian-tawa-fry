import { tableLabel } from './tables';

// Kitchen alerts go only to the captain who took the order. An order that no longer has a captain
// (that login was deleted) alerts every captain, so its food is never forgotten.
export const isMyOrder = (order, user) => !order?.waiterId || order.waiterId === (user?._id || user?.id);

// A running order belongs to the captain who took it: other captains only see that the table is
// running. The admin, the manager and the kitchen are not limited.
export const canOpenOrder = (order, user) => user?.role !== 'waiter' || isMyOrder(order, user);

export const lockedMessage = (order, tableNumber = order?.tableNumber) =>
  `${tableNumber ? `Table ${tableLabel(tableNumber)}` : 'This order'} is running with ${order?.waiterName || 'another captain'}`;
