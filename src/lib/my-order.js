// Kitchen alerts go only to the captain who took the order. An order that no longer has a captain
// (that login was deleted) alerts every captain, so its food is never forgotten.
export const isMyOrder = (order, user) => !order?.waiterId || order.waiterId === (user?._id || user?.id);
