// Indian Tawa Fry table layout + each captain's default section. Safe to re-run.
//   Lower      1.1 – 1.7   (Captain 3)
//   Upper      2.1 – 2.8   (Captain 2)
//   Dastarkhan 3.1 – 3.7   (Captain 1)
// Replaces all tables, but refuses while any table has a running order.
// Past orders and bills keep their table numbers.
//
//   node scripts/setup-tables.mjs
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.

import { config } from 'dotenv';
import { createClient } from '@supabase/supabase-js';

config({ path: '.env.local' });

const LAYOUT = [
  { section: 'lower', block: 1, count: 7 },
  { section: 'upper', block: 2, count: 8 },
  { section: 'dastarkhan', block: 3, count: 7 },
];
const CAPTAIN_DEFAULTS = {
  'captain1@gmail.com': 'dastarkhan',
  'captain2@gmail.com': 'upper',
  'captain3@gmail.com': 'lower',
};
const SEATS = 4;

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

try {
  const restaurant = must(await db.from('restaurants').select('id').eq('active', true).order('created_at').limit(1).single());
  const current = must(await db.from('restaurant_tables').select('table_number, status, current_order_id, merged_into').eq('restaurant_id', restaurant.id));
  const busy = current.filter(t => t.status === 'occupied' || t.current_order_id || t.merged_into);
  if (busy.length) throw new Error(`Tables in use (${busy.map(t => t.table_number).join(', ')}). Bill or free them first.`);

  must(await db.from('restaurant_tables').delete().eq('restaurant_id', restaurant.id));
  const rows = LAYOUT.flatMap(({ section, block, count }) =>
    Array.from({ length: count }, (_, i) => ({ restaurant_id: restaurant.id, table_number: block * 100 + i + 1, capacity: SEATS, section })));
  must(await db.from('restaurant_tables').insert(rows));
  for (const l of LAYOUT) console.log(`${l.section.padEnd(10)} ${l.block}.1 – ${l.block}.${l.count}  (${l.count} tables)`);

  for (const [email, section] of Object.entries(CAPTAIN_DEFAULTS)) {
    const updated = must(await db.from('staff').update({ default_section: section }).eq('email', email).select('email'));
    console.log(updated.length ? `${email} -> ${section}` : `${email} not found (skipped)`);
  }
  console.log(`Done: ${rows.length} tables.`);
} catch (err) {
  console.error('Failed:', err.message);
  process.exit(1);
}
