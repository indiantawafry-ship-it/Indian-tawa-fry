import { test as setup, expect, request } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { BASE, ROLES, authFile, credentials } from './qa';

// Signs in each QA account through the real login API and keeps its session cookies.
mkdirSync('e2e/.auth', { recursive: true });

for (const role of ROLES) {
  setup(`sign in as QA ${role}`, async () => {
    const ctx = await request.newContext({ baseURL: BASE });
    const res = await ctx.post('/api/auth/login', { data: credentials(role) });
    expect(res.status(), await res.text()).toBe(200);
    const me = await (await ctx.get('/api/auth/me')).json();
    expect(me.user?.role ?? me.role).toBe(role);
    await ctx.storageState({ path: authFile(role) });
    await ctx.dispose();
  });
}
