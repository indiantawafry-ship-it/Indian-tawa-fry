import { test, expect, type Page } from '@playwright/test';
import { authFile, type Role } from '../qa';

// Phase 2 — every page, for the role that uses it, at desktop / tablet / mobile (projects).
// Fails on: console errors, failed requests (4xx/5xx), broken images, horizontal scrolling,
// or a page that never finishes loading. A screenshot of every page is saved.

const PAGES: { role: Role | null; path: string; expect: RegExp }[] = [
  { role: null, path: '/login', expect: /Login/i },
  { role: null, path: '/welcome', expect: /Welcome/ },
  { role: null, path: '/menu', expect: /Our Menu/ },
  { role: null, path: '/privacy', expect: /Privacy Policy/ },
  { role: 'admin', path: '/admin/dashboard', expect: /Dashboard/ },
  { role: 'admin', path: '/admin/tables', expect: /Table Management/ },
  { role: 'admin', path: '/admin/takeaway', expect: /Takeaway/i },
  { role: 'admin', path: '/admin/menu', expect: /Menu Management/ },
  { role: 'admin', path: '/admin/orders', expect: /Orders/ },
  { role: 'admin', path: '/admin/billing', expect: /Billing/ },
  { role: 'admin', path: '/admin/reports', expect: /Reports/ },
  { role: 'manager', path: '/admin/reports', expect: /Reports/ },
  { role: 'admin', path: '/admin/staff', expect: /Staff/ },
  { role: 'admin', path: '/admin/settings', expect: /Settings/ },
  { role: 'manager', path: '/admin/dashboard', expect: /Dashboard/ },
  { role: 'waiter', path: '/waiter/tables', expect: /Tables/ },
  { role: 'waiter', path: '/waiter/orders', expect: /Orders/ },
  { role: 'kitchen', path: '/kitchen/orders', expect: /Order|Kitchen/ },
  { role: 'kitchen', path: '/kitchen/completed', expect: /Completed/ },
];

async function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Realtime channel|WebSocket/i.test(m.text())) problems.push(`console: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', e => problems.push(`page error: ${e.message.slice(0, 160)}`));
  page.on('response', r => {
    const u = r.url();
    if (r.status() >= 400 && !/favicon|_next\/webpack-hmr|realtime/i.test(u)) problems.push(`HTTP ${r.status()} ${r.request().method()} ${u.replace(/^https?:\/\/[^/]+/, '')}`);
  });
  return problems;
}

for (const p of PAGES) {
  test(`${p.role ?? 'guest'} ${p.path}`, async ({ browser }, info) => {
    const ctx = await browser.newContext({ ...info.project.use, ...(p.role ? { storageState: authFile(p.role) } : {}) });
    const page = await ctx.newPage();
    const problems = await watch(page);
    const t0 = Date.now();
    await page.goto(p.path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(p.expect, { timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    // still loading after 15 s = a stuck loader
    await expect(page.locator('.app-loader, .loading-center .spinner, .skeleton-card')).toHaveCount(0, { timeout: 15_000 });
    const loadMs = Date.now() - t0;

    const layout = await page.evaluate(() => {
      const doc = document.documentElement;
      const overflowX = doc.scrollWidth - window.innerWidth;
      const broken = [...document.images].filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src'));
      // elements sticking out of the screen on the right (ignoring scrollable rows / tables)
      const wide = [...document.querySelectorAll('body *')].filter(el => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= window.innerWidth + 2) return false;
        let a = el.parentElement;
        while (a) { const s = getComputedStyle(a); if (/(auto|scroll|hidden)/.test(s.overflowX)) return false; a = a.parentElement; }
        return true;
      }).slice(0, 3).map(el => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
      return { overflowX, broken, wide };
    });
    await page.screenshot({ path: `e2e/results/screens/${info.project.name}${p.path.replace(/\//g, '_')}${p.role ? '_' + p.role : ''}.png`, fullPage: false });
    await ctx.close();

    test.info().annotations.push({ type: 'load-ms', description: String(loadMs) });
    expect(layout.broken, 'broken images').toEqual([]);
    expect(layout.overflowX, `page scrolls sideways by ${layout.overflowX}px (${layout.wide.join(', ')})`).toBeLessThanOrEqual(1);
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

// Wrong-role direct URL access is sent away (not shown)
for (const [role, path] of [['waiter', '/admin/settings'], ['kitchen', '/admin/billing'], ['kitchen', '/waiter/tables'], ['manager', '/admin/staff'], [null, '/admin/dashboard'], [null, '/kitchen/orders']] as [Role | null, string][]) {
  test(`${role ?? 'guest'} cannot open ${path}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'once is enough');
    const ctx = await browser.newContext(role ? { storageState: authFile(role) } : {});
    const page = await ctx.newPage();
    await page.goto(path);
    await page.waitForTimeout(2500);
    expect(new URL(page.url()).pathname).not.toBe(path);
    await ctx.close();
  });
}
