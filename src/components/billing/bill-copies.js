// How many copies of a bill this computer prints (Billing screen → "Print copies").
// Saved on this computer only (the manager PC prints 2: one for the guest, one for the counter).
const KEY = 'pos.billCopies';
export const DEFAULT_BILL_COPIES = 2;

export function getBillCopies() {
  try {
    const n = Number(window.localStorage.getItem(KEY));
    return Number.isInteger(n) && n >= 1 && n <= 3 ? n : DEFAULT_BILL_COPIES;
  } catch {
    return DEFAULT_BILL_COPIES;
  }
}

export function setBillCopies(n) {
  try { window.localStorage.setItem(KEY, String(n)); } catch { /* private mode: the default is used */ }
}
