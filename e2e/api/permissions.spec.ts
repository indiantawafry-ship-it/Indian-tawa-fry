import { test, expect, type APIRequestContext } from '@playwright/test';
import { api, ROLES, type Role } from '../qa';

// Phase 6 — every protected endpoint, as every role and signed out.
// Requests are harmless: a made-up id or an empty form, so an ALLOWED role gets 200/400/404
// (nothing changes) and a DENIED role must get 401/403.

const FAKE = '00000000-0000-4000-8000-000000000000';
const STAFF: Role[] = [...ROLES];
const NOT_KITCHEN: Role[] = ['admin', 'manager', 'waiter'];
const MANAGER: Role[] = ['admin', 'manager'];
const ADMIN: Role[] = ['admin'];
const ORDERING: Role[] = ['admin', 'manager', 'waiter'];

type Probe = { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; allowed: Role[]; body?: unknown };
const probes: Probe[] = [
  { method: 'GET', path: '/api/auth/me', allowed: STAFF },
  { method: 'PUT', path: '/api/auth/password', allowed: STAFF, body: {} },
  { method: 'GET', path: '/api/bills', allowed: MANAGER },
  { method: 'POST', path: '/api/bills', allowed: MANAGER, body: {} },
  { method: 'GET', path: `/api/bills/${FAKE}`, allowed: MANAGER },
  { method: 'POST', path: '/api/categories', allowed: MANAGER, body: {} },
  { method: 'PUT', path: `/api/categories/${FAKE}`, allowed: MANAGER, body: {} },
  { method: 'DELETE', path: `/api/categories/${FAKE}`, allowed: MANAGER },
  { method: 'GET', path: '/api/discount-days', allowed: MANAGER },
  { method: 'POST', path: '/api/discount-days', allowed: ADMIN, body: {} },
  { method: 'DELETE', path: `/api/discount-days/${FAKE}`, allowed: ADMIN },
  { method: 'GET', path: '/api/kitchen-printer', allowed: MANAGER },
  { method: 'PUT', path: '/api/kitchen-printer', allowed: ADMIN, body: {} },
  { method: 'POST', path: '/api/menu', allowed: MANAGER, body: {} },
  { method: 'PUT', path: `/api/menu/${FAKE}`, allowed: MANAGER, body: {} },
  { method: 'DELETE', path: `/api/menu/${FAKE}`, allowed: MANAGER },
  { method: 'GET', path: '/api/orders', allowed: STAFF },
  { method: 'POST', path: '/api/orders', allowed: ORDERING, body: {} },
  { method: 'GET', path: `/api/orders/${FAKE}`, allowed: STAFF },
  { method: 'PUT', path: `/api/orders/${FAKE}`, allowed: NOT_KITCHEN, body: {} },
  { method: 'PUT', path: `/api/orders/${FAKE}/status`, allowed: ['admin', 'manager', 'waiter', 'kitchen'], body: {} },
  // BUG-001: cancelling through the status endpoint is refused for everyone (cancel flow only)
  { method: 'PUT', path: `/api/orders/${FAKE}/status`, allowed: [], body: { status: 'cancelled' } },
  { method: 'POST', path: `/api/orders/${FAKE}/cancel`, allowed: MANAGER, body: {} },
  { method: 'GET', path: `/api/orders/${FAKE}/cancel`, allowed: NOT_KITCHEN },
  { method: 'GET', path: `/api/orders/${FAKE}/kot`, allowed: NOT_KITCHEN },
  { method: 'POST', path: `/api/orders/${FAKE}/kot`, allowed: MANAGER },
  { method: 'PUT', path: `/api/orders/${FAKE}/payment`, allowed: MANAGER, body: {} },
  { method: 'GET', path: '/api/reports/daily', allowed: ADMIN },
  { method: 'GET', path: '/api/reports/monthly', allowed: ADMIN },
  { method: 'GET', path: '/api/reports/daywise', allowed: ADMIN },
  { method: 'GET', path: '/api/reports/dashboard', allowed: STAFF },
  { method: 'GET', path: '/api/restaurant', allowed: STAFF },
  { method: 'PUT', path: '/api/restaurant', allowed: ADMIN, body: {} },
  { method: 'GET', path: '/api/tables', allowed: STAFF },
  { method: 'POST', path: '/api/tables', allowed: MANAGER, body: {} },
  { method: 'PUT', path: `/api/tables/${FAKE}`, allowed: NOT_KITCHEN, body: {} },
  { method: 'DELETE', path: `/api/tables/${FAKE}`, allowed: MANAGER },
  { method: 'POST', path: '/api/tables/merge', allowed: NOT_KITCHEN, body: {} },
  { method: 'GET', path: '/api/users', allowed: ADMIN },
  { method: 'POST', path: '/api/users', allowed: ADMIN, body: {} },
  { method: 'PUT', path: `/api/users/${FAKE}`, allowed: ADMIN, body: {} },
  { method: 'DELETE', path: `/api/users/${FAKE}`, allowed: ADMIN },
  // Rotating the print key would break the real printer setup: only DENIED roles are probed
  { method: 'POST', path: '/api/kitchen-printer/key', allowed: [] },
  { method: 'POST', path: '/api/kitchen-printer/test', allowed: ADMIN },
];

