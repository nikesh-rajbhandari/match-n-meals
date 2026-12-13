'use server';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { sql, query, log } from '@/lib/db';
import { notifyAdmins } from '@/lib/push';
import { COURTS, OPEN_HOUR, CLOSE_HOUR, hours, fmtHour, spans, bookingRef, rs } from '@/lib/config';
import { today, hourNow, isDate, shortDay } from '@/lib/dates';
import { getPrices } from '@/lib/prices';
import { parseDiscount } from '@/lib/money';
import { isAdmin, backTo, moneyFor } from '@/lib/admin';

// Bookings tab actions (page.js): cancel, edit a booking, add a booking or block, unblock, the water counter.
// Only actions are exported from here: every export of a 'use server' file is a public endpoint.

// Cancel frees the slot. The row stays (cancelled, with who and when) and shows in the list below the schedule for its
// day; money paid on it stays on the Payments tab.
export async function cancel(form) {
  const me = await isAdmin();
  if (!me) return;
  const [b] = await sql`update bookings b set status = 'cancelled', changed_by = ${me.name}, changed_at = now()
    where id = ${Number(form.get('id'))} and status = 'approved'
    returning name, hour, coalesce(ref, id) as ref,
      exists (select 1 from payments p where p.ref = coalesce(b.ref, b.id) and p.voided_at is null) as paid`;
  if (b) await log(me.name, b.ref, `Cancelled ${fmtHour(b.hour)}`);
  revalidatePath('/admin');
  redirect(backTo(form, b && `Cancelled ${b.name}, ${fmtHour(b.hour)}. The slot is free again.${b.paid ? ' The money paid stays on the Payments tab.' : ''}`));
}

