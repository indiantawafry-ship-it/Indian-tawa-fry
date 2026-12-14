import { expect, test } from 'vitest';
import { groupSpecials } from '../src/lib/specials';

test("Today's Special: Half and Full are one dish with two prices", () => {
  expect(groupSpecials([
    { name: 'chicken amrin(FULL)', price: 936, isVeg: false }, { name: 'Chicken amrin(HALF)', price: 468, isVeg: false },
    { name: 'Chicken kulchan', price: 936, isVeg: false },
  ])).toEqual([
    { name: 'Chicken Amrin', isVeg: false, description: '', prices: [{ size: 'Half', price: 468 }, { size: 'Full', price: 936 }] },
    { name: 'Chicken Kulchan', isVeg: false, description: '', prices: [{ size: '', price: 936 }] },
  ]);
});