const call = (ctx: APIRequestContext, p: Probe) =>
  ctx.fetch(p.path, { method: p.method, ...(p.body !== undefined ? { data: p.body } : {}) });

for (const who of [null, ...ROLES] as (Role | null)[]) {
  test(`permissions as ${who ?? 'signed-out visitor'}`, async () => {
    const ctx = await api(who);
    const wrong: string[] = [];
    for (const p of probes) {
      if (p.path === '/api/kitchen-printer/key' && who === 'admin') continue;
      const res = await call(ctx, p);
      const allowed = who !== null && p.allowed.includes(who);
      const s = res.status();
      if (allowed && (s === 401 || s === 403 || s >= 500)) wrong.push(`${p.method} ${p.path} -> ${s} (should be allowed)`);
      if (!allowed && !(s === 401 || s === 403)) wrong.push(`${p.method} ${p.path} -> ${s} (should be denied)`);
    }
    await ctx.dispose();
    expect(wrong, wrong.join('\n')).toEqual([]);
  });
}

test('print program endpoints need the print key, not a staff login', async () => {
  for (const who of [null, 'admin'] as (Role | null)[]) {
    const ctx = await api(who);
    expect((await ctx.get('/api/print-agent/jobs')).status()).toBe(401);
    expect((await ctx.get('/api/print-agent/jobs', { headers: { Authorization: 'Bearer dkp_not-a-real-key-123456' } })).status()).toBe(401);
    expect((await ctx.post(`/api/print-agent/jobs/${FAKE}`, { data: { result: 'printed' } })).status()).toBe(401);
    await ctx.dispose();
  }
});

test('public endpoints work signed out and leak nothing private', async () => {
  const ctx = await api(null);
  const pub = await (await ctx.get('/api/restaurant/public')).json();
  expect(Object.keys(pub).sort()).toEqual(['gstRate', 'googleReviewUrl', 'instagramUrl', 'name', 'whatsappNumber', 'wifiName', 'wifiPassword'].sort());
  const menu = await (await ctx.get('/api/menu')).json();
  expect(menu.length).toBeGreaterThan(100);
  expect(menu.every((m: { available: boolean }) => m.available !== false)).toBe(true); // switched-off dishes hidden from guests
  const topics = await (await ctx.get('/api/realtime/topics')).json();
  expect(topics.topics.every((t: string) => t.startsWith('public-'))).toBe(true);    // no staff channel for guests
  await ctx.dispose();
});

test('login: wrong password and unknown email are refused with the same message', async () => {
  const ctx = await api(null);
  const a = await ctx.post('/api/auth/login', { data: { email: 'qa.waiter@pos-qa.test', password: 'wrong-password-1' } });
  const b = await ctx.post('/api/auth/login', { data: { email: 'nobody@pos-qa.test', password: 'wrong-password-1' } });
  expect(a.status()).toBe(400);
  expect(b.status()).toBe(400);
  expect((await a.json()).message).toBe((await b.json()).message);
  expect((await ctx.post('/api/auth/login', { data: {} })).status()).toBe(400);
  await ctx.dispose();
});

test('logout ends the session', async () => {
  const { credentials } = await import('../qa');
  const ctx = await api(null);
  expect((await ctx.post('/api/auth/login', { data: credentials('kitchen') })).status()).toBe(200);
  expect((await ctx.get('/api/auth/me')).status()).toBe(200);
  await ctx.post('/api/auth/logout');
  expect((await ctx.get('/api/auth/me')).status()).toBe(401);
  await ctx.dispose();
});
