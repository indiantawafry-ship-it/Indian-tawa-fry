// The dishes of a bill as Bill History → Edit & Print shows and saves them. Used by the screen
// AND the server, so the total on the screen is always the total that is saved.
//
// One line per dish AND price: when a dish's price changed while the table was eating, the bill
// has that dish at two prices, and each one keeps its own quantity and price.

export type BillLine = { name: string; price: number; quantity: number };

export const lineKey = (name: unknown, price: unknown) =>
  `${String(name ?? '').trim().toLowerCase()}|${(Number(price) || 0).toFixed(2)}`;

export function billLines(items: { name: string; price: number | string; quantity: number | string }[] = []): BillLine[] {
  const lines = new Map<string, BillLine>();
  for (const i of items) {
    const key = lineKey(i.name, i.price);
    const line = lines.get(key);
    if (line) line.quantity += Number(i.quantity) || 0;
    else lines.set(key, { name: i.name, price: Number(i.price) || 0, quantity: Number(i.quantity) || 0 });
  }
  return [...lines.values()];
}

// The price already billed for this dish; null when the dish is not on the bill, or when it is
// there at several prices and `price` is none of them (then nobody may guess).
export function billedPrice(lines: BillLine[], name: string, price?: unknown): { onBill: boolean; price: number | null } {
  const same = lines.filter(l => l.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!same.length) return { onBill: false, price: null };
  if (same.length === 1) return { onBill: true, price: same[0].price };
  const exact = price === undefined || price === null ? undefined : same.find(l => lineKey(l.name, l.price) === lineKey(name, price));
  return { onBill: true, price: exact ? exact.price : null };
}
