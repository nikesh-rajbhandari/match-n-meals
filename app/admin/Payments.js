import Link from 'next/link';
import { ViewTransition } from 'react';
import { sql } from '@/lib/db';
import { COURTS, TZ, rs, spans, bookingRef, waLink, waNumber } from '@/lib/config';
import { today, isDate, addDays, dayLabel, shortDay, stampFmt } from '@/lib/dates';
import { summarize, totals, discountOf, STATE } from '@/lib/money';
import { bs, billKey } from '@/lib/admin';
import { getPackages } from '@/lib/prices';
import Icon from '@/app/Icon';
import ConfirmButton from './ConfirmButton';
import Popup from './Popup';
import DayPicker from './DayPicker';
import { dayType, SLIDE } from './slide';
import PaymentForm from './PaymentForm';
import History from './History';
import { recordPayment, unconfirmPayment, refund, undoRefund, cancelBill, markNoShow, undoNoShow } from './payment-actions';
import { water } from './booking-actions';
import WaterCounter from './WaterCounter';

const KIND = { payment: 'Payment', discount: 'Discount', refund: 'Refund' };
const METHOD = { cash: 'Cash', qr: 'QR' };
// one bill line: "Deposit · QR", "Paid · Cash · regular", "Discount (10%) · regular", "Refunded · Cash"
const line = (e) => {
  const pct = e.kind === 'discount' && e.note?.match(/^[\d.]+%/)?.[0];
  const note = pct ? e.note.slice(pct.length).replace(/^ · /, '') : e.note === 'Deposit' ? '' : e.note;
  const name = e.kind === 'discount' ? `Discount${pct ? ` (${pct})` : ''}` : e.kind === 'refund' ? 'Refunded' : e.note === 'Deposit' ? 'Deposit' : 'Paid';
  return [name, METHOD[e.method], note].filter(Boolean).join(' · ');
};
const OPEN = ['unpaid', 'part', 'over', 'held']; // money still has to move
const SHOW = { open: 'Open', settled: 'Settled', all: 'All' };

// One day, Sunday-Saturday weeks (Nepal's week) or calendar months, AD. Totals are by booking date, not payment date.
const PERIODS = { day: 'Day', week: 'Week', month: 'Month' };
function range(period, date) {
  const sun = addDays(date, -new Date(`${date}T00:00Z`).getUTCDay());
  if (period === 'day') return { start: date, end: date, days: Array.from({ length: 7 }, (_, i) => addDays(sun, i)) }; // its week's strip
  if (period === 'week') {
    const start = sun, end = addDays(start, 6);
    const short = (d) => dayLabel(d, { month: 'short', day: 'numeric' });
    return { start, end, prev: addDays(start, -7), next: addDays(start, 7), label: `${short(start)} - ${short(end)}, ${end.slice(0, 4)}` };
  }
  const start = `${date.slice(0, 7)}-01`, next = `${addDays(start, 32).slice(0, 7)}-01`;
  return { start, end: addDays(next, -1), prev: `${addDays(start, -1).slice(0, 7)}-01`, next, label: dayLabel(start, { month: 'long', year: 'numeric' }) };
}

const codes = (b) => b.refs.map(bookingRef).join(', ');
const waBalance = (b, due) => waLink(waNumber(b.phone),
  `Hi ${b.name}, this is Match & Meals about your booking${b.refs.length > 1 ? 's' : ''} ${codes(b)} (${COURTS[b.court]}, ${shortDay(b.day)}). Please pay the remaining ${rs(due)} at the counter. Thank you!`);