// Edit on a booked hour's popup: the whole booking (one code) at once: name, phone, date, hours (add or remove) and the
// bill's discount. Hours that stay put are untouched; hours that move keep their price and package (a package moves to
// the booking's earliest new hour); added hours take today's court price; hours left out are cancelled (kept, with who
// and when). New hours must be free and not started. All of it is one transaction: if another booking just took one of
// the hours, nothing changes.
export async function editBooking(form) {
  const ref = Number(form.get('ref')), pkgId = Number(form.get('package')) || null;
  const [me, prices, rows, m, [pkg] = []] = await Promise.all([isAdmin(), getPrices(), // reads only, side by side
    sql`select id, court, date::text as day, hour, rate, package_id, name, phone from bookings
      where coalesce(ref, id) = ${ref} and status = 'approved' order by package_id is null, hour`,
    moneyFor(ref), pkgId ? sql`select id, name, price, on_sale from packages where id = ${pkgId}` : []]);
  if (!me) return;
  const f = Object.fromEntries(form), t = today(), now = hourNow();
  const name = String(f.name ?? '').trim(), phone = String(f.phone ?? '').trim(), date = String(f.date ?? '');
  const want = [...new Set(form.getAll('hours').map(Number))].sort((a, b) => a - b);
  const pct = f.unit === 'pct', input = String(f.discount ?? '').trim();

  // which rows stay, move, go; which hours are new
  const same = (r) => r.day === date && want.includes(r.hour);
  const kept = rows.filter(same), loose = rows.filter((r) => !same(r)); // package rows first: they move before plain hours
  const fresh = want.filter((h) => !kept.some((r) => r.hour === h));
  const moves = loose.slice(0, fresh.length).map((r, i) => [r, fresh[i]]);
  const drop = loose.slice(fresh.length), add = fresh.slice(loose.length);
  const court = rows[0]?.court, rate = prices[court];
  // the hours as they'll be: price and package each (a row keeps its booked price unless its package changes)
  const plan = [...kept.map((r) => [r, r.hour]), ...moves, ...add.map((h) => [null, h])].sort((a, b) => a[1] - b[1])
    .map(([r, h]) => ({ h, was: r, rate: r?.rate ?? rate, pkg: r?.package_id ?? null }));
  const curPkg = rows.find((r) => r.package_id)?.package_id ?? null;
  const pkgChanged = !plan.some((a) => a.pkg === pkgId) || plan.some((a) => a.pkg && a.pkg !== pkgId);
  if (pkgChanged) { // the package goes on the first hour; an hour that loses one costs the court's price today
    for (const a of plan) if (a.pkg) Object.assign(a, { pkg: null, rate });
    if (pkgId) Object.assign(plan[0] ?? {}, { pkg: pkgId, rate: pkgId === curPkg ? rows.find((r) => r.package_id).rate : pkg?.price });
  }
  const repriced = plan.filter((a) => a.was ? a.rate !== a.was.rate || a.pkg !== a.was.package_id : a.pkg);
  // the bill's court-only time after the edit (a discount can only come off that); ponytail: assumes the edit keeps the
  // booking on the same bill (court, day, phone), the usual case; a booking moved to another bill is re-checked at payment
  const plain = (rs) => rs.filter((r) => !r.package_id).reduce((s, r) => s + r.rate, 0);
  const base = (m?.base ?? 0) - plain(rows) + plan.filter((a) => !a.pkg).reduce((s, a) => s + (a.rate ?? 0), 0);
  const { amount: off = 0, error: discErr } = parseDiscount(input, base, pct);

  let msg, err = true;
  if (!rows.length || !m) msg = 'That booking was cancelled or no longer exists';
  else if (!name || name.length > 100 || !phone || phone.length > 20) msg = 'Enter the customer’s name and phone number';
  else if (!isDate(date)) msg = 'Pick a date';
  else if (!want.length) msg = 'Pick at least one hour. To call the whole booking off, cancel its hours instead.';
  else if (!want.every((h) => hours().includes(h))) msg = `Times must fall between ${fmtHour(OPEN_HOUR)} and ${fmtHour(CLOSE_HOUR)}`;
  else if (fresh.some((h) => date < t || (date === t && h < now))) msg = 'New hours must not have started yet';
  else if (pkgId && pkgId !== curPkg && !pkg?.on_sale) msg = 'That package is no longer on sale. Pick another.';
  else if ((add.length || plan.some((a) => a.rate == null)) && !rate) msg = `Set the ${COURTS[court]} price on the Settings tab first`;
  else if (discErr) msg = discErr;
  else {
    const who = me.name, tag = pct && off ? `${input.replace(/[%\s]/g, '')}%` : null;
    const old = m.entries.filter((e) => e.kind === 'discount');
    const discChanged = old.length > 1 || (old[0]?.amount ?? 0) !== off || (old[0]?.note?.match(/^[\d.]+%/)?.[0] ?? null) !== tag;
    const contact = rows[0].name !== name || rows[0].phone !== phone;
    const moved = drop.length || moves.length || add.length;
    try {
      // cancel first, then move, then add: the unique slot index never sees two of this booking's rows on one hour
      await query.transaction([
        contact && query`update bookings set name = ${name}, phone = ${phone}, changed_by = ${who}, changed_at = now()
          where coalesce(ref, id) = ${ref} and status = 'approved'`,
        drop.length && query`update bookings set status = 'cancelled', changed_by = ${who}, changed_at = now()
          where id = any(${drop.map((r) => r.id)}::int[]) and status = 'approved'`,
        ...moves.map(([r, h]) => query`update bookings set date = ${date}, hour = ${h}, changed_by = ${who}, changed_at = now()
          where id = ${r.id} and status = 'approved'`),
        add.length && query`insert into bookings (ref, court, date, hour, rate, name, phone, status, created_by)
          select ${ref}, ${court}, ${date}, h, ${rate}, ${name}, ${phone}, 'approved', ${who} from unnest(${add}::int[]) h`,
        ...repriced.map((a) => query`update bookings set rate = ${a.rate}, package_id = ${a.pkg}, changed_by = ${who}, changed_at = now()
          where coalesce(ref, id) = ${ref} and date = ${date} and hour = ${a.h} and status = 'approved'`),
        discChanged && query`update payments set voided_by = ${who}, voided_at = now()
          where ref = any(${m.refs}::int[]) and kind = 'discount' and voided_at is null`,
        discChanged && off > 0 && query`insert into payments (ref, kind, amount, note, created_by) values (${m.ref}, 'discount', ${off}, ${tag}, ${who})`,
      ].filter(Boolean));
      const was = `${shortDay(rows[0].day)}, ${spans(rows.map((r) => r.hour).sort((a, b) => a - b))}`;
      const what = [
        contact && `${name}, ${phone}`,
        moved && `${was} → ${shortDay(date)}, ${spans(want)}`,
        pkgChanged && (pkgId ? `${pkg?.name ?? 'package'} (${rs(plan[0].rate)})` : 'court only, no package'),
        discChanged && (off ? `discount ${tag ?? rs(off)}` : 'discount removed'),
      ].filter(Boolean);
      if (what.length) await log(who, ref, `Edited · ${what.join(' · ')}`, discChanged && old.length > 0);
      msg = what.length ? `Saved ${bookingRef(ref)}: ${what.join(' · ')}` : 'Nothing changed'; err = false;
      form.set('back', `/admin?${new URLSearchParams({ court, date, hour: want[0] })}`); // land on the booking, where it is now
    } catch (e) {
      if (e.code !== '23505') throw e;
      msg = 'One of those hours was just taken. Pick different hours.';
    }
  }
  revalidatePath('/admin');
  redirect(backTo(form, msg, err));
}

