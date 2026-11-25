'use server';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { sql, log } from '@/lib/db';
import { notifyAdmins } from '@/lib/push';
import { COURTS, OPEN_HOUR, CLOSE_HOUR, TZ, hours, fmtHour, spans, bookingRef } from '@/lib/config';
import { today, hourNow, isDate, addDays, shortDay } from '@/lib/dates';
import { getPrices } from '@/lib/prices';
import { isAdmin, backTo, moneyFor } from '@/lib/admin';

// Bookings tab actions (page.js): cancel, move, add a booking or block, unblock, the water counter.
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

// Change Date / Time: moves one booked hour that hasn't ended to a free hour that hasn't started, on the same court.
// It keeps its code and payments, unless it leaves other hours of its booking behind for another day: then it becomes its
// own booking (new code), so one code never spans two days. The unique slot index refuses an hour someone just took.
export async function move(form) {
  const me = await isAdmin();
  if (!me) return;
  const id = Number(form.get('id')), date = String(form.get('date') ?? ''), hour = Number(form.get('hour')), t = today();
  let msg, err = true;
  if (!isDate(date) || !hours().includes(hour) || date < t || (date === t && hour < hourNow())) msg = 'Pick a time that hasn’t started yet';
  else {
    try {
      const [b] = await sql`with o as (select id, date::text as day, hour, coalesce(ref, id) as ref from bookings where id = ${id})
        update bookings b set date = ${date}, hour = ${hour}, changed_by = ${me.name}, changed_at = now(),
          ref = case when b.date <> ${date}::date and exists (select 1 from bookings o where coalesce(o.ref, o.id) = coalesce(b.ref, b.id) and o.id <> b.id)
            then case when b.id <> coalesce(b.ref, b.id) then b.id else nextval(pg_get_serial_sequence('bookings', 'id')) end
            else b.ref end
        from o where b.id = o.id and b.status = 'approved' and b.date + (b.hour + 1) * interval '1 hour' > now() at time zone ${TZ}
        returning b.name, b.court, coalesce(b.ref, b.id) as ref, o.day as from_day, o.hour as from_hour, o.ref as from_ref`;
      if (!b) msg = 'That booking has already ended or was cancelled';
      else {
        const moved = `Moved ${shortDay(b.from_day)}, ${fmtHour(b.from_hour)} → ${shortDay(date)}, ${fmtHour(hour)}`;
        await Promise.all([
          log(me.name, b.ref, b.ref === b.from_ref ? moved : `${moved} · split off ${bookingRef(b.from_ref)} as a new code`),
          b.ref !== b.from_ref && log(me.name, b.from_ref, `${moved} · that hour is now ${bookingRef(b.ref)}`),
        ]);
        msg = `Moved ${b.name} to ${shortDay(date)}, ${fmtHour(hour)} (${bookingRef(b.ref)}). Let them know on WhatsApp.`; err = false;
        form.set('back', `/admin?${new URLSearchParams({ court: b.court, date, hour })}#detail`); // land on the new slot
      }
    } catch (e) {
      if (e.code !== '23505') throw e;
      msg = 'That hour was just taken. Pick another.';
    }
  }
  revalidatePath('/admin');
  redirect(backTo(form, msg, err));
}

// One day's hours as one group (one code), all or nothing: the slot index refuses an hour that's taken or blocked.
// Returns the group's ref, or null if any hour was taken. One statement: the ids are drawn first so each row is
// inserted with its group's ref (the lowest id) already set.
async function insertGroup(row, date, picked) {
  try {
    const [r] = await sql`with ids as (select h, nextval(pg_get_serial_sequence('bookings', 'id'))::int as id from unnest(${picked}::int[]) h),
      ins as (insert into bookings (id, ref, court, date, hour, rate, name, phone, status, created_by)
        select id, (select min(id) from ids), ${row.court}, ${date}, h, ${row.rate}, ${row.name}, ${row.phone}, ${row.status}, ${row.who}
        from ids returning ref)
      select min(ref) as ref from ins`;
    return r.ref;
  } catch (e) {
    if (e.code !== '23505') throw e;
    return null;
  }
}

// The add form under the schedule: a walk-in / phone booking (approved straight away) or a block (maintenance, events:
// customers can't book it), on one day or the same hours every week for up to 4 weeks (regulars). Each week is its own
// code and bill; weeks where an hour is already taken are skipped and named in the message.
export async function addBooking(form) {
  const [me, prices] = await Promise.all([isAdmin(), getPrices()]); // reads only, side by side
  if (!me) return;
  const f = Object.fromEntries(form), block = f.mode === 'block';
  if (block && me.role !== 'owner') redirect(backTo(form, 'Only owners can block hours', true));
  const picked = [...new Set(form.getAll('hours').map(Number))].sort((a, b) => a - b); // ticked 1-hour blocks
  const name = String(f.name ?? '').trim(), phone = block ? '' : String(f.phone ?? '').trim();
  const weeks = Math.min(4, Math.max(1, Math.floor(Number(f.weeks)) || 1));

  let msg, rate, err = true;
  if (!COURTS[f.court] || !isDate(f.date)) msg = 'Pick a court and a date';
  else if (!picked.length) msg = 'Pick at least one hour';
  else if (!picked.every((h) => Number.isInteger(h) && h >= OPEN_HOUR && h < CLOSE_HOUR))
    msg = `Times must fall between ${fmtHour(OPEN_HOUR)} and ${fmtHour(CLOSE_HOUR)}`;
  else if (block && (!name || name.length > 100)) msg = 'Enter a reason for the block, e.g. Maintenance';
  else if (!block && (!name || name.length > 100 || !phone || phone.length > 20)) msg = 'Enter the customer’s name and phone number';
  else if (!block && !(rate = prices[f.court])) msg = `Set the ${COURTS[f.court]} price on the Settings tab first`;
  else {
    const row = { court: f.court, name, phone, status: block ? 'blocked' : 'approved', rate: block ? 0 : rate, who: me.name };
    // the weeks are different days, so they're booked side by side
    const days = Array.from({ length: weeks }, (_, w) => addDays(f.date, 7 * w));
    const refs = await Promise.all(days.map(async (d, w) => {
      const ref = await insertGroup(row, d, picked);
      if (ref) await log(me.name, ref, `${block ? `Blocked · ${name}` : 'Booked at the counter'} · ${COURTS[f.court]}, ${spans(picked)}${weeks > 1 ? ` · weekly, ${w + 1} of ${weeks}` : ''}`);
      return ref;
    }));
    const made = refs.filter(Boolean), missed = days.filter((d, w) => !refs[w]);
    if (!made.length) msg = weeks > 1 ? 'Those hours are taken in every one of those weeks. Pick different hours.' : 'One of those hours was just taken. Pick a different hour.';
    else {
      err = false;
      msg = `${block ? 'Blocked' : `Booked ${name},`} ${spans(picked)}${weeks > 1 ? ` for ${made.length} of ${weeks} weeks` : ''}`
        + (missed.length ? `. Skipped (already taken): ${missed.map(shortDay).join(', ')}` : '');
      // tell the other admins' devices about new bookings; this one already knows
      if (!block) after(() => notifyAdmins({
        title: `Booked by ${me.name}: ${COURTS[f.court]}, ${spans(picked)}`,
        body: `${name} · ${shortDay(f.date)}${weeks > 1 ? `, weekly x${made.length}` : ''}`,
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
