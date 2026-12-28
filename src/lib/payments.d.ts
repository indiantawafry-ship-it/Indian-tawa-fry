type Paid = { paymentMode: string; cashAmount: number; upiAmount: number; cardAmount: number };
export function paymentOf(totalAmount: unknown, mode: string, splitUpi?: unknown): Paid;
export function paidBy(bills: { paymentMode: string; totalAmount: number; cashAmount?: number; upiAmount?: number }[], mode: 'cash' | 'upi' | 'card'): { bills: number; amount: number };
export function paymentLabel(mode: string): string;
export function paymentText(bill: { paymentMode: string; cashAmount?: number; upiAmount?: number }): string;
export function restOf(totalAmount: number | string, typed: number | string): string;
