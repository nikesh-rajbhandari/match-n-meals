import { test, expect } from '@playwright/test';
import { sql, local } from '../lib/db.js';
import { hashPassword } from '../lib/password.js';
import { hours } from '../lib/config.js';
import { today, hourNow } from '../lib/dates.js';

// A counter day, end to end. Touches only its own rows: staff `e2e-staff` ("E2E Staff") and bookings named "E2E …",
// removed before and after (the local database is shared with the developer's own dev server). E2E_TAG=E2EB (letters
// only) gives a second, separate set (`e2eb-staff`, "E2EB …", another far-future day) so two runs can't collide.
const TAG = process.env.E2E_TAG ?? 'E2E';
if (!/^E2E[A-Z]*$/.test(TAG)) throw new Error('E2E_TAG must be E2E followed by capital letters, e.g. E2EB');
const USER = `${TAG.toLowerCase()}-staff`, NAME = `${TAG} Staff`, PASS = `e2e-${Math.random().toString(36).slice(2)}-pass`;
const DAY = `2030-01-${String(7 + 7 * (TAG.length - 3)).padStart(2, '0')}`; // a far-future Monday per tag, never a real booking
const rupees = (t) => Number(t.replace(/[^\d-]/g, ''));

if (!local) throw new Error('lib/db.js is not pointed at the local Docker database: refusing to create or delete test rows');

async function cleanup() {
  const refs = (await sql`select ref from payments where created_by = ${NAME}
    union select coalesce(ref, id) from bookings where name like ${TAG + ' %'}`).map((r) => r.ref);
  await sql`delete from payments where ref = any(${refs}::int[])`;
  await sql`delete from activity where ref = any(${refs}::int[])`;
  await sql`delete from bookings where name like ${TAG + ' %'}`;
  await sql`delete from admins where username = ${USER}`; // its sessions go with it (on delete cascade)
}
test.beforeAll(async () => {
  await cleanup();
  await sql`insert into admins (username, name, password, role) values (${USER}, ${NAME}, ${hashPassword(PASS)}, 'staff')`;
});
test.afterAll(cleanup);

test('book, water, pay, Taken, water added on Payments', async ({ page }) => {
  page.on('dialog', (d) => d.accept()); // ConfirmButton asks with confirm()
  const [{ amount: water } = {}] = await sql`select amount from prices where item = 'water'`;
  test.skip(!water, 'set a water price on the Settings tab first');
  const notice = page.locator('.notice');
  // A production build's service worker shows a saved copy of the page first and refreshes it: wait for data rendered
  // after this load started (data-snap = server render time; same clock, local server).
  const open = async (url) => {
    const t = Date.now();
    await page.goto(url);
    await page.waitForFunction((t) => Number(document.querySelector('[data-snap]')?.dataset.snap) >= t, t);
  };
  const taken = async (label) => rupees(await page.locator('.pay-totals.taken div', { hasText: label }).locator('dd').innerText());

  await test.step('log in', async () => {
    await page.goto('/admin');
    await page.locator('#username').fill(USER);
    await page.locator('#password').fill(PASS);
    await page.getByRole('button', { name: 'Log In' }).click();
    await expect(page.getByRole('heading', { name: /In Progress/ })).toBeVisible();
  });

  await test.step('book a walk-in', async () => {
    await open(`/admin?court=pickleball&date=${DAY}`);
    await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0); // the form waits for an hour to be tapped
    await page.locator('.slot.free', { hasText: /\b7\sAM/ }).first().click();
    await expect(page.locator('.time-btn')).toContainText(/7 - 8\sAM/); // the tapped hour, as a tag
    await page.getByLabel('Name', { exact: true }).fill(`${TAG} Customer`);
    await page.getByLabel('Phone').fill('9800000000');
    await page.getByRole('button', { name: 'Add Booking (1 hour)' }).click();
    await expect(notice).toContainText(`Booked ${TAG} Customer`);
  });

  await test.step('water counter on In Progress (only when a court is free this hour)', async () => {
    const h = hourNow(), t = today();
    const free = hours().includes(h) && (await sql`select c from unnest(array['pickleball', 'basketball']) c
      where not exists (select 1 from bookings where court = c and date = ${t} and hour = ${h} and status in ('approved', 'blocked', 'pending'))`)[0]?.c;
    if (!free) return test.info().annotations.push({ type: 'skipped step', description: 'no court free this hour: water counter not checked' });
    await open(`/admin?court=${free}&date=${t}`);
    await page.locator('.slot.free:not(.past)').first().click(); // the first free hour that hasn't passed is this one
    await page.getByLabel('Name', { exact: true }).fill(`${TAG} Player`);
    await page.getByLabel('Phone').fill('9800000001');
    await page.getByRole('button', { name: /Add Booking/ }).click();
    const card = page.locator('.request', { hasText: `${TAG} Player` });
    await card.getByRole('button', { name: /Add a water bottle/ }).click();
    await expect(notice).toContainText('1 bottle');
    await expect(card.locator('.water b')).toHaveText('1');
    await card.getByRole('button', { name: /Remove a water bottle/ }).click();
    await expect(card.locator('.water b')).toHaveText('0');
  });

  await open('/admin?tab=payments');
  const cash0 = await taken('Cash');

  await test.step('record the booking’s payment', async () => {
    await open(`/admin?tab=payments&date=${DAY}&show=all`);
    const row = page.locator('.pay-item', { hasText: `${TAG} Customer` });
    await expect(row.getByRole('button', { name: 'Record Payment' })).toBeHidden(); // bills start collapsed
    await row.locator('.pay-sum').click();
    await row.getByRole('button', { name: 'Record Payment' }).click();
    await page.getByRole('button', { name: 'Confirm Payment' }).click();
    await expect(notice).toContainText('Paid in full');
    await expect(row.locator('.status')).toHaveText('Paid'); // reopened on this bill after the action
  });

  await test.step('Taken counts it today, not on the booking date', async () => {
    await open('/admin?tab=payments');
    expect(await taken('Cash')).toBe(cash0 + 1500);
  });

  await test.step('add water to the booking on the Payments tab, then pay for it', async () => {
    await open(`/admin?tab=payments&date=${DAY}&show=all`);
    const row = page.locator('.pay-item', { hasText: `${TAG} Customer` });
    await row.locator('.pay-sum').click();
    await row.getByRole('button', { name: /Add a water bottle/ }).click();
    await expect(notice).toContainText('1 bottle');
    await row.getByRole('button', { name: /Add a water bottle/ }).click();
    await expect(notice).toContainText('2 bottles');
    await expect(row.locator('.status')).toHaveText('Part paid'); // paid for the court, the water is due
    await row.getByRole('button', { name: 'Record Payment' }).click();
    await page.getByRole('button', { name: 'Confirm Payment' }).click();
    await expect(notice).toContainText(/Recorded Rs.\d/);
    await expect(row.locator('.status')).toHaveText('Paid');
    await open('/admin?tab=payments');
    expect(await taken('Cash')).toBe(cash0 + 1500 + 2 * water);
  });
});
