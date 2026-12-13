import { test, expect } from '@playwright/test';
import { sql, local } from '../lib/db.js';
import { hashPassword } from '../lib/password.js';

// Combo packages end to end: an owner adds one on Settings, books it with a second court-only hour and a 10% discount
// that comes off the court hour only, and the bill's Record Payment shows that discount. Touches only its own rows (owner `e2e-owner`, package and bookings named "E2E …").
const USER = 'e2e-owner', NAME = 'E2E Owner', PASS = `e2e-${Math.random().toString(36).slice(2)}-pass`;
const DAY = '2030-02-04', PKG = 'E2E Couple', PRICE = 2400;
const rupees = (t) => Number(t.replace(/[^\d-]/g, ''));

if (!local) throw new Error('lib/db.js is not pointed at the local Docker database: refusing to create or delete test rows');

async function cleanup() {
  const refs = (await sql`select coalesce(ref, id) as ref from bookings where name like 'E2E %'`).map((r) => r.ref);
  await sql`delete from payments where ref = any(${refs}::int[]) or created_by = ${NAME}`;
  await sql`delete from activity where ref = any(${refs}::int[]) or (who = ${NAME} and text like ${`Package % · ${PKG}%`})`;
  await sql`delete from bookings where name like 'E2E %'`;
  await sql`delete from packages where name = ${PKG}`;
  await sql`delete from admins where username = ${USER}`;
}
test.beforeAll(async () => {
  await cleanup();
  await sql`insert into admins (username, name, password, role) values (${USER}, ${NAME}, ${hashPassword(PASS)}, 'owner')`;
});
test.afterAll(cleanup);

test('add a package, book it with an extra hour and a discount, discount skips the package', async ({ page }) => {
  const [{ amount: rate } = {}] = await sql`select amount from prices where item = 'pickleball'`;
  test.skip(!rate, 'set a Pickleball price on the Settings tab first');
  const open = async (url) => {
    const t = Date.now();
    await page.goto(url);
    await page.waitForFunction((t) => Number(document.querySelector('[data-snap]')?.dataset.snap) >= t, t);
  };

  await page.goto('/admin');
  await page.locator('#username').fill(USER);
  await page.locator('#password').fill(PASS);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: /In Progress/ })).toBeVisible();

  await test.step('add the package on Settings', async () => {
    await open('/admin?tab=staff&open=packages'); // opens the Combo Packages popup
    await page.getByRole('button', { name: '+ Add Package' }).click();
    await page.locator('#k-name').fill(PKG); // food left empty: it's optional
    await page.locator('#k-price').fill(String(PRICE));
    await page.getByRole('button', { name: 'Add Package', exact: true }).click();
    await expect(page.locator('.notice')).toContainText(`Added ${PKG}`);
  });

  await test.step('book it with a second hour', async () => {
    await open(`/admin?court=pickleball&date=${DAY}`);
    await page.locator('.slot.free', { hasText: /\b5\sPM/ }).first().click();
    await page.locator('.time-btn').click(); // the hours open in a popup of their own
    await page.getByRole('checkbox', { name: '6 - 7 PM' }).check();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByLabel('Name', { exact: true }).fill('E2E Couple Customer');
    await page.getByLabel('Phone').fill('9800000001');
    await page.locator('.pkg-btn').click();
    await page.locator('.pkg-opt', { hasText: PKG }).click();
    await expect(page.locator('.pkg-pop[open]')).toHaveCount(0); // picking closes the popup
    await expect(page.locator('.pkg-sum')).toContainText(String(PRICE + rate).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
    await page.getByRole('radio', { name: '%' }).check({ force: true });
    await page.locator('#b-disc').fill('10');
    await expect(page.locator('.pkg-sum')).toContainText(`−Rs ${Math.round(rate / 10)}`);
    await page.getByRole('button', { name: /Add Booking \(2 hours\)/ }).click();
    await expect(page.locator('.notice')).toContainText(PKG);
    const rows = await sql`select hour, rate, package_id is not null as pkg from bookings where name = 'E2E Couple Customer' order by hour`;
    expect(rows.map((r) => [r.hour, r.rate, r.pkg])).toEqual([[17, PRICE, true], [18, rate, false]]);
  });

  await test.step('the booking’s 10% shows on Record Payment, off the court hour only', async () => {
    await open(`/admin?tab=payments&date=${DAY}&show=all`);
    const bill = page.locator('.pay-item', { hasText: 'E2E Couple Customer' });
    await bill.locator('.pay-sum').click();
    await bill.getByRole('button', { name: 'Record Payment' }).click();
    const dialog = page.locator('dialog[open]').last();
    await expect(dialog.locator('input[name="discount"]')).toHaveValue('10');
    await expect(dialog.getByRole('radio', { name: '%' })).toBeChecked();
    expect(rupees(await dialog.locator('dd.payable').innerText())).toBe(PRICE + rate - Math.round(rate / 10));
  });

  await test.step('Edit switches the package: off, then back on', async () => {
    const rows = () => sql`select hour, rate, package_id is not null as pkg from bookings where name = 'E2E Couple Customer' and status = 'approved' order by hour`;
    const edit = async (pick) => {
      await open(`/admin?court=pickleball&date=${DAY}&hour=17`);
      await page.locator('dialog[open]').getByRole('button', { name: 'Edit' }).click();
      await page.locator('dialog[open] .pkg-btn').last().click();
      await page.locator('dialog[open] .pkg-opt', { hasText: pick }).last().click();
      await page.locator('dialog[open]').last().getByRole('button', { name: /Save Changes/ }).click();
      await expect(page.locator('.notice')).toContainText('Saved');
    };
    await edit('Court only');
    expect((await rows()).map((r) => [r.hour, r.rate, r.pkg])).toEqual([[17, rate, false], [18, rate, false]]);
    await edit(PKG);
    expect((await rows()).map((r) => [r.hour, r.rate, r.pkg])).toEqual([[17, PRICE, true], [18, rate, false]]);
  });
});
