// Dishes a captain's phone sends after an outage: the name and price are taken from the menu, so
// a phone can never decide what a dish costs. Matched by menu id, else by exact name (a dish that
// was deleted and added again). Dishes that are not on the menu at all are returned in `missing`.

export type OfflineItem = { menu_item_id: string | null; name: string; price: number; quantity: number; notes: string };
type MenuRow = { id: string; name: string; price: number | string };

export function priceFromMenu(items: OfflineItem[], menu: MenuRow[]): { items: OfflineItem[]; missing: string[] } {
  const byId = new Map(menu.map(m => [m.id, m]));
  const byName = new Map(menu.map(m => [m.name.trim().toLowerCase(), m]));
  const missing: string[] = [];
  const out: OfflineItem[] = [];
  for (const i of items) {
    const m = (i.menu_item_id && byId.get(i.menu_item_id)) || byName.get(i.name.trim().toLowerCase());
    if (m) out.push({ ...i, menu_item_id: m.id, name: m.name, price: Number(m.price) });
    else missing.push(i.name);
  }
  return { items: out, missing: [...new Set(missing)] };
}
