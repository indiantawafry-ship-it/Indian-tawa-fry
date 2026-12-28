import { describe, expect, it } from 'vitest';
import { canOpenOrder, isMyOrder, lockedMessage } from '@/lib/my-order';

describe('kitchen alert goes to the captain who took the order', () => {
  it('own order yes, another captain no', () => {
    expect(isMyOrder({ waiterId: 'a' }, { _id: 'a' })).toBe(true);
    expect(isMyOrder({ waiterId: 'a' }, { id: 'a' })).toBe(true);
    expect(isMyOrder({ waiterId: 'a' }, { _id: 'b' })).toBe(false);
    expect(isMyOrder({ waiterId: 'a' }, null)).toBe(false);
  });
  it('an order whose captain login was deleted alerts everyone', () => {
    expect(isMyOrder({ waiterId: null }, { _id: 'b' })).toBe(true);
  });
});

describe('a running table belongs to the captain who took the order', () => {
  const order = { waiterId: 'a', waiterName: 'Arsil', tableNumber: 301 };
  it('other captains cannot open it; admin, manager and kitchen can', () => {
    expect(canOpenOrder(order, { id: 'a', role: 'waiter' })).toBe(true);
    expect(canOpenOrder(order, { id: 'b', role: 'waiter' })).toBe(false);
    expect(['admin', 'manager', 'kitchen'].every(role => canOpenOrder(order, { id: 'b', role }))).toBe(true);
    expect(canOpenOrder({ ...order, waiterId: null }, { id: 'b', role: 'waiter' })).toBe(true);
  });
  it('says who has the table', () => {
    expect(lockedMessage(order)).toBe('Table DT.1 is running with Arsil');
    expect(lockedMessage({ ...order, waiterName: '' }, 302)).toBe('Table DT.2 is running with another captain');
  });
});
