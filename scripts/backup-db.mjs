// Full data backup of the POS database (READ-ONLY): every table as JSON + the staff logins
// (emails / roles — Supabase never exposes passwords). Saved OUTSIDE the code folder:
//   ../backups/<date-time>/
//   node scripts/backup-db.mjs
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
config({ path: '.env.local' });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const TABLES = [
  'restaurants', 'staff', 'restaurant_tables', 'categories', 'menu_items', 'orders', 'order_items',
  'bills', 'bill_items', 'order_cancellations', 'kot_jobs', 'discount_days', 'counters',
  'order_request_keys', 'customers', 'customer_rewards', 'customer_orders', 'loyalty_settings', 'loyalty_milestones',
];
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const dir = resolve('..', 'backups', `pos-${stamp}`);
mkdirSync(dir, { recursive: true });

const summary = { project: url.replace(/^https:\/\//, '').split('.')[0], takenAt: new Date().toISOString(), tables: {} };
for (const t of TABLES) {
  let rows = [], from = 0, error = null;
  for (;;) {
    const r = await db.from(t).select('*').range(from, from + 999);
    if (r.error) { error = r.error.message; break; }
    rows = rows.concat(r.data);
    if (r.data.length < 1000) break;
    from += 1000;
  }
  if (error) { summary.tables[t] = `skipped (${error.slice(0, 60)})`; continue; }
  writeFileSync(join(dir, `${t}.json`), JSON.stringify(rows, null, 1));
  summary.tables[t] = rows.length;
}
// Staff logins (no passwords — those can never be exported)
const users = [];
for (let page = 1; ; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
  if (error) { summary.authUsers = `error ${error.message}`; break; }
  users.push(...data.users.map(u => ({ id: u.id, email: u.email, app_metadata: u.app_metadata, user_metadata: u.user_metadata, created_at: u.created_at, banned_until: u.banned_until })));
  if (data.users.length < 200) break;
}
writeFileSync(join(dir, 'auth_users.json'), JSON.stringify(users, null, 1));
summary.authUsers = users.length;
writeFileSync(join(dir, '_summary.json'), JSON.stringify(summary, null, 1));
console.log(`Backup saved to ${dir}`);
console.log(JSON.stringify(summary, null, 1));
