import { test, expect } from '@playwright/test';
import { sql, local } from '../lib/db.js';
import { hashPassword } from '../lib/password.js';

// A booked hour's popup end to end: Edit (name, an added hour, a discount), a part payment, then Edit moves the whole
// booking to another day, money and all. Touches only its own rows (staff `e2ed-staff`, bookings named "E2ED …").
const USER = 'e2ed-staff', NAME = 'E2ED Staff', PASS = `e2e-${Math.random().toString(36).slice(2)}-pass`;
const DAY = '2030-03-04', NEXT = '2030-03-05';
const RATE = 1500;

if (!local) throw new Error('lib/db.js is not pointed at the local Docker database: refusing to create or delete test rows');

async function cleanup() {
  const refs = (await sql`select coalesce(ref, id) as ref from bookings where name like 'E2ED %'`).map((r) => r.ref);
  await sql`delete from payments where ref = any(${refs}::int[])`;
  await sql`delete from activity where ref = any(${refs}::int[])`;
  await sql`delete from bookings where name like 'E2ED %'`;
  await sql`delete from admins where username = ${USER}`;
}
test.beforeAll(async () => {
  await cleanup();
  await sql`insert into admins (username, name, password, role) values (${USER}, ${NAME}, ${hashPassword(PASS)}, 'staff')`;
  await sql`insert into bookings (court, date, hour, rate, name, phone, status, created_by)
    values ('pickleball', ${DAY}, 17, ${RATE}, 'E2ED Ram', '9800000003', 'approved', ${NAME})`;
});
test.afterAll(cleanup);

test('edit a booking, pay part of it, move it', async ({ page }) => {
  const open = async (url) => {
    const t = Date.now();
    await page.goto(url);
    await page.waitForFunction((t) => Number(document.querySelector('[data-snap]')?.dataset.snap) >= t, t);
  };
  const rows = () => sql`select date::text as day, hour, rate, name from bookings where name like 'E2ED %' and status = 'approved' order by hour`;

  await page.goto('/admin');
  await page.locator('#username').fill(USER);
  await page.locator('#password').fill(PASS);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: /In Progress/ })).toBeVisible();

  await test.step('edit: new name, one more hour, Rs 100 off', async () => {
    await open(`/admin?court=pickleball&date=${DAY}&hour=17`);
    const info = page.locator('dialog[open]');
    await info.getByRole('button', { name: 'Edit' }).click();
    const edit = page.locator('dialog[open]').last();
    await edit.getByLabel('Name').fill('E2ED Ram Thapa');
    await edit.locator('.time-btn').click();
    await page.getByRole('checkbox', { name: /6 - 7\sPM/ }).check();
    await page.getByRole('button', { name: 'Done' }).click();
    await edit.locator('input[name="discount"]').fill('99999'); // more than the court hours: caught as it's typed
    await expect(edit.getByRole('alert')).toContainText('can’t be more than');
    await expect(edit.getByRole('button', { name: /Save Changes/ })).toBeDisabled();
    await edit.locator('input[name="discount"]').fill('100');
    await edit.getByRole('button', { name: /Save Changes \(2 hours\)/ }).click();
    await expect(page.locator('.notice')).toContainText('Saved');
    expect((await rows()).map((r) => [r.hour, r.rate, r.name])).toEqual([[17, RATE, 'E2ED Ram Thapa'], [18, RATE, 'E2ED Ram Thapa']]);
  });

  await test.step('pay Rs 1,000 now, the rest stays due', async () => {
    const info = page.locator('dialog[open]');
    await expect(info).toContainText(`due Rs ${(2 * RATE - 100).toLocaleString('en-IN')}`);
    await info.getByRole('button', { name: 'Payment' }).click();
    const pay = page.locator('dialog[open]').last();
    await pay.getByLabel('Amount (Rs)').fill('1000');
    await pay.getByRole('button', { name: 'Record Payment' }).click();
    const left = 2 * RATE - 100 - 1000;
    await expect(page.locator('.notice')).toContainText(`Rs ${left.toLocaleString('en-IN')} still due`);
    await expect(page.locator('dialog[open]')).toContainText('paid Rs 1,000');
  });

  await test.step('edit: move the whole booking to the next day', async () => {
    await page.locator('dialog[open]').getByRole('button', { name: 'Edit' }).click();
    const edit = page.locator('dialog[open]').last();
    await edit.getByLabel('Name').fill('E2ED Ram Thapa ');
    page.once('dialog', (d) => d.dismiss()); // "Discard your changes?" → no
    await page.keyboard.press('Escape');
    await expect(edit).toBeVisible(); // typed changes aren't lost to a stray Esc
    await edit.getByLabel('Date').fill(NEXT);
    await expect(edit.locator('.time-btn')).toContainText(/5 - 7\sPM/); // same hours, still free there
    await edit.getByRole('button', { name: /Save Changes/ }).click();
    await expect(page.locator('.notice')).toContainText('Saved');
    expect((await rows()).map((r) => [r.day, r.hour])).toEqual([[NEXT, 17], [NEXT, 18]]);
    await expect(page.locator('dialog[open]')).toContainText('paid Rs 1,000'); // the money moved with it
  });
});
