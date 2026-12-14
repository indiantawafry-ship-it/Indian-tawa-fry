// QA audit helper: create (or delete with --delete) one QA test account per role.
// Passwords are written to .env.qa.local (git-ignored) and never printed.
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto'; import { writeFileSync, existsSync, readFileSync } from 'node:fs';
config({ path: '.env.local' });
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
// Base QA roles + extra staff for the peak-hour test (role = name without the number)
const ROLES = ['admin', 'manager', 'waiter', 'kitchen', 'manager2', 'waiter2', 'waiter3', 'waiter4', 'waiter5', 'waiter6'];
const roleOf = r => r.replace(/\d+$/, '');
const email = r => `qa.${r.replace('_', '')}@pos-qa.test`;
const { data: rest } = await db.from('restaurants').select('id').eq('active', true).single();
if (process.argv.includes('--delete')) {
  for (const r of ROLES) {
    const { data: s } = await db.from('staff').select('id').eq('email', email(r)).maybeSingle();
    if (s) { const { error } = await db.auth.admin.deleteUser(s.id); console.log('deleted', email(r), error?.message || ''); }
  }
  process.exit(0);
}
const lines = existsSync('.env.qa.local') ? readFileSync('.env.qa.local', 'utf8').split('\n').filter(Boolean) : [];
for (const r of ROLES) {
  const { data: s } = await db.from('staff').select('id').eq('email', email(r)).maybeSingle();
  if (s) { console.log('exists', email(r)); continue; }
  const password = 'Qa!' + randomBytes(12).toString('base64url');
  const { data: c, error } = await db.auth.admin.createUser({ email: email(r), password, email_confirm: true, app_metadata: { role: roleOf(r), restaurant_id: rest.id } });
  if (error) { console.log('FAILED', email(r), error.message); continue; }
  const ins = await db.from('staff').insert({ id: c.user.id, restaurant_id: rest.id, name: `QA ${r.replace('_', ' ')}`, email: email(r), role: roleOf(r) });
  if (ins.error) { await db.auth.admin.deleteUser(c.user.id); console.log('FAILED', r, ins.error.message); continue; }
  const key = `QA_${r.toUpperCase()}`;
  lines.push(`${key}_EMAIL=${email(r)}`, `${key}_PASSWORD=${password}`);
  console.log('created', email(r));
}
writeFileSync('.env.qa.local', lines.join('\n') + '\n');
