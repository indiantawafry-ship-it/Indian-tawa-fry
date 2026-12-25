import { describe, expect, it } from 'vitest';
import { addTaps, confirmTaps, dropOrder, nextRequest, withTaps } from '@/lib/kitchen-taps';

const order = { _id: 'o1', items: [
  { _id: 'a', served: false, started: false, ready: false },
  { _id: 'b', served: true, started: true, ready: true },
] };

describe('kitchen taps kept without internet', () => {
  it('shows taps on the order at once, never on a served dish', () => {
    const o = withTaps(order, addTaps({}, 'o1', ['a', 'b'], { started: true, ready: false }));
    expect(o.items[0]).toMatchObject({ started: true, ready: false });
    expect(o.items[1]).toMatchObject({ started: true, ready: true });
    expect(withTaps(order, {})).toBe(order);
  });
  it('sends Start before Ready, one order at a time', () => {
    let t = addTaps({}, 'o1', ['a'], { started: true });
    t = addTaps(t, 'o1', ['a', 'c'], { ready: true });
    t = addTaps(t, 'o2', ['z'], { ready: false });
    const first = nextRequest(t)!;
    expect(first).toEqual({ orderId: 'o1', kind: 'started', value: true, itemIds: ['a'] });
    t = confirmTaps(t, first);
    const second = nextRequest(t)!;
    expect(second).toEqual({ orderId: 'o1', kind: 'ready', value: true, itemIds: ['a', 'c'] });
    t = confirmTaps(t, second);
    const third = nextRequest(t)!;
    expect(third).toEqual({ orderId: 'o2', kind: 'ready', value: false, itemIds: ['z'] });
    expect(nextRequest(confirmTaps(t, third))).toBeNull();
  });
  it('keeps a newer tap made while the older one was being sent', () => {
    const t = addTaps({}, 'o1', ['a'], { ready: true });
    const req = nextRequest(t)!;
    const changed = addTaps(t, 'o1', ['a'], { ready: false });
    expect(nextRequest(confirmTaps(changed, req))).toMatchObject({ value: false, itemIds: ['a'] });
  });
  it('forgets the taps of an order that was closed', () => {
    const t = addTaps(addTaps({}, 'o1', ['a'], { ready: true }), 'o2', ['z'], { ready: true });
    expect(Object.keys(dropOrder(t, 'o1'))).toEqual(['z']);
  });
});
