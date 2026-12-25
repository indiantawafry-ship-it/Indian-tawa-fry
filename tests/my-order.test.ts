import { describe, expect, it } from 'vitest';
import { isMyOrder } from '@/lib/my-order';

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
