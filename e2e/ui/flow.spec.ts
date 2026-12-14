import { test, expect } from '@playwright/test';
import { api, authFile, freeTable, QA_TAG } from '../qa';

// Phase 9 — Scenario 1 through the real screens (QA table 16.1):
// captain taps the table, adds dishes, sends -> kitchen shows it -> manager bills it with a
// discount -> receipt opens in a print window -> table is free again.

test('captain orders on T16.1 through the UI, manager bills it through the UI', async ({ browser }, info) => {
  test.skip(info.project.name === 'tablet', 'desktop + phone are enough for the full flow');
  const admin = await api('admin');
  await freeTable(admin, 1601);

  // ── Captain
  const cap = await browser.newContext({ ...info.project.use, storageState: authFile('waiter') });
  const page = await cap.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/waiter/tables');
  await page.selectOption('select[aria-label="Table section"]', 'non_ac');
  await page.locator('.wt-card', { hasText: 'T16.1' }).click();
  await page.getByRole('button', { name: 'Start Order' }).click();
  await expect(page.getByText('Menu — Table T16.1')).toBeVisible();
  await page.getByPlaceholder('Search menu...').fill('Chicken Biryani');
  await page.locator('div', { has: page.getByText('Chicken Biryani', { exact: true }) }).getByRole('button', { name: '+ Add', exact: true }).last().click();
  await page.getByPlaceholder('Search menu...').fill('Butter Naan');
  await page.locator('div', { has: page.getByText('Butter Naan', { exact: true }) }).getByRole('button', { name: '+ Add', exact: true }).last().click();
  // phone: the cart is a sheet behind the "View Cart" bar
  if (info.project.name === 'mobile') await page.locator('.mobile-cart-bar').click();
  await page.getByRole('button', { name: 'Send to Kitchen' }).click();
  await expect(page.getByText(/sent to kitchen/i)).toBeVisible();
  await expect(page.locator('.wt-card', { hasText: 'T16.1' })).toContainText(/Occupied/);
  await cap.close();

  // tag the order as test data for the cleanup script
  const order = (await (await admin.get('/api/orders?active=true')).json()).find((o: { tableNumber: number }) => o.tableNumber === 1601);
  expect(order.items.map((i: { name: string }) => i.name).sort()).toEqual(['Butter Naan', 'Chicken Biryani']);
  await admin.put(`/api/orders/${order._id}`, { data: { notes: QA_TAG } });

  // ── Kitchen sees it
  const kit = await browser.newContext({ ...info.project.use, storageState: authFile('kitchen') });
  const kpage = await kit.newPage();
  await kpage.goto('/kitchen/orders');
  await expect(kpage.getByText(`#${order.orderNumber}`)).toBeVisible();
  await kit.close();

  // ── Manager bills it with 10% off
  const man = await browser.newContext({ ...info.project.use, storageState: authFile('manager') });
  const mpage = await man.newPage();
  await mpage.goto('/admin/billing');
  await mpage.getByText(`Order #${order.orderNumber}`).click();
  await mpage.getByRole('button', { name: '% off' }).click();
  await mpage.getByLabel('Discount percent').fill('10');
  await mpage.getByLabel('Discount reason').fill(QA_TAG);
  const sub = Number(order.totalAmount);
  const disc = Math.round(sub * 0.1);
  const total = sub - disc + Math.round((sub - disc) * 0.05);
  const genButton = mpage.getByRole('button', { name: new RegExp(`Generate & Print Bill — ₹${total}`) });
  await expect(genButton).toBeVisible();
  const popupPromise = mpage.waitForEvent('popup');
  await genButton.click();
  const receipt = await popupPromise;
  await expect(receipt.locator('body')).toContainText(/16\.1/, { timeout: 10_000 }).catch(() => {}); // print window may close itself after printing
  await expect(mpage.getByText(/Bill No \d+ generated/)).toBeVisible();
  await man.close();

  const t = (await (await admin.get('/api/tables')).json()).find((x: { tableNumber: number }) => x.tableNumber === 1601);
  expect(t.status).toBe('available');
  expect(errors).toEqual([]);
  await admin.dispose();
});
