import { beforeAll, describe, expect, test } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createTestDb } from './db/pglite';

// Shift Table: the same order moves to a free table (supabase/migrations/…_shift_table.sql)
let db: PGlite; let R: string;
const one = async (sql: string, params: unknown[] = []) => (await db.query<any>(sql, params)).rows[0];
const table = (n: number) => one('select * from public.restaurant_tables where restaurant_id = $1 and table_number = $2', [R, n]);
const order = (n: number) => one(`select * from public.orders where restaurant_id = $1 and table_number = $2 and status not in ('completed','cancelled')`, [R, n]);
const label = (n: number) => `Table ${Math.floor(n / 100)}.${n % 100} Guest`;
const place = async (n: number, name = label(n)) => db.query('select public.place_order($1::jsonb)', [JSON.stringify({
  restaurant_id: R, table_id: (await table(n)).id, table_number: n, customer_count: 4, customer_name: name, waiter_name: 'taki', notes: 'no onion',
  items: [{ name: 'Naan', price: 78, quantity: 2 }, { name: 'Dal', price: 239, quantity: 1 }],
})]);
const shift = (from: number, to: number) => db.query('select public.shift_table($1::jsonb)', [JSON.stringify({ restaurant_id: R, from, to, old_name: label(from), new_name: label(to) })]);

beforeAll(async () => {
  db = await createTestDb();
  R = (await one(`insert into public.restaurants (name, slug, email) values ('D', 'd', 'd@x.com') returning id`)).id;
  for (const n of [101, 102, 201, 202, 301, 302]) await db.query('insert into public.restaurant_tables (restaurant_id, table_number) values ($1, $2)', [R, n]);
});

describe('shift table', () => {
  test('the same order moves with its dishes, ticks, notes and guests; nothing new is made', async () => {
    await place(102);
    const before = await order(102);
    await db.query(`update public.order_items set ready = true, ready_at = now() where order_id = $1 and name = 'Naan'`, [before.id]);
    await db.query(`update public.restaurant_tables set bill_requested = true where table_number = 102`);
    const items = async () => (await db.query<any>('select id, name, quantity, price, ready, served, batch_number from public.order_items where order_id = $1 order by position', [before.id])).rows;
    const itemsBefore = await items();

    await shift(102, 201);

    const after = await order(201);
    expect(after).toMatchObject({ id: before.id, order_number: before.order_number, total_amount: before.total_amount, status: before.status, notes: 'no onion', customer_name: 'Table 2.1 Guest', shifted_from: [102] });
    expect(await items()).toEqual(itemsBefore);
    expect(await table(102)).toMatchObject({ status: 'available', current_order_id: null, customer_count: 0, bill_requested: false });
    expect(await table(201)).toMatchObject({ status: 'occupied', current_order_id: before.id, customer_count: 4, bill_requested: true });
    expect((await one('select count(*)::int n from public.orders')).n).toBe(1);
    expect((await one('select count(*)::int n from public.kot_jobs')).n).toBe(0);
  });

  test('the next guests get their own order on the old table; new dishes follow the moved order', async () => {
    const moved = await order(201);
    await place(102);
    expect((await order(102)).id).not.toBe(moved.id);
    await place(201);
    expect(await order(201)).toMatchObject({ id: moved.id, batch_count: 2 });
  });

  test('refused: taken table, same table, no order, unknown table; nothing moves', async () => {
    await expect(shift(201, 102)).rejects.toThrow('TABLE_NOT_FREE');
    await expect(shift(201, 201)).rejects.toThrow('SAME_TABLE');
    await expect(shift(301, 302)).rejects.toThrow('NO_ORDER');
    await expect(shift(201, 999)).rejects.toThrow('TABLE_NOT_FOUND');
    expect((await table(201)).status).toBe('occupied');
  });

  test('merged tables are refused, both as the old and as the new table', async () => {
    await db.query('select public.merge_tables($1::jsonb)', [JSON.stringify({ restaurant_id: R, main_table: 102, tables: [202] })]);
    await expect(shift(102, 301)).rejects.toThrow('TABLE_MERGED');
    await expect(shift(201, 202)).rejects.toThrow('TABLE_NOT_FREE');
  });

  test('a typed guest name stays; moving back removes that table from the "was" list', async () => {
    await place(301, 'Rahul');
    await shift(301, 302);
    expect(await order(302)).toMatchObject({ customer_name: 'Rahul', shifted_from: [301] });
    await shift(302, 301);
    expect((await order(301)).shifted_from).toEqual([302]);
  });

  test('the bill frees the NEW table', async () => {
    const o = await order(201);
    await db.query('select public.bill_order($1::jsonb)', [JSON.stringify({ order_id: o.id, restaurant_id: R, expected_version: o.version, payment_mode: 'cash', subtotal: o.total_amount, discount_amount: 0, gst_rate: 5, gst_amount: 0, total_amount: o.total_amount })]);
    expect((await one('select table_number from public.bills where order_id = $1', [o.id])).table_number).toBe(201);
    expect(await table(201)).toMatchObject({ status: 'available', current_order_id: null });
  });
});
