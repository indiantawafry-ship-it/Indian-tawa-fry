// Loads a menu file (categories + dishes) into the restaurant's menu.
// Safe to re-run: a category or dish that already exists (same name) is updated, not duplicated.
// Dishes that are not in the file are left alone, unless --replace is given: then dishes and
// categories that are not in the file are removed (past orders and bills keep their lines).
//
//   npm run import-menu                       (shows what would change)
//   npm run import-menu -- --apply            (writes it)
//   npm run import-menu -- --replace --apply  (the file becomes the whole menu)
//   npm run import-menu -- other-menu.json --apply
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.

import { config } from 'dotenv';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

config({ path: '.env.local' });
config();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first.');
  process.exit(1);
}

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const replace = args.includes('--replace');
const file = args.find(a => !a.startsWith('--')) || 'scripts/menu.json';
const menu = JSON.parse(readFileSync(file, 'utf8'));

const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const restaurant = must(await db.from('restaurants').select('id, name').eq('active', true).order('created_at').limit(1).single());
const existingCats = must(await db.from('categories').select('id, name').eq('restaurant_id', restaurant.id));
const existingItems = must(await db.from('menu_items').select('id, name, category, price, description, is_veg, available').eq('restaurant_id', restaurant.id));
const catByName = new Map(existingCats.map(c => [c.name.toLowerCase(), c]));
const itemByName = new Map(existingItems.map(i => [i.name.toLowerCase(), i]));

let newCats = 0, newItems = 0, changedItems = 0;
for (const [index, cat] of menu.categories.entries()) {
  const row = { restaurant_id: restaurant.id, name: cat.name, icon: cat.icon || '🍽️', is_active: true, sort_order: index + 1 };
  const found = catByName.get(cat.name.toLowerCase());
  if (!found) newCats++;
  if (apply) {
    if (found) must(await db.from('categories').update({ icon: row.icon, is_active: true, sort_order: row.sort_order }).eq('id', found.id));
    else must(await db.from('categories').insert(row));
  }

  // A dish is [name, price, description?, { veg?, available? }?]. The category's "veg"
  // (default true) gives the veg / non-veg mark; "available": false loads a dish switched off.
  for (const [name, price, description = '', opts = {}] of cat.items) {
    const isVeg = opts.veg ?? cat.veg ?? true;
    const available = opts.available ?? true;
    const item = { restaurant_id: restaurant.id, name, category: cat.name, price, description, available, is_veg: isVeg };
    const current = itemByName.get(name.toLowerCase());
    if (!current) {
      newItems++;
      if (apply) must(await db.from('menu_items').insert(item));
    } else if (current.category !== cat.name || Number(current.price) !== price || current.description !== description
      || current.is_veg !== isVeg || current.available !== available) {
      changedItems++;
      console.log(`  update ${name}: ${current.category} ₹${current.price} -> ${cat.name} ₹${price}`);
      if (apply) must(await db.from('menu_items').update({ category: cat.name, price, description, available, is_veg: isVeg }).eq('id', current.id));
    }
  }
}

// --replace: everything not in the file goes
let removedItems = 0, removedCats = 0;
if (replace) {
  const keepItems = new Set(menu.categories.flatMap(c => c.items.map(([name]) => name.toLowerCase())));
  const keepCats = new Set(menu.categories.map(c => c.name.toLowerCase()));
  const oldItems = existingItems.filter(i => !keepItems.has(i.name.toLowerCase()));
  const oldCats = existingCats.filter(c => !keepCats.has(c.name.toLowerCase()));
  removedItems = oldItems.length;
  removedCats = oldCats.length;
  if (oldItems.length) console.log('  remove dishes: ' + oldItems.map(i => i.name).join(', '));
  if (oldCats.length) console.log('  remove categories: ' + oldCats.map(c => c.name).join(', '));
  if (apply && oldItems.length) must(await db.from('menu_items').delete().in('id', oldItems.map(i => i.id)));
  if (apply && oldCats.length) must(await db.from('categories').delete().in('id', oldCats.map(c => c.id)));
}

const total = menu.categories.reduce((n, c) => n + c.items.length, 0);
console.log(`${restaurant.name}: ${menu.categories.length} categories (${newCats} new), ${total} dishes (${newItems} new, ${changedItems} updated)`
  + (replace ? `; removed ${removedItems} dishes and ${removedCats} categories not in the file` : ''));
console.log(apply ? 'Done.' : 'Nothing written yet. Run again with --apply to save it.');
