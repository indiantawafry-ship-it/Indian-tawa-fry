export const PAYMENT_MODES: string[];
export function rewardDiscount(
  reward: { rewardType?: string; rewardValue?: number } | null | undefined,
  subtotal: number
): number;
export function computeTotals(
  subtotal: number,
  gstRate: number,
  discountAmount?: number
): { subtotal: number; discountAmount: number; taxable: number; gstRate: number; gstAmount: number; totalAmount: number };
export type BillDiscountInput = { type?: 'percent' | 'amount' | '' | null; value?: number | string | null } | null | undefined;
export function billDiscount(subtotal: number, discount: BillDiscountInput): number;
export function discountLabel(bill: { discountAmount?: number; discountType?: string; discountValue?: number; discountReason?: string } | null | undefined): string;
