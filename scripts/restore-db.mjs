// Restore a backup (scripts/backup-db.mjs) into the NEW Supabase project.
//   node scripts/restore-db.mjs ../backups/pos-<date>
// Target: NEW_SUPABASE_URL + NEW_SUPABASE_SERVICE_ROLE_KEY from .env.local. The target must be
// freshly set up (supabase/mumbai-setup.sql) and EMPTY — the script refuses otherwise.
// Staff logins are recreated with the same email + role and a NEW temporary password (Supabase
// never exports passwords); the passwords are written to <backup>/NEW-STAFF-PASSWORDS.txt.
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
config({ path: '.env.local' });

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, '_summary.json'))) { console.error('Give the backup folder, e.g. ../backups/pos-2026-11-23-09-42-30'); process.exit(1); }
const db = createClient(process.env.NEW_SUPABASE_URL, process.env.NEW_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const load = (t) => (existsSync(join(dir, `${t}.json`)) ? JSON.parse(readFileSync(join(dir, `${t}.json`), 'utf8')) : []);
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const insert = async (t, rows) => {
  for (let i = 0; i < rows.length; i += 200) must(await db.from(t).insert(rows.slice(i, i + 200)), `insert ${t}`);
  console.log(`  ${t.padEnd(20)} ${rows.length}`);
};

// Refuse to run on a database that already has data
const existing = must(await db.from('restaurants').select('id').limit(1), 'check target');
if (existing.length) { console.error('Target already has a restaurant — not restoring over existing data.'); process.exit(1); }

const rest = load('restaurants');
const staff = load('staff');
const auth = load('auth_users');

// 1. Staff logins: same email and role, new temporary password, new user id
const idMap = new Map();
const passwords = [];
for (const s of staff) {
  const password = 'Pos-' + randomBytes(6).toString('base64url');
  const a = auth.find(u => u.id === s.id);
  const created = must(await db.auth.admin.createUser({
    email: s.email, password, email_confirm: true,
    app_metadata: { ...(a?.app_metadata || {}), role: s.role, restaurant_id: s.restaurant_id },
  }), `login ${s.email}`);
  idMap.set(s.id, created.user.id);
  passwords.push(`${s.role.padEnd(14)} ${s.email.padEnd(32)} ${password}`);
}
const mapId = (v) => (v && idMap.has(v) ? idMap.get(v) : v && staff.some(s => s.id === v) ? null : v);
const remapStaffCols = (rows, cols) => rows.map(r => { const o = { ...r }; cols.forEach(c => { if (c in o && o[c]) o[c] = idMap.get(o[c]) ?? null; }); return o; });

console.log('Restoring into', process.env.NEW_SUPABASE_URL);
await insert('restaurants', rest);
await insert('staff', staff.map(s => ({ ...s, id: idMap.get(s.id) })));
// tables first without their open order (orders don't exist yet), linked again after the orders
const tables = load('restaurant_tables');
await insert('restaurant_tables', tables.map(t => ({ ...t, current_order_id: null })));
await insert('categories', load('categories'));
await insert('menu_items', load('menu_items'));
await insert('orders', remapStaffCols(load('orders'), ['waiter_id']));
await insert('order_items', load('order_items'));
await insert('bills', remapStaffCols(load('bills'), ['billed_by']));
await insert('bill_items', load('bill_items'));
await insert('order_cancellations', remapStaffCols(load('order_cancellations'), ['cancelled_by']));
await insert('kot_jobs', load('kot_jobs'));
await insert('discount_days', remapStaffCols(load('discount_days'), ['created_by']));
await insert('counters', load('counters'));
await insert('loyalty_settings', load('loyalty_settings'));
await insert('loyalty_milestones', load('loyalty_milestones'));
for (const t of ['customers', 'customer_rewards', 'customer_orders']) if (load(t).length) await insert(t, load(t));
// re-link tables to their open orders (and merged tables) exactly as before
for (const t of tables.filter(x => x.current_order_id || x.merged_into || x.status !== 'available')) {
  must(await db.from('restaurant_tables').update({ current_order_id: t.current_order_id, status: t.status, merged_into: t.merged_into, customer_count: t.customer_count }).eq('id', t.id), `relink table ${t.table_number}`);
}
console.log(`  re-linked ${tables.filter(x => x.current_order_id).length} table(s) to open orders`);

const file = join(dir, 'NEW-STAFF-PASSWORDS.txt');
writeFileSync(file, `New temporary passwords for the Mumbai project (${new Date().toLocaleString('en-IN')}).\nChange them after the first login (Settings -> Change My Password).\n\n${passwords.join('\n')}\n`);
console.log(`Staff logins recreated: ${staff.length}. Temporary passwords saved to ${file}`);
void mapId;
