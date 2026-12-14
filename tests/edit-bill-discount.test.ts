import { beforeAll, expect, test } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createTestDb } from './db/pglite';
import { billDiscount, computeTotals } from '../src/lib/billing-math';

// Bill History → Edit & Print with a discount (supabase/migrations/…_edit_bill_discount.sql)
let db: PGlite; let R: string; let B: string;
const one = async (sql: string, params: unknown[] = []) => (await db.query<any>(sql, params)).rows[0];
const edit = (p: object) => db.query('select public.edit_bill2($1::jsonb)', [JSON.stringify({ bill_id: B, restaurant_id: R, ...p })]);
const bill = () => one('select bill_number, subtotal::float, discount_amount::float, discount_type, discount_value::float, discount_reason, gst_rate::float, gst_amount::float, total_amount::float, original_total::float, edit_count from public.bills where id = $1', [B]);

beforeAll(async () => {
  db = await createTestDb();
  R = (await one(`insert into public.restaurants (name, slug, email) values ('D', 'd', 'd@x.com') returning id`)).id;
  const o = (await one(`insert into public.orders (restaurant_id, order_number, status, total_amount) values ($1, 1001, 'completed', 1000) returning id`, [R])).id;
  B = (await one(`insert into public.bills (restaurant_id, bill_number, order_id, subtotal, gst_rate, gst_amount, total_amount, payment_mode)
    values ($1, 5001, $2, 1000, 5, 50, 1050, 'cash') returning id`, [R, o])).id;
  await db.query(`insert into public.bill_items (bill_id, position, name, quantity, price, total) values ($1, 0, 'Biryani', 4, 250, 1000)`, [B]);
});

test('10% off is saved with its reason; the same bill, same number', async () => {
  const t = computeTotals(1000, 5, billDiscount(1000, { type: 'percent', value: 10 }));
  expect(t).toMatchObject({ discountAmount: 100, gstAmount: 45, totalAmount: 945 });
  await edit({ items: [{ name: 'Biryani', quantity: 4, price: 250 }], subtotal: 1000, discount_amount: 100, gst_amount: 45, total_amount: 945,
    discount_type: 'percent', discount_value: 10, discount_reason: 'Friend', gst_rate: 5, edited_by_name: 'Manager' });
  expect(await bill()).toMatchObject({ bill_number: 5001, discount_type: 'percent', discount_value: 10, discount_reason: 'Friend', discount_amount: 100, total_amount: 945, original_total: 1050, edit_count: 1 });
  expect((await one('select count(*)::int n from public.bills')).n).toBe(1);
});

test('No GST and ₹ off; then the discount taken away again', async () => {
  await edit({ items: [{ name: 'Biryani', quantity: 4, price: 250 }], subtotal: 1000, discount_amount: 150, gst_amount: 0, total_amount: 850,
    discount_type: 'amount', discount_value: 150, discount_reason: '', gst_rate: 0 });
  expect(await bill()).toMatchObject({ discount_type: 'amount', discount_value: 150, gst_rate: 0, gst_amount: 0, total_amount: 850, original_total: 1050, edit_count: 2 });
  await edit({ items: [{ name: 'Biryani', quantity: 3, price: 250 }], subtotal: 750, discount_amount: 0, gst_amount: 38, total_amount: 788,
    discount_type: '', discount_value: 0, discount_reason: '', gst_rate: 5 });
  expect(await bill()).toMatchObject({ discount_type: '', discount_value: 0, discount_amount: 0, gst_rate: 5, total_amount: 788, edit_count: 3 });
  expect((await one('select quantity from public.bill_items where bill_id = $1', [B])).quantity).toBe(3);
});

test('a wrong discount type is refused and nothing changes', async () => {
  await expect(edit({ items: [{ name: 'Biryani', quantity: 1, price: 250 }], subtotal: 250, discount_amount: 0, gst_amount: 13, total_amount: 263, discount_type: 'free', gst_rate: 5 }))
    .rejects.toThrow('BAD_DISCOUNT');
  expect(await bill()).toMatchObject({ total_amount: 788, edit_count: 3 });
});

test('only the server may run it', async () => {
  const grants = await db.query<any>(`select grantee from information_schema.routine_privileges where routine_name = 'edit_bill2'`);
  expect(grants.rows.map(r => r.grantee)).not.toContain('anon');
});
