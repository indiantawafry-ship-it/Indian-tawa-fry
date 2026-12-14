// What goes on a kitchen KOT. Pure functions, shared by the server and the tests.
// The print program (print-agent/) only lays out what is in the payload — everything the
// kitchen sees is decided here.

import { tableLabel } from './tables';

export const KOT_KINDS = ['new', 'additional', 'cancelled', 'reprint', 'test'];

// Same dish + notes + table → one line (an order can list a dish in several rows).
function groupLines(lines) {
  const out = [];
  lines.forEach(l => {
    const same = out.find(o => o.name === l.name && o.notes === l.notes && o.forTable === l.forTable);
    if (same) same.quantity += l.quantity;
    else out.push({ ...l });
  });
  return out;
}

const line = (item, mainTable) => ({
  name: String(item.name || ''),
  quantity: Number(item.quantity) || 0,
  notes: String(item.notes || '').trim(),
  // Merged tables: the dish is for another table than the order's own
  forTable: item.tableNumber && item.tableNumber !== mainTable ? tableLabel(item.tableNumber) : '',
});

/**
 * The dishes for a KOT.
 *  - new:        every dish of the order
 *  - additional: only the dishes of `batch` (the round the captain just sent)
 *  - reprint:    every dish still on the order
 *  - cancelled:  the `removed` lines ({ name, quantity })
 */
export function kotItems(order, { kind, batch, removed } = {}) {
  const main = order?.tableNumber ?? null;
  if (kind === 'cancelled') {
    return groupLines((removed || []).filter(r => r.quantity > 0).map(r => line(r, main)));
  }
  const items = (order?.items || []).filter(i => kind !== 'additional' || (i.batchNumber || 1) === batch);
  return groupLines(items.filter(i => i.quantity > 0).map(i => line(i, main)));
}

// "21-11-2026 03:49 PM" in the restaurant's time zone
export function kotTime(date, timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(date));
  const get = (t) => parts.find(p => p.type === t)?.value || '';
  return `${get('day')}-${get('month')}-${get('year')} ${get('hour')}:${get('minute')} ${get('dayPeriod').toUpperCase()}`;
}

/** Everything the print program needs to print one KOT. */
export function kotPayload(order, { kind, items, joinedTables = [], timeZone, wholeOrder = false, by = '' }) {
  const takeaway = order?.orderType === 'takeaway';
  return {
    kind,
    orderNumber: order?.orderNumber ?? null,
    takeaway,
    tables: takeaway ? '' : [order?.tableNumber, ...joinedTables].filter(Boolean).map(tableLabel).join(' + '),
    token: takeaway ? (order?.takeawayToken || '') : '',
    captain: order?.waiterName || by || '',
    by,
    guests: takeaway ? null : (order?.customerCount || null),
    time: kotTime(new Date(), timeZone),
    notes: kind === 'cancelled' ? '' : String(order?.notes || '').trim(),
    wholeOrder,
    items,
  };
}
