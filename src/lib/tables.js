// Table numbers and AC / Non-AC sections, shared by the server and every screen.
//
// The database keeps whole numbers, block * 100 + table. The hotel names its tables by section:
//   101 -> "LT.1" (Lower), 201 -> "UP.1" (Upper), 301 -> "DT.1" (Dastarkhan).
// Any other number keeps the old style: 402 -> "T4.2", 7 -> "T7".

export const TABLE_SECTIONS = [
  { value: 'dastarkhan', label: 'Dastarkhan' },
  { value: 'upper', label: 'Upper' },
  { value: 'lower', label: 'Lower' },
];

const BLOCKS = {
  1: { prefix: 'LT', section: 'lower' },
  2: { prefix: 'UP', section: 'upper' },
  3: { prefix: 'DT', section: 'dastarkhan' },
};

export const DEFAULT_SECTION = 'dastarkhan';

export const isSection = (value) => TABLE_SECTIONS.some(s => s.value === value);

export const sectionLabel = (section) =>
  TABLE_SECTIONS.find(s => s.value === section)?.label || 'Dastarkhan';

// The section a table's name belongs to (LT -> lower ...), or null for other numbers
export const sectionOfTable = (n) => BLOCKS[Math.floor(Number(n) / 100)]?.section || null;

export function tableLabel(n) {
  const num = Number(n);
  if (!Number.isInteger(num) || num <= 0) return n == null ? '' : String(n);
  if (num < 100) return `T${num}`;
  const block = Math.floor(num / 100);
  return BLOCKS[block] ? `${BLOCKS[block].prefix}.${num % 100}` : `T${block}.${num % 100}`;
}

// The name the captain typed for a table's guest. Orders without one are saved as
// "Table LT.1 Guest": that is not a name, so '' is returned.
export const typedGuestName = (name) => (/^Table \S+ Guest$/.test(name || '') ? '' : String(name || '').trim());

// The name printed on the bill. '' (no line on the bill) when nobody typed one: the names the POS
// fills in itself are not a customer's name.
export const billCustomerName = (name) => (/^(Takeaway Customer|Parcel( Customer| \S+)?|Offline( bill)?( · .*)?)$/i.test(String(name || '').trim())
  ? '' : typedGuestName(name));

// A bill made offline keeps its table only in this name (see tableOfBill), so it is never replaced
export const isOfflineName = (name) => /^Offline( bill)? · /.test(name || '');

// What the manager / admin reads when a captain taps "Send for Bill"
export const billRequestText = (order, sender) => [
  [order.tableNumber, ...(order.joinedTables || [])].map(tableLabel).join(' + '),
  typedGuestName(order.customerName),
  sender,
].filter(Boolean).join(' · ') + ': please print the bill';

// "LT.1", "LT1" or "1.1" -> 101, "UP.3" -> 203, "11.2" -> 1102, "7" -> 7. Anything else (or a plain number of 100+,
// which would clash with a "block.table" number) -> null.
export function parseTableNumber(input) {
  const s = String(input ?? '').trim();
  const named = /^(LT|UP|DT)\s*[-.]?\s*(\d{1,2})$/i.exec(s);
  if (named) {
    const block = Object.keys(BLOCKS).find(b => BLOCKS[b].prefix === named[1].toUpperCase());
    return Number(named[2]) >= 1 ? Number(block) * 100 + Number(named[2]) : null;
  }
  let m = /^(\d{1,2})\.(\d{1,2})$/.exec(s);
  if (m) {
    const block = Number(m[1]);
    const table = Number(m[2]);
    return block >= 1 && table >= 1 ? block * 100 + table : null;
  }
  m = /^\d{1,2}$/.exec(s);
  if (m && Number(s) >= 1) return Number(s);
  return null;
}

// The table a bill is for, or null for a parcel. A bill made offline has no table number: its table is in the name ("Offline bill · LT.1",
// or "T1.1" from a device that was not refreshed yet).
export function tableOfBill({ tableNumber, customerName }) {
  const offline = /^Offline(?: bill)? · T?(\S+)$/.exec(customerName || '');
  return Number(tableNumber) || (offline ? parseTableNumber(offline[1]) : null);
}

// The section a bill belongs to, or null for a parcel. `sections` = { table number: section }.
export function sectionOfBill(bill, sections = {}) {
  const number = tableOfBill(bill);
  return number ? sections[number] || sectionOfTable(number) : null;
}
