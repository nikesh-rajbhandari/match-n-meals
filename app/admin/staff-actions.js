'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { sql, log } from '@/lib/db';
import { parseRs } from '@/lib/money';
import { ITEMS, getPrices } from '@/lib/prices';
import { rs } from '@/lib/config';
import { isAdmin, startSession, backTo, staffFields, ENV_OWNER } from '@/lib/admin';

// Staff tab actions, owners only. Disabling someone or changing their password logs out all their devices.
const done = (form, msg, err) => { revalidatePath('/admin'); redirect(backTo(form, msg, err)); };
const owner = async () => { const me = await isAdmin(); return me?.role === 'owner' ? me : null; };

export async function addStaff(form) {
  if (!(await owner())) return;
  const f = staffFields(form), role = form.get('role') === 'owner' ? 'owner' : 'staff';
  if (f.error) return done(form, f.error, true);
  if (f.username === ENV_OWNER) return done(form, `The username ${ENV_OWNER} is reserved. Pick another.`, true);
  try {
    await sql`insert into admins (username, name, password, role) values (${f.username}, ${f.name}, ${f.password}, ${role})`;
  } catch (e) {
    if (e.code !== '23505') throw e;
    return done(form, `The username ${f.username} is taken. Pick another.`, true);
  }
  done(form, `Added ${f.name}. They log in as ${f.username}.`);
}

// Edit: name, username, and optionally a new password (also how a forgotten password is reset). A new password logs that account out everywhere (except
// this device, if owners change their own).
export async function editStaff(form) {
  const me = await owner();
  if (!me) return;
  const id = Number(form.get('id')), f = staffFields(form, true), pw = !!f.password;
  if (f.error) return done(form, f.error, true);
  // the permanent owner can't be edited (its password is ADMIN_PASSWORD); nobody else can become "admin"
  const [t] = await sql`select env_owner from admins where id = ${id}`;
  if (t?.env_owner) return done(form, 'The permanent owner can’t be edited. Change ADMIN_USERNAME / ADMIN_PASSWORD in the environment settings.', true);
  if (f.username === ENV_OWNER) return done(form, `The username ${ENV_OWNER} is reserved. Pick another.`, true);
  let a;
  try {
    [a] = await sql`with gone as (delete from admin_sessions where admin_id = ${id} and ${pw}::boolean)
      update admins set username = ${f.username}, name = ${f.name}, password = coalesce(${f.password}, password),
        failed_logins = case when ${pw}::boolean then 0 else failed_logins end,
        locked_until = case when ${pw}::boolean then null else locked_until end
      where id = ${id} returning name`;
  } catch (e) {
    if (e.code !== '23505') throw e;
    return done(form, `The username ${f.username} is taken. Pick another.`, true);
  }
  if (a && pw && id === me.id) await startSession(me.id);
  done(form, a && (!pw ? `Saved ${a.name}`
    : id === me.id ? 'Saved. Your other devices are logged out and need the new password.'
    : `Saved ${a.name}. They’re logged out and need the new password.`));
}

// set = enable | disable | owner | staff. Owners can't change themselves, so there's always an owner who can get in.
export async function changeStaff(form) {
  const me = await owner();
  if (!me) return;
  const id = Number(form.get('id')), set = String(form.get('set'));
  if (id === me.id) return done(form, 'You can’t disable or demote yourself. Ask another owner.', true);
  const [t] = await sql`select env_owner from admins where id = ${id}`;
  if (t?.env_owner) return done(form, 'The permanent owner can’t be disabled or made staff.', true);
  const active = set === 'enable' ? true : set === 'disable' ? false : null;
  const role = ['owner', 'staff'].includes(set) ? set : null;
  if (active === null && !role) return;
  const [a] = await sql`with gone as (delete from admin_sessions where admin_id = ${id} and ${active === false}::boolean)
    update admins set active = coalesce(${active}::boolean, active), role = coalesce(${role}, role),
      failed_logins = case when ${active === true}::boolean then 0 else failed_logins end,
      locked_until = case when ${active === true}::boolean then null else locked_until end
    where id = ${id} returning name`;
  done(form, a && { enable: `${a.name} can log in again`, disable: `Disabled ${a.name}. They’re logged out everywhere.`,
    owner: `${a.name} is now an owner`, staff: `${a.name} is now staff` }[set]);
}

// Prices panel: every item at once. Only changed prices are written (with who and when) and logged. Existing bookings keep
// the rate they were made at.
export async function setPrices(form) {
  const me = await owner();
  if (!me) return;
  const want = {};
  for (const [k, { label, unit }] of Object.entries(ITEMS)) {
    if (!(want[k] = parseRs(form.get(k)))) return done(form, `Enter the ${label} price per ${unit} in whole rupees`, true);
  }
  const old = await getPrices();
  const changed = Object.keys(ITEMS).filter((k) => want[k] !== old[k]);
  if (!changed.length) return done(form, 'No price changed');
  await sql`insert into prices (item, amount, updated_by, updated_at)
    select item, amount, ${me.name}, now() from unnest(${changed}::text[], ${changed.map((k) => want[k])}::int[]) as t(item, amount)
    on conflict (item) do update set amount = excluded.amount, updated_by = excluded.updated_by, updated_at = excluded.updated_at`;
  const text = changed.map((k) => `${ITEMS[k].label} ${old[k] ? `${rs(old[k])} → ` : ''}${rs(want[k])} / ${ITEMS[k].unit}`).join(' · ');
  await log(me.name, null, `Prices · ${text}`);
  done(form, `Saved: ${text}. Existing bookings keep their price.`);
}

// Combo packages: add (no id) or edit one. 1 hour of either court + food, one price. Never deleted: taking one off sale
// hides it from the booking form; bookings already made keep it, at the price they were made at.
export async function savePackage(form) {
  const me = await owner();
  if (!me) return;
  const id = Number(form.get('id')) || null, onSale = form.get('on_sale') === 'on';
  const name = String(form.get('name') ?? '').trim(), food = String(form.get('food') ?? '').trim() || null, price = parseRs(form.get('price'));
  if (!name || name.length > 60) return done(form, 'Enter a name for the package (up to 60 characters)', true);
  if (food?.length > 200) return done(form, 'Keep the food included to 200 characters', true);
  if (!price) return done(form, 'Enter the package price in whole rupees', true);
  const [p] = id
    ? await sql`update packages set name = ${name}, food = ${food}, price = ${price}, on_sale = ${onSale}, updated_by = ${me.name}, updated_at = now()
        where id = ${id} returning name`
    : await sql`insert into packages (name, food, price, on_sale, updated_by) values (${name}, ${food}, ${price}, ${onSale}, ${me.name}) returning name`;
  if (!p) return done(form, 'That package no longer exists', true);
  await log(me.name, null, `Package ${id ? 'changed' : 'added'} · ${name}, ${rs(price)}${food ? ` · ${food}` : ''}${onSale ? '' : ' · off sale'}`);
  done(form, `${id ? 'Saved' : 'Added'} ${name}, ${rs(price)}${onSale ? '' : ' (off sale)'}. Bookings already made keep their price.`);
}