// owner: also show each bill's History, and the Who Took It page (?view=staff: money taken per staff member)
export default async function Payments({ q, owner }) {
  const period = PERIODS[q.period] ? q.period : 'day'; // default: today
  const t = today();
  const date = isDate(q.date) ? q.date : t;
  const show = SHOW[q.show] ? q.show : 'open';
  const court = COURTS[q.court] ? q.court : 'all';
  const { start, end, prev, next, label, days } = range(period, date);
  const staffView = owner && q.view === 'staff';
  // the view's params, minus the date; '' drops one (e.g. view: '' goes back to the bills)
  const keep = { tab: 'payments', period, show, ...(court !== 'all' && { court }), ...(staffView && { view: 'staff' }) };
  const href = (o) => {
    const p = new URLSearchParams({ ...keep, date, ...o });
    if (p.get('court') === 'all') p.delete('court');
    for (const [k, v] of [...p]) if (v === '') p.delete(k);
    return `/admin?${p}`;
  };

  // Taken = the cash drawer and QR account: money in (payments) minus money out (refunds) on these days, by the day it
  // happened (not the booking date), for any booking, by method and by who took / handed it. Undone rows
  // never moved money. The court filter doesn't apply: the drawer holds both courts' money. Per-staff table: owners only.
  // The bills (pending and rejected requests haven't paid anything: they stay on the Bookings tab), their payments and
  // History load alongside: each query is a round trip to the database, so they run side by side, the last two finding
  // the bills' refs with the same filter instead of waiting for them.
  const [moved, byRef, entries, acts, packages] = await Promise.all([
    sql`select coalesce(created_by, 'Not recorded') as who, method, sum(case when kind = 'payment' then amount else -amount end)::int as amount
      from payments where kind in ('payment', 'refund') and voided_at is null
        and (created_at at time zone ${TZ})::date between ${start} and ${end}
      group by 1, 2`,
    staffView ? [] : sql`
      select coalesce(ref, id) as ref, min(court) as court, min(date)::text as day, min(name) as name, min(phone) as phone,
        coalesce(array_agg(hour order by hour) filter (where status = 'approved'), array_agg(hour order by hour)) as hours,
        coalesce(sum(rate) filter (where status = 'approved'), 0)::int as total,
        coalesce(sum(rate) filter (where status = 'approved' and package_id is not null), 0)::int as pkg,
        array_agg(distinct package_id) filter (where status = 'approved' and package_id is not null) as pkgs,
        bool_or(status = 'no_show') as no_show, bool_and(date + (hour + 1) * interval '1 hour' <= now() at time zone ${TZ}) as ended,
        max(changed_by) filter (where status in ('cancelled', 'no_show')) as cancelled_by
      from bookings where date between ${start} and ${end} and status in ('approved', 'cancelled', 'no_show') and (${court} = 'all' or court = ${court})
      group by coalesce(ref, id) order by day, min(hour)`,
    staffView ? [] : sql`select * from payments where ref in (select coalesce(ref, id) from bookings
      where date between ${start} and ${end} and status in ('approved', 'cancelled', 'no_show') and (${court} = 'all' or court = ${court}))
      order by created_at`,
    staffView || !owner ? [] : sql`select * from activity where ref in (select coalesce(ref, id) from bookings
      where date between ${start} and ${end} and status in ('approved', 'cancelled', 'no_show') and (${court} = 'all' or court = ${court}))
      order by at, id`,
    staffView ? [] : getPackages(),
  ]);
  const pkName = Object.fromEntries(packages.map((p) => [p.id, p.name]));
  const byStaff = moved.reduce((o, r) => ((o[r.who] ??= { cash: 0, qr: 0 })[r.method] += r.amount, o), {});
  const drawer = moved.reduce((t, r) => ({ ...t, [r.method]: t[r.method] + r.amount }), { cash: 0, qr: 0 });
  const taken = !owner ? [] : Object.entries(byStaff).map(([who, m]) => ({ who, ...m })).sort((a, b) => a.who.localeCompare(b.who));
  const periodNav = (
    <div className="pay-period">
      <nav className="seg three" aria-label="Period">
        {Object.entries(PERIODS).map(([k, l]) => (
          <Link key={k} href={href({ period: k })} aria-current={period === k ? 'page' : undefined}>{l}</Link>
        ))}
      </nav>
      {period === 'day' ? (
        <DayPicker date={date} t={t} days={days} link={(d) => href({ date: d })} keep={keep} />
      ) : (
        <div className="week-head">
          <p className="label">{label}<small className="bs">{bs(start, 'D MMM')} - {bs(end, 'D MMM YYYY')}</small></p>
          <div className="week-nav">
            {(t < start || t > end) && <Link className="today" href={href({ date: t })} transitionTypes={dayType(t, start)}>Today</Link>}
            <Link aria-label={`Previous ${period}`} href={href({ date: prev })} transitionTypes={['day-prev']}><span aria-hidden="true">←</span></Link>
            <Link aria-label={`Next ${period}`} href={href({ date: next })} transitionTypes={['day-next']}><span aria-hidden="true">→</span></Link>
          </div>
        </div>
      )}
    </div>
  );
  const takenBoxes = (
    <dl className="pay-totals taken">
      <div><dt>Taken · Cash</dt><dd>{rs(drawer.cash)}</dd></div>
      <div><dt>Taken · QR</dt><dd>{rs(drawer.qr)}</dd></div>
    </dl>
  );

  if (staffView) return (
    <>
      <p className="pay-more"><Link href={href({ view: '' })}>← Bills</Link></p>
      <h2 className="admin-h">Who Took It</h2>
      {periodNav}
      {takenBoxes}
      {taken.length === 0 ? (
        <p className="empty">No money taken {period === 'day' ? 'on this day' : `in this ${period}`}.</p>
      ) : (
        <div className="pay-staff">
          <table>
            <caption className="sr-only">Money taken per staff member</caption>
            <thead><tr><th scope="col">Staff</th><th scope="col">Cash</th><th scope="col">QR</th><th scope="col">Total</th></tr></thead>
            <tbody>
              {taken.map((r) => (
                <tr key={r.who}><th scope="row" className="clip">{r.who}</th><td>{rs(r.cash)}</td><td>{rs(r.qr)}</td><td>{rs(r.cash + r.qr)}</td></tr>
              ))}
            </tbody>
            {taken.length > 1 && (
              <tfoot><tr><th scope="row">Everyone</th><td>{rs(drawer.cash)}</td><td>{rs(drawer.qr)}</td><td>{rs(drawer.cash + drawer.qr)}</td></tr></tfoot>
            )}
          </table>
          <p className="muted">By the day the money moved, both courts, so Everyone matches Taken. A refund comes off whoever handed it back.</p>
        </div>
      )}
    </>
  );

  // one row per bill: the same customer's bookings on one court and day are paid together (see moneyFor)
  const rows = Object.values(byRef.reduce((o, b) => ((o[billKey(b)] ??= []).push(b), o), {})).map((g) => {
    const live = g.filter((b) => b.total); // fully cancelled bookings only add their hours if nothing else is left
    return {
      ...g[0], ref: Math.min(...g.map((b) => b.ref)), refs: g.map((b) => b.ref).sort((a, b) => a - b),
      hours: [...new Set((live.length ? live : g).flatMap((b) => b.hours))].sort((a, b) => a - b),
      total: g.reduce((s, b) => s + b.total, 0), pkg: g.reduce((s, b) => s + b.pkg, 0),
      pkgs: [...new Set(g.flatMap((b) => b.pkgs ?? []))], cancelled_by: g.find((b) => b.cancelled_by)?.cancelled_by,
      no_show: g.some((b) => b.no_show), ended: g.every((b) => b.ended),
    };
  });
  const all = rows.map((b) => {
    const mine = entries.filter((e) => b.refs.includes(e.ref));
    return { ...b, entries: mine, history: acts.filter((a) => b.refs.includes(a.ref)), m: summarize(b, mine) };
  }).filter((b) => b.m.state !== 'cancelled'); // cancelled with no money left on it: nothing to track

  const tot = totals(all.map((b) => b.m)); // the boxes; billed - discounts - paid = to collect - owe back (see totals)
  const list = all.filter((b) => show === 'all' || OPEN.includes(b.m.state) === (show === 'open'));
  const backFor = (ref) => `${href({ open: ref })}#pay-${ref}`; // after an action, land back on the row, opened
  const opened = Number(q.open); // ?open=<bill ref>: that bill's popup starts open
  const Back = ({ to }) => <input type="hidden" name="back" value={backFor(to)} />;
  const Method = () => (
    <select name="method" aria-label="Method" defaultValue="cash"><option value="cash">Cash</option><option value="qr">QR</option></select>
  );

  return (
    <>
      {periodNav}
      {takenBoxes}
      {owner && <p className="pay-more"><Link href={href({ view: 'staff' })}>Who took it →</Link></p>}

      <nav className="seg three pay-court" aria-label="Court">
        {Object.entries({ all: 'All Courts', ...COURTS }).map(([k, l]) => (
          <Link key={k} href={href({ court: k })} aria-current={court === k ? 'page' : undefined}>
            {k !== 'all' && <Icon name={k} />} {l}
          </Link>
        ))}
      </nav>

      <dl className="pay-totals">
        <div><dt>Billed</dt><dd>{rs(tot.billed)} {tot.water > 0 && <small className="muted">incl. water {rs(tot.water)} · {tot.bottles} bottles</small>}</dd></div>
        <div><dt>Discounts</dt><dd>−{rs(tot.discounts)}</dd></div>
        <div><dt>Paid</dt><dd>−{rs(tot.paid)}</dd></div>
        <div><dt>To collect</dt><dd>{rs(tot.toCollect)}</dd></div>
        {tot.oweBack > 0 && <div className="held"><dt>Owe back</dt><dd>{rs(tot.oweBack)}</dd></div>}
        {tot.kept > 0 && <div><dt>Kept from no-shows</dt><dd>{rs(tot.kept)}</dd></div>}
        {tot.held > 0 && <div className="held"><dt>Held from cancellations</dt><dd>{rs(tot.held)}</dd></div>}
      </dl>
      <p className="muted pay-basis">
        Bookings {period === 'day' ? 'on this day' : `in this ${period}`}{court !== 'all' && `, ${COURTS[court]}`}: Billed − Discounts − Paid = To collect{tot.oweBack > 0 && ' − Owe back'}.
        Money on no-shows and cancelled bookings is counted apart.
        Taken: money that came in (or was refunded) on {period === 'day' ? 'this day' : `these days`}, for any booking on either court. That’s what the drawer and QR account should show.
      </p>

      <nav className="chips" aria-label="Show">
        {Object.entries(SHOW).map(([k, l]) => (
          <Link key={k} href={href({ show: k })} aria-current={show === k ? 'page' : undefined}>{l}</Link>
        ))}
      </nav>

      {/* another day / week / month's bills slide in from the side the date moved to (DayPicker's link types) */}
      <ViewTransition key={`${period}|${start}`} {...SLIDE} default="none">
      <div>
      {list.length === 0 ? (
        <p className="empty">{all.length ? 'Nothing here. Try another filter.' : `No approved bookings ${period === 'day' ? 'on this day' : `in this ${period}`}.`}</p>
      ) : (
        <ul className="requests">
          {list.map((b) => {
            const { m } = b, refundable = Math.max(m.held, -m.due);
            const live = b.entries.filter((e) => !e.voided_at);
            const pct = live.find((e) => e.kind === 'discount')?.note?.match(/^[\d.]+%/)?.[0]; // see recordPayment
            const lastPaid = live.findLast((e) => e.kind === 'payment'); // what Unconfirm Payment voids
            const lastRefund = live.findLast((e) => e.kind === 'refund'); // what Undo Refund voids
            return (
              <li key={b.ref} id={`pay-${b.ref}`} className="pay-item">
                {/* one line per bill, so a day's bills fit on a phone screen; tap to open the bill and its actions in a popup */}
                <Popup className="pay-sum" open={b.refs.includes(opened)} title={b.name} close="Close" label={<>
                  <strong className="clip">{b.name}</strong>
                  <span className="pay-sum-when">
                    <Icon name={b.court} /> {period !== 'day' && `${shortDay(b.day)} · `}{spans(b.hours)}
                  </span>
                  <span className="pay-sum-money">
                    <span className={`status ${m.state}`}>{STATE[m.state]}{m.state === 'held' && ` · ${rs(m.held)} held`}</span>
                    {m.due > 0 && <b>{rs(m.due)} due</b>}
                  </span>
                </>}>
                <div className="request pay-row">
                <Link href={`/admin?${new URLSearchParams({ court: b.court, date: b.day, hour: b.hours[0] })}#detail`} className="request-when">
                  <strong>{shortDay(b.day)}, {spans(b.hours)} <small className="bs">{bs(b.day, 'D MMMM')}</small></strong>
                  <span><Icon name={b.court} /> {COURTS[b.court]} · <b translate="no">{codes(b)}</b></span>
                </Link>
                <div className="request-who">
                  <span className="request-contact">
                    <a href={`tel:${b.phone}`}>{b.phone}</a>
                    {m.due > 0 && <a href={waBalance(b, m.due)} target="_blank" rel="noopener" className="wa">WhatsApp</a>}
                  </span>
                </div>
                <div className="pay-money">
                  {/* add water to the booking any time (during or after the game); it's due with the rest of the bill */}
                  {(m.court > 0 || m.bottles > 0) && <WaterCounter action={water} back={backFor(b.ref)} bookingRef={b.ref} count={m.bottles} name={b.name} />}
                  {m.total > 0 && (m.due > 0 ? (
                    <Popup className="btn small" label="Record Payment" title="Record Payment">
                      <p><b translate="no">{codes(b)}</b> · {b.name}</p>
                      <PaymentForm action={recordPayment} back={backFor(b.ref)} bookingRef={b.ref} total={m.total} court={m.court} pkg={m.pkg} water={m.water} bottles={m.bottles} paid={m.paid}
                        discount={pct ? pct.slice(0, -1) : m.discount ? String(m.discount) : ''} pct={!!pct} />
                    </Popup>
                  ) : lastPaid && (
                    <form action={unconfirmPayment}>
                      <Back to={b.ref} /><input type="hidden" name="ref" value={b.ref} />
                      <ConfirmButton className="btn small ghost danger"
                        message={`Unconfirm the ${rs(lastPaid.amount)} payment on ${bookingRef(b.ref)}? It goes back to due.`}>Unconfirm Payment</ConfirmButton>
                    </form>
                  ))}
                  {lastRefund && (
                    <form action={undoRefund}>
                      <Back to={b.ref} /><input type="hidden" name="ref" value={b.ref} />
                      <ConfirmButton className="btn small ghost danger"
                        message={`Undo the ${rs(lastRefund.amount)} refund on ${bookingRef(b.ref)}? It stays on the bill, crossed out.`}>Undo Refund</ConfirmButton>
                    </form>
                  )}
                  {b.ended && m.due > 0 && (
                    <form action={markNoShow}>
                      <Back to={b.ref} /><input type="hidden" name="ref" value={b.ref} />
                      <ConfirmButton className="btn small ghost danger"
                        message={`Mark ${codes(b)} (${spans(b.hours)}, ${shortDay(b.day)}) as a no-show? ${m.paid ? `The ${rs(m.paid)} paid is kept and` : 'Nothing was paid, and'} nothing more is owed.`}>
                        No-show
                      </ConfirmButton>
                    </form>
                  )}
                  {m.state === 'noshow' && (
                    <form action={undoNoShow}>
                      <Back to={b.ref} /><input type="hidden" name="ref" value={b.ref} />
                      <ConfirmButton className="btn small ghost"
                        message={`Undo the no-show on ${codes(b)}? The booking is approved again and what’s left is due.`}>Undo No-show</ConfirmButton>
                    </form>
                  )}
                  {m.state === 'unpaid' && (
                    <form action={cancelBill}>
                      <Back to={b.ref} /><input type="hidden" name="ref" value={b.ref} />
                      <ConfirmButton className="btn small ghost danger"
                        message={`Cancel ${codes(b)} (${spans(b.hours)}, ${shortDay(b.day)})? Nothing has been paid. The slot is freed and the booking stays listed on the Bookings tab.`}>
                        Cancel Booking
                      </ConfirmButton>
                    </form>
                  )}
                </div>

                {/* the price breakdown, always shown: total, each entry with who made it (undone ones struck through), what's left */}
                <ul className="pay-bill">
                  {m.pkg > 0 && <li><span>{b.pkgs.map((id) => pkName[id]).join(', ')} <small className="muted">(court + food)</small></span><b>{rs(m.pkg)}</b></li>}
                  {(m.base > 0 || !m.pkg) && <li><span>{m.bottles || m.pkg ? 'Court' : 'Total'}{!m.court && ` (${m.state === 'noshow' ? 'no-show' : 'cancelled'}${b.cancelled_by ? `, marked by ${b.cancelled_by}` : ''})`}</span><b>{rs(m.base)}</b></li>}
                  {m.bottles > 0 && <li><span>Water × {m.bottles}</span><b>{rs(m.water)}</b></li>}
                  {/* plain amounts, the label says which way the money went; only a discount (off the price) gets a minus.
                      A closed bill (cancelled / no-show) has no price, so no discount. */}
                  {/* water shows as one line above, not a row per bottle */}
                  {b.entries.filter((e) => e.kind !== 'charge' && (m.court || e.kind !== 'discount')).map((e) => (
                    <li key={e.id} className={e.voided_at ? 'voided' : undefined} title={stampFmt.format(new Date(e.created_at))}>
                      <span>
                        <span className="clip">{line(e)}{e.created_by && <small> · by {e.created_by}</small>}</span>
                        {e.voided_at && <small className="clip">
                          {{ discount: 'Replaced', refund: 'Undone' }[e.kind] ?? 'Unconfirmed'}{e.voided_by && ` by ${e.voided_by}`}, {stampFmt.format(new Date(e.voided_at))}
                        </small>}
                      </span>
                      <b>{e.voided_at ? <s>{rs(e.amount)}</s> : e.kind === 'discount' ? `−${rs(discountOf(e, m.base))}` : rs(e.amount)}</b>
                    </li>
                  ))}
                  <li className="payable">
                    <span>{m.state === 'noshow' ? 'Kept' : !m.total ? 'Held' : m.due < 0 ? 'Owe back' : 'Total payable'}</span>
                    <b>{rs(m.state === 'noshow' ? m.paid : !m.total ? m.held : Math.abs(m.due))}</b>
                  </li>
                </ul>
                <History entries={b.history} />
                {refundable > 0 && (
                  <form action={refund} className="pay-form" autoComplete="off">
                    <Back to={b.ref} /><input type="hidden" name="ref" value={b.ref} />
                    <label>Refund (Rs)<input name="amount" inputMode="numeric" required defaultValue={refundable} /></label>
                    <Method />
                    <input name="note" maxLength={200} placeholder="Note (optional)…" aria-label="Note" />
                    <ConfirmButton className="btn ghost small" message={`Record a refund on ${bookingRef(b.ref)}?`}>Refund</ConfirmButton>
                  </form>
                )}
                </div>
                </Popup>
              </li>
            );
          })}
        </ul>
      )}
      </div>
      </ViewTransition>
    </>
  );
}
