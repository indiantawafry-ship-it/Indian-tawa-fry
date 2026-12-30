import 'server-only';
import { tableLabel } from '@/lib/tables';

/** The name to store when the manager types one on the bill; an emptied box goes back to the POS's own name. */
export const storedCustomerName = (typed: unknown, place: { orderType?: string; tableNumber?: number | null }) => {
  const name = String(typed ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return name || (place.orderType === 'takeaway' || !place.tableNumber ? 'Takeaway Customer' : `Table ${tableLabel(place.tableNumber)} Guest`);
};