// One day's hours as one group (one code), all or nothing: the slot index refuses an hour that's taken or blocked.
// Returns the group's ref, or null if any hour was taken. One statement: the ids are drawn first so each row is
// inserted with its group's ref (the lowest id) already set. A package (row.pkg) goes on the first hour, at its price.
async function insertGroup(row, date, picked) {
  const first = picked[0], pkgId = row.pkg?.id ?? null, pkgPrice = row.pkg?.price ?? row.rate;
  try {
    const [r] = await sql`with ids as (select h, nextval(pg_get_serial_sequence('bookings', 'id'))::int as id from unnest(${picked}::int[]) h),
      ins as (insert into bookings (id, ref, court, date, hour, rate, package_id, name, phone, status, created_by)
        select id, (select min(id) from ids), ${row.court}, ${date}, h,
          case when h = ${first}::int then ${pkgPrice}::int else ${row.rate}::int end, case when h = ${first}::int then ${pkgId}::int end,
          ${row.name}, ${row.phone}, ${row.status}, ${row.who}
        from ids returning ref)
      select min(ref) as ref from ins`;
    return r.ref;
  } catch (e) {
    if (e.code !== '23505') throw e;
    return null;
  }
}

// The add form under the schedule: a walk-in / phone booking (approved straight away) or a block (maintenance, events:
// customers can't book it). A booking is Court only, or a combo package on its first hour (the rest are court only).
// An optional discount (Rs or %) comes off the court-only hours, never the package; it's the bill's discount, as if set in
// Record Payment (stored the same way, so the popup there shows it and can change it).
export async function addBooking(form) {
  const f = Object.fromEntries(form), block = f.mode === 'block', pkgId = !block && Number(f.package) || null;
  const [me, prices, [pkg] = []] = await Promise.all([isAdmin(), getPrices(), // reads only, side by side
    pkgId ? sql`select id, name, price from packages where id = ${pkgId} and on_sale` : []]);
  if (!me) return;
  if (block && me.role !== 'owner') redirect(backTo(form, 'Only owners can block hours', true));
  const picked = [...new Set(form.getAll('hours').map(Number))].sort((a, b) => a - b); // ticked 1-hour blocks
  const name = String(f.name ?? '').trim(), phone = block ? '' : String(f.phone ?? '').trim();

  const pct = f.unit === 'pct', input = block ? '' : String(f.discount ?? '').trim();
  const courtOnly = (picked.length - (pkg ? 1 : 0)) * (prices[f.court] ?? 0); // what a discount can come off
  const { amount: off = 0, error: discErr } = parseDiscount(input, courtOnly, pct);
  let msg, rate, err = true;
  if (!COURTS[f.court] || !isDate(f.date)) msg = 'Pick a court and a date';
  else if (!picked.length) msg = 'Pick at least one hour';
  else if (!picked.every((h) => Number.isInteger(h) && h >= OPEN_HOUR && h < CLOSE_HOUR))
    msg = `Times must fall between ${fmtHour(OPEN_HOUR)} and ${fmtHour(CLOSE_HOUR)}`;
  else if (block && (!name || name.length > 100)) msg = 'Enter a reason for the block, e.g. Maintenance';
  else if (!block && (!name || name.length > 100 || !phone || phone.length > 20)) msg = 'Enter the customer’s name and phone number';
  else if (pkgId && !pkg) msg = 'That package is no longer on sale. Pick another.';
  else if (!block && !(rate = prices[f.court])) msg = `Set the ${COURTS[f.court]} price on the Settings tab first`;
  else if (discErr) msg = discErr;
  else {
    const row = { court: f.court, name, phone, status: block ? 'blocked' : 'approved', rate: block ? 0 : rate, pkg, who: me.name };
    const ref = await insertGroup(row, f.date, picked);
    if (!ref) msg = 'One of those hours was just taken. Pick a different hour.';
    else {
      const tag = pct && off ? `${input.replace(/[%\s]/g, '')}%` : null; // "10%", read back as a percent (see recordPayment)
      if (off) await sql`insert into payments (ref, kind, amount, note, created_by) values (${ref}, 'discount', ${off}, ${tag}, ${me.name})`;
      const what = (pkg ? ` · ${pkg.name} (${rs(pkg.price)})` : '') + (off ? ` · discount ${tag ?? rs(off)}` : '');
      await log(me.name, ref, `${block ? `Blocked · ${name}` : 'Booked at the counter'} · ${COURTS[f.court]}, ${spans(picked)}${what}`);
      err = false;
      msg = `${block ? 'Blocked' : `Booked ${name},`} ${spans(picked)}${what}`;
      // tell the other admins' devices about new bookings; this one already knows
      if (!block) after(() => notifyAdmins({
        title: `Booked by ${me.name}: ${COURTS[f.court]}, ${spans(picked)}`,
        body: `${name} · ${shortDay(f.date)}${pkg ? ` · ${pkg.name}` : ''}`,
        url: `/admin?${new URLSearchParams({ court: f.court, date: f.date, hour: picked[0] })}#detail`,
      }, String(f.push ?? '')));
    }
  }
  revalidatePath('/admin');
  redirect(backTo(form, msg, err));
}

