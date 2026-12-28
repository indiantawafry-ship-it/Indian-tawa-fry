import { describe, expect, it } from 'vitest';
import { paidBy, paymentOf, paymentText, restOf } from '@/lib/payments';

describe('a bill paid by UPI and cash', () => {
  it('₹3000 with ₹2000 UPI is ₹1000 cash', () => {
    expect(paymentOf(3000, 'cash', 2000)).toEqual({ paymentMode: 'both', cashAmount: 1000, upiAmount: 2000, cardAmount: 0 });
    expect(paymentText(paymentOf(3000, 'cash', '2000.00'))).toBe('Cash ₹1,000 + UPI ₹2,000');
  });
  it('one method stays as it was', () => {
    expect(paymentOf(500, 'upi', null)).toMatchObject({ paymentMode: 'upi', upiAmount: 500, cashAmount: 0 });
    expect(paymentOf(500, 'cash')).toMatchObject({ paymentMode: 'cash', cashAmount: 500 });
  });
  it('an edited bill keeps the UPI part; the rest is cash', () => {
    expect(paymentOf(3500, 'cash', 2000)).toMatchObject({ cashAmount: 1500, upiAmount: 2000 });
    expect(paymentOf(1800, 'cash', 2000)).toMatchObject({ paymentMode: 'upi', upiAmount: 1800, cashAmount: 0 });
  });
  it('reports: each method gets its own part, and together they are the total', () => {
    const bills = [[3000, 'cash', 2000], [500, 'cash', null], [700, 'upi', null], [0, 'cash', null]].map(([t, m, s]) => ({ ...paymentOf(t, m as string, s), totalAmount: t as number }));
    expect(paidBy(bills, 'cash')).toEqual({ bills: 3, amount: 1500 });
    expect(paidBy(bills, 'upi')).toEqual({ bills: 2, amount: 2700 });
  });
  it('typing one amount gives the other', () => {
    expect(restOf(3000, '2000')).toBe('1000');
    expect(restOf(99.5, '50.25')).toBe('49.25');
    for (const bad of ['', '0', '3000', '4000', 'abc', '1.2.3']) expect(restOf(3000, bad)).toBe('');
  });
});
