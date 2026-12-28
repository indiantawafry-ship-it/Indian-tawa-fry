const round2 = (n) => Math.round(n * 100) / 100;

const LABELS = { cash: 'Cash', upi: 'UPI', card: 'Card', both: 'Cash + UPI' };

/**
 * How a bill was paid, in ₹ per method. `splitUpi` is the UPI part of a bill paid both ways; the
 * rest is cash, so the parts always add up to the total (also after the bill is edited).
 */
export function paymentOf(totalAmount, mode, splitUpi) {
  const total = Number(totalAmount) || 0;
  const upi = Number(splitUpi) || 0;
  if (upi > 0 && upi < total) return { paymentMode: 'both', cashAmount: round2(total - upi), upiAmount: round2(upi), cardAmount: 0 };
  const paid = upi > 0 ? 'upi' : mode; // edited down to the UPI part or less: nothing left in cash
  return { paymentMode: paid, cashAmount: paid === 'cash' ? total : 0, upiAmount: paid === 'upi' ? total : 0, cardAmount: paid === 'card' ? total : 0 };
}

/** Bills and ₹ paid by one method. A bill paid both ways counts in Cash and in UPI, each with its part. */
export function paidBy(bills, mode) {
  const part = (b) => (b.paymentMode === 'both' ? Number(b[`${mode}Amount`]) || 0 : b.paymentMode === mode ? Number(b.totalAmount) || 0 : 0);
  const list = bills.filter(b => b.paymentMode === mode || part(b) > 0);
  return { bills: list.length, amount: round2(list.reduce((n, b) => n + part(b), 0)) };
}

export const paymentLabel = (mode) => LABELS[mode] || String(mode || '');
/** "Cash", or "Cash ₹1,000 + UPI ₹2,000" for a bill paid both ways */
export const paymentText = (b) => (b.paymentMode === 'both'
  ? `Cash ₹${Number(b.cashAmount).toLocaleString('en-IN')} + UPI ₹${Number(b.upiAmount).toLocaleString('en-IN')}`
  : paymentLabel(b.paymentMode));

/** The other part when one part is typed: 3000 with 2000 -> "1000". '' when it is not possible. */
export function restOf(totalAmount, typed) {
  const part = Number(typed);
  const rest = round2(Number(totalAmount) - part);
  return String(typed).trim() !== '' && part > 0 && rest > 0 ? String(rest) : '';
}