// Water counter on the In Progress cards and each bill on the Payments tab: + adds one bottle to the booking's bill at today's water price (a charge row),
// − voids the latest one (kept, with who and when). `expect` is the count the card showed, so a double tap or another
// device's tap is refused instead of counted twice.
export async function water(form) {
  const add = form.get('delta') === '1', expect = Number(form.get('expect'));
  // reads only, side by side (each is a round trip to the database); nothing is written before the login check
  const [me, m, prices] = await Promise.all([isAdmin(), moneyFor(Number(form.get('ref'))), add ? getPrices() : {}]);
  if (!me) return;
  const price = add ? prices.water : 0;
  let msg, err = true;
  if (!m) msg = 'That booking no longer exists';
  else if (add && !price) msg = 'Set the water price on the Settings tab first';
  else if (add && !m.court) msg = `${bookingRef(m.ref)} is cancelled or a no-show, so water can’t be added`;
  else {
    // ponytail: count check and write are one statement, not locked; two taps in the same few ms could both land
    const [r] = await sql`with live as (select id from payments where ref = any(${m.refs}::int[]) and kind = 'charge' and voided_at is null),
        ok as (select 1 from live having count(*) = ${expect}),
        added as (insert into payments (ref, kind, amount, note, created_by)
          select ${m.ref}, 'charge', ${price}, 'Water', ${me.name} from ok where ${add}::boolean returning amount),
        removed as (update payments set voided_by = ${me.name}, voided_at = now()
          where id = (select max(id) from live) and not ${add}::boolean and exists (select 1 from ok) returning amount)
      select amount from added union all select amount from removed`;
    if (!r) msg = `The water count on ${bookingRef(m.ref)} just changed. Check it and try again.`;
    else {
      const n = expect + (add ? 1 : -1);
      await log(me.name, m.ref, `Water ${add ? '+1' : '−1'} · ${n} ${n === 1 ? 'bottle' : 'bottles'}`, !add);
      msg = `Water on ${bookingRef(m.ref)}: ${n} ${n === 1 ? 'bottle' : 'bottles'}`; err = false;
    }
  }
  revalidatePath('/admin');
  redirect(backTo(form, msg, err));
}

// Reopens a whole block (every hour blocked together). The row stays as 'unblocked', with who and when.
export async function unblock(form) {
  const me = await isAdmin();
  if (me?.role !== 'owner') return;
  const rows = await sql`update bookings set status = 'unblocked', changed_by = ${me.name}, changed_at = now()
    where status = 'blocked' and coalesce(ref, id) = (select coalesce(ref, id) from bookings where id = ${Number(form.get('id'))})
    returning coalesce(ref, id) as ref, hour, name`;
  const when = rows.length && spans(rows.map((r) => r.hour).sort((a, b) => a - b));
  if (rows.length) await log(me.name, rows[0].ref, `Unblocked · ${rows[0].name}, ${when}`);
  revalidatePath('/admin');
  redirect(backTo(form, rows.length && `Unblocked ${when}. Customers can book it again.`));
}
