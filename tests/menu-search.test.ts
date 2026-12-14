import { expect, test } from 'vitest';
import { isExactCode, searchDishes } from '../src/lib/menu-search';

const menu = [
  ...Array.from({ length: 20 }, (_, k) => ({ name: `Dish ${260 + k}`, code: String(260 + k) })),
  { name: 'Butter Chapati', code: '266' }, // two dishes share a printed code
  { name: 'Plain Naan', code: '' }, { name: 'Lassi', code: '.01' }, { name: 'Soup', code: '1' }, { name: 'Tea', code: '2' },
].map(d => (d.name === 'Dish 266' ? { ...d, name: 'Butter Chapati (old)' } : d));
const names = (list: { code: string }[]) => list.map(d => d.code);

test('"266" gives 5 dishes before, the dish, 5 after, in code order', () => {
  expect(names(searchDishes(menu, '266'))).toEqual(['261', '262', '263', '264', '265', '266', '266', '267', '268', '269', '270', '271']);
  expect(isExactCode({ code: '266' }, ' #266 ')).toBe(true);
});

test('missing numbers are skipped: still 5 dishes each side', () => {
  const gaps = menu.filter(d => !['263', '269'].includes(d.code));
  expect(names(searchDishes(gaps, '266'))).toEqual(['260', '261', '262', '264', '265', '266', '266', '267', '268', '270', '271', '272']);
});

test('at the start of the menu it shows what there is', () => {
  expect(names(searchDishes(menu, '1'))).toEqual(['1', '2', '260', '261', '262', '263']);
});

test('no exact code: works as before (code start or name)', () => {
  expect(names(searchDishes(menu, '27'))).toEqual(['270', '271', '272', '273', '274', '275', '276', '277', '278', '279']);
  expect(searchDishes(menu, 'chapati').map((d: { name: string }) => d.name)).toEqual(['Butter Chapati (old)', 'Butter Chapati']);
  expect(names(searchDishes(menu, '.01'))).toEqual(['.01']);
  expect(searchDishes(menu, '').length).toBe(menu.length);
});
