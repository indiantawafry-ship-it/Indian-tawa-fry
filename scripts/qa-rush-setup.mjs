// QA rush test helper: adds (or removes with --remove) the TEMPORARY test tables and test drinks.
//   node scripts/qa-rush-setup.mjs            add 50 test tables 91.1–91.50 + 5 test drinks
//   node scripts/qa-rush-setup.mjs --remove   remove them again (run qa-cleanup.mjs --apply first)
// Everything it adds is recognisable: table numbers 9101–9150, drinks named "… (QA-TEST)"
// in the category "QA-TEST Beverages". Real tables and real menu items are never touched.
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
config({ path: '.env.local' });
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const TABLES = Array.from({ length: 50 }, (_, i) => 9101 + i);
const CATEGORY = 'QA-TEST Beverages';
const DRINKS = [
  { name: 'Mineral Water 1L (QA-TEST)', price: 20 },
  { name: 'Coke 300ml (QA-TEST)', price: 40 },
  { name: 'Sprite 300ml (QA-TEST)', price: 40 },
  { name: 'Thums Up 300ml (QA-TEST)', price: 40 },
  { name: 'Fresh Lime Soda (QA-TEST)', price: 60 },
];

const rest = must(await db.from('restaurants').select('id').eq('active', true).single());

if (process.argv.includes('--remove')) {
  const open = must(await db.from('restaurant_tables').select('table_number, current_order_id').in('table_number', TABLES).not('current_order_id', 'is', null));
  if (open.length) { console.error(`Test tables still have orders (${open.map(t => t.table_number).join(', ')}). Run qa-cleanup.mjs --apply first.`); process.exit(1); }
  // tables merged into a test table first, then the test tables
  must(await db.from('restaurant_tables').update({ merged_into: null }).in('merged_into', TABLES));
  must(await db.from('restaurant_tables').delete().eq('restaurant_id', rest.id).in('table_number', TABLES));
  must(await db.from('menu_items').delete().eq('restaurant_id', rest.id).eq('category', CATEGORY).like('name', '%(QA-TEST)'));
  must(await db.from('categories').delete().eq('restaurant_id', rest.id).eq('name', CATEGORY));
  const left = must(await db.from('restaurant_tables').select('id').in('table_number', TABLES)).length
    + must(await db.from('menu_items').select('id').like('name', '%(QA-TEST)')).length;
  console.log(left ? `Still left: ${left}` : 'Removed the 50 test tables and the test drinks.');
  process.exit(0);
}

const clash = must(await db.from('restaurant_tables').select('table_number').eq('restaurant_id', rest.id).in('table_number', TABLES));
if (clash.length) { console.error(`Tables ${clash.map(t => t.table_number).join(', ')} already exist — not adding.`); process.exit(1); }
must(await db.from('restaurant_tables').insert(TABLES.map(n => ({ restaurant_id: rest.id, table_number: n, capacity: 6, status: 'available', section: 'non_ac' }))));
const cat = must(await db.from('categories').select('id').eq('restaurant_id', rest.id).eq('name', CATEGORY));
if (!cat.length) {
  const { error } = await db.from('categories').insert({ restaurant_id: rest.id, name: CATEGORY });
  if (error) console.log('(category list entry skipped:', error.message, ')');
}
must(await db.from('menu_items').insert(DRINKS.map(d => ({ restaurant_id: rest.id, name: d.name, category: CATEGORY, price: d.price, description: '', available: true, is_veg: true, image: '' }))));
console.log(`Added test tables 91.1–91.50 and ${DRINKS.length} test drinks: ${DRINKS.map(d => d.name).join(', ')}`);
