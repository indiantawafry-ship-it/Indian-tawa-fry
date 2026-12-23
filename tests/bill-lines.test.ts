import { expect, test } from 'vitest';
import { billedPrice, billLines } from '../src/lib/bill-lines';
import { priceFromMenu } from '../src/lib/offline-prices';

const sum = (l: { price: number; quantity: number }[]) => l.reduce((n, i) => n + i.price * i.quantity, 0);

test('a dish billed at two prices stays two lines; same price joins', () => {
  const lines = billLines([{ name: 'Soft Drink', price: 20, quantity: 1 }, { name: 'Soft Drink', price: 30, quantity: 1 }, { name: 'soft drink', price: '20', quantity: 2 }]);
  expect(lines).toEqual([{ name: 'Soft Drink', price: 20, quantity: 3 }, { name: 'Soft Drink', price: 30, quantity: 1 }]);
  expect(sum(lines)).toBe(90);
});

test('the billed price: the only one, the one asked for, or none when unclear', () => {
  const two = billLines([{ name: 'A', price: 20, quantity: 1 }, { name: 'A', price: 30, quantity: 1 }, { name: 'B', price: 50, quantity: 1 }]);
  expect(billedPrice(two, 'a', 30)).toEqual({ onBill: true, price: 30 });
  expect(billedPrice(two, 'A')).toEqual({ onBill: true, price: null });
  expect(billedPrice(two, 'A', 1)).toEqual({ onBill: true, price: null });
  expect(billedPrice(two, 'B', 1)).toEqual({ onBill: true, price: 50 }); // a price from the screen is never trusted
  expect(billedPrice(two, 'C', 1)).toEqual({ onBill: false, price: null });
});

test('offline dishes take name and price from the menu', () => {
  const menu = [{ id: 'm1', name: 'Butter Chicken', price: 300 }, { id: 'm2', name: 'Water', price: '20' }];
  const i = (menu_item_id: string | null, name: string, price = 1) => ({ menu_item_id, name, price, quantity: 5, notes: '' });
  const r = priceFromMenu([i('m1', 'Water'), i(null, 'water '), i('gone', 'Pizza')], menu);
  expect(r.items.map(x => [x.menu_item_id, x.name, x.price, x.quantity])).toEqual([['m1', 'Butter Chicken', 300, 5], ['m2', 'Water', 20, 5]]);
  expect(r.missing).toEqual(['Pizza']);
});
