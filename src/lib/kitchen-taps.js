// The cook's taps (Start / Ready) that the server has not confirmed yet, one entry per dish:
//   { [itemId]: { orderId, started?: true, ready?: true | false } }
// Shown on top of the orders at once, kept on the tablet, and sent when the internet is there.

export const addTaps = (taps, orderId, itemIds, change) => {
  const next = { ...taps };
  itemIds.forEach(id => { next[id] = { ...next[id], orderId, ...change }; });
  return next;
};

// The order as the cook should see it. Served dishes are never changed.
export const withTaps = (order, taps) => {
  if (!order.items.some(i => taps[i._id] && !i.served)) return order;
  return {
    ...order,
    items: order.items.map(i => {
      const t = taps[i._id];
      if (!t || i.served) return i;
      return { ...i, ...(t.started ? { started: true } : {}), ...(t.ready !== undefined ? { ready: t.ready } : {}) };
    }),
  };
};

// The next request to send: one order, one kind (Start before Ready). null when nothing waits.
export const nextRequest = (taps) => {
  const all = Object.entries(taps);
  if (!all.length) return null;
  const { orderId } = all[0][1];
  const mine = all.filter(([, t]) => t.orderId === orderId);
  const pick = (test) => mine.filter(([, t]) => test(t)).map(([id]) => id);
  const start = pick(t => t.started);
  if (start.length) return { orderId, kind: 'started', value: true, itemIds: start };
  const ready = pick(t => t.ready === true);
  if (ready.length) return { orderId, kind: 'ready', value: true, itemIds: ready };
  return { orderId, kind: 'ready', value: false, itemIds: pick(t => t.ready === false) };
};

// The server has this request now. A dish tapped again meanwhile keeps its newer tap.
export const confirmTaps = (taps, { kind, value, itemIds }) => {
  const next = { ...taps };
  itemIds.forEach(id => {
    const t = next[id];
    if (!t || t[kind] !== value) return;
    const rest = { ...t };
    delete rest[kind];
    if (rest.started === undefined && rest.ready === undefined) delete next[id]; else next[id] = rest;
  });
  return next;
};

export const dropOrder = (taps, orderId) => Object.fromEntries(Object.entries(taps).filter(([, t]) => t.orderId !== orderId));
