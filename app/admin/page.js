import Link from 'next/link';
import { ViewTransition } from 'react';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { COURTS, hours, fmtHour, span, rs, spans, bookingRef, waLink, waNumber } from '@/lib/config';
import { today, hourNow, isDate, shortDay, stampFmt, weekOf } from '@/lib/dates';
import { STATE } from '@/lib/money';
import { getPrices, getPackages } from '@/lib/prices';
import { cancel, editBooking, addBooking, water, unblock } from './booking-actions';
import { addPayment } from './payment-actions';
import WaterCounter from './WaterCounter';
import Icon from '@/app/Icon';
import { isAdmin, logIn, endSession, billsOn, billKey } from '@/lib/admin';
import Payments from './Payments';
import DayPicker from './DayPicker';
import ConfirmButton from './ConfirmButton';
import Notifications from './Notifications';
import Notice from './Notice';
import HourBoard from './HourBoard';
import Popup from './Popup';
import EditForm from './EditForm';
import Refresher from './Refresher';
import PasswordInput from './PasswordInput';
import Staff from './Staff';
import History from './History';
import SubmitButton from './SubmitButton';
import Tabs from './Tabs';
import Forget from './Forget';

export const dynamic = 'force-dynamic';

// Installable as its own app (home screen, standalone window); the manifest's scope is /admin only.
export const metadata = {
  title: 'Admin | Match & Meals',
  manifest: '/admin.webmanifest',
  icons: { apple: '/icons/apple-touch.png' },
  appleWebApp: { capable: true, title: 'M&M Admin', statusBarStyle: 'default' },
};

const fail = (msg) => redirect(`/admin?${new URLSearchParams({ bad: msg })}`);

async function login(form) {
  'use server';
  const error = await logIn(form.get('username'), form.get('password'));
  if (error) fail(error);
  revalidatePath('/admin');
  redirect('/admin');
}

async function logout() {
  'use server';
  await endSession();
  revalidatePath('/admin');
}

// "12 min ago" / "3 h ago" / "2 d ago"
const ageHours = (b) => (Date.now() - new Date(b.created_at)) / 36e5;
const ago = (b) => {
  const m = Math.max(1, Math.round(ageHours(b) * 60));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

// One-tap WhatsApp confirmation to the customer from the admin app (it runs on the admin's phone, where WhatsApp is).
// `due` = the whole bill's balance (all its hours and water, minus discount and payments); when = the booking's hours,
// "5 - 7 PM"; pkg = its package, if any.
const waCustomer = (b, when, due, pkg) => waLink(waNumber(b.phone),
  `Hi ${b.name}, your booking ${bookingRef(b.ref ?? b.id)} at Match & Meals is confirmed: ${COURTS[b.court]}, ${shortDay(b.day)}, ${when}${pkg ? ` with the ${pkg.name}${pkg.food ? ` (${pkg.food})` : ''}` : ''}. `
  + `${due > 0 ? `Please pay ${rs(due)} at the counter.` : 'It’s fully paid.'} See you!`);

// A tab's content. Switching tabs (the tab bar's links carry the 'tab' type) crossfades it; nothing else animates it:
// not the 30 s refresh, not the redirect after a save.
const TabBody = ({ children }) => (
  <ViewTransition enter={{ tab: 'fade-in', default: 'none' }} exit={{ tab: 'fade-out', default: 'none' }} default="none">
    <div>{children}</div>
  </ViewTransition>
);

export default async function Admin({ searchParams }) {
  const q = await searchParams;
  // view state lives in the URL: ?court=&date=&hour=
  const t = today();
  const court = COURTS[q.court] ? q.court : 'pickleball';
  const date = isDate(q.date) ? q.date : t;
  const hour = hours().includes(Number(q.hour)) ? Number(q.hour) : null;
  const href = (o) => `/admin?${new URLSearchParams({ court, date, ...o })}`;
  const here = href(hour === null ? {} : { hour });
  // In Progress: approved bookings with an hour on court right now, each with all its hours today and its bill's balance.
  // Bills for today and the shown day load alongside (billsOn), so the page waits on the database once, plus History.
  const load = () => Promise.all([
    sql`select coalesce(ref, id) as ref, court, min(name) as name, min(phone) as phone, array_agg(hour order by hour) as hours,
          array_agg(package_id) filter (where package_id is not null) as pkgs
        from bookings where status = 'approved' and date = ${t} group by coalesce(ref, id), court
        having ${hourNow()} = any(array_agg(hour)) order by court`,
    sql`select *, date::text as day from bookings where court = ${court} and date = ${date} order by hour, changed_at`,
    billsOn([...new Set([t, date])]),
    getPrices(),
    getPackages(),
  ]);
  // the Bookings tab starts loading beside the login check, not after it (one database round trip less per load and
  // refresh); nothing it loads is shown unless the check passes. The other tabs load in their own components.
  // (no login cookie at all: the login page, nothing to load)
  const early = !['staff', 'payments'].includes(q.tab) && (await cookies()).has('admin') ? load() : null;
  early?.catch(() => {}); // logged out: it's never awaited
  const me = await isAdmin();
  if (!me) {
    const err = q.bad ? { 'aria-describedby': 'login-err' } : {};
    return (
      <section className="section login">
        <Forget />
        <div className="panel">
          <h1 translate="no">Match <span>&amp;</span> Meals</h1>
          <form action={login} className="form">
            <label htmlFor="username">Username</label>
            <input id="username" name="username" required autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} {...err} />
            <label htmlFor="password">Password</label>
            <PasswordInput id="password" name="password" required autoComplete="current-password" {...err} />
            {q.bad && <p className="err" id="login-err" role="alert">{q.bad}</p>}
            <SubmitButton className="btn big" pendingLabel="Logging In…">Log In</SubmitButton>
            <p className="muted hint">Forgot your password? Ask an owner to reset it from the Staff tab.</p>
          </form>
        </div>
      </section>
    );
  }

  // data-snap (render time) marks a logged-in admin page: the service worker saves only those for instant launches,
  // and Refresher compares `at` with the clock to tell a saved screen from fresh data
  const at = Date.now();
  const head = (tab) => (
    <>
      <div className="admin-head" data-snap={at}>
        <div className="who">
          <h1 translate="no">Match <span>&amp;</span> Meals</h1>
          <small className="muted clip">Logged in as {me.name}</small>
        </div>
        <Refresher at={at} />
      </div>
      <Tabs tab={tab} owner={me.role === 'owner'} menu={<>
        <Notifications />
        <form action={logout}>
          <button className="menu-item danger"><Icon name="logout" /><span>Log Out<small>{me.name}</small></span></button>
        </form>
      </>} />
      {(q.msg || q.err) && <Notice key={q.msg || q.err} text={q.msg || q.err} error={!!q.err} />}
    </>
  );
  if (q.tab === 'staff' && me.role === 'owner') return <section className="section admin">{head('staff')}<TabBody key="staff"><Staff me={me} open={q.open} /></TabBody></section>;
  if (q.tab === 'payments') return <section className="section admin">{head('payments')}<TabBody key="payments"><Payments q={q} owner={me.role === 'owner'} /></TabBody></section>;

  const [cards, all, bills, prices, packages] = await (early ?? load()); // early: null when a staff member followed a Settings link


  const pk = Object.fromEntries(packages.map((k) => [k.id, k])); // every package, for bookings made with one now off sale
  const playing = cards.map((b) => ({ ...b, money: bills[billKey({ ...b, day: t })] ?? null }));
  const GONE = { cancelled: 'Cancelled', rejected: 'Rejected', no_show: 'No-show', unblocked: 'Unblocked' }; // kept for the record, slot is free
  const gone = all.filter((b) => GONE[b.status]);
  const day = all.filter((b) => ['approved', 'blocked'].includes(b.status));
  const byHour = Object.fromEntries(day.map((b) => [b.hour, b]));
  const sel = hour === null ? null : byHour[hour] ?? null;
  const money = sel?.status === 'approved' ? bills[billKey(sel)] ?? null : null;
  const selRef = sel && (sel.ref ?? sel.id);
  const selHours = sel ? day.filter((b) => (b.ref ?? b.id) === selRef).map((b) => b.hour).sort((a, b) => a - b) : []; // the whole booking today
  // this booking's court-only hours (not the package) at their booked price, and the rest of its bill's: Edit checks the
  // discount against them as it's typed (the server checks again)
  const ownRates = Object.fromEntries(day.filter((b) => (b.ref ?? b.id) === selRef && b.status === 'approved' && !b.package_id).map((b) => [b.hour, b.rate]));
  const selPkg = sel && day.find((b) => (b.ref ?? b.id) === selRef && b.package_id)?.package_id; // the booking's package, if any
  const discPct = money?.entries.find((e) => e.kind === 'discount')?.note?.match(/^([\d.]+)%/)?.[1]; // "10%" discounts, see recordPayment
  const owner = me.role === 'owner'; // owners also see each booking's History, and can block / unblock hours
  const history = sel && owner ? await sql`select * from activity where ref = any(${money?.refs ?? [sel.ref ?? sel.id]}::int[]) order by at, id` : [];
  const { days } = weekOf(t, date);
  const nowHour = date === t ? hourNow() : date < t ? 99 : -1; // hours before this have already started
  // each booking shows its code; every other booking of the day gets a stripe, so the same customer's back-to-back bookings
  // don't read as one
  const order = [...new Set(day.toSorted((a, b) => a.hour - b.hour).map((b) => b.ref ?? b.id))];
  const slots = hours().map((h) => {
    const b = byHour[h], ref = b && (b.ref ?? b.id);
    return { h, state: b?.status ?? 'free', name: b?.name ?? null, code: b && b.status !== 'blocked' ? bookingRef(ref) : null, alt: !!b && order.indexOf(ref) % 2 === 1, past: h < nowHour };
  });

  const Back = () => <input type="hidden" name="back" value={here} />;

  return (
    <section className="section admin">
      {head('bookings')}
      <TabBody key="bookings">

      <h2 className="admin-h">In Progress {playing.length > 0 && <b className="count">{playing.length}</b>}</h2>
      {playing.length === 0 ? (
        <p className="empty">No games on court right now.</p>
      ) : (
        <ul className="requests">
          {playing.map((b) => (
            <li key={b.ref} className="request">
              <Link href={`/admin?${new URLSearchParams({ court: b.court, date: t, hour: hourNow() })}#detail`} className="request-when">
                <strong>{spans(b.hours)}</strong>
                <span><Icon name={b.court} /> {COURTS[b.court]} · <b translate="no">{bookingRef(b.ref)}</b></span>
              </Link>
              <div className="request-who">
                <strong className="clip">{b.name}</strong>
                <span className="request-contact"><a href={`tel:${b.phone}`}>{b.phone}</a></span>
                {b.pkgs?.map((id, i) => <small key={i} className="pkg-food"><b>{pk[id]?.name}</b>{pk[id]?.food && `: ${pk[id].food}`}</small>)}
                {b.money && <small className="age">
                  <Link href={`/admin?${new URLSearchParams({ tab: 'payments', date: t, show: 'all', open: b.money.ref })}#pay-${b.money.ref}`}>{STATE[b.money.state]}</Link>
                  {b.money.due > 0 && ` · due ${rs(b.money.due)}`}
                </small>}
              </div>
              {b.money && (
                <WaterCounter action={water} back={here} bookingRef={b.ref} count={b.money.bottles} name={b.name} />
              )}
            </li>
          ))}
        </ul>
      )}

      <h2 className="admin-h">Schedule</h2>
      <div className="panel schedule">
        <HourBoard key={`${court}-${hour}`} /* not the date: a new day keeps the board, so its hours can slide in */ slots={slots} query={new URLSearchParams({ court, date }).toString()}
          selected={hour} back={href({})} addAction={addBooking} canBlock={owner} courtLabel={COURTS[court]} court={court} date={date}
          packages={packages.filter((k) => k.on_sale).map(({ id, name, food, price }) => ({ id, name, food, price }))} rate={prices[court] ?? null}
          detail={sel?.status === 'blocked' ? (
            <>
              <p className="label">{span(hour, hour + 1)} <span className="status blocked">Blocked</span></p>
              <h3 className="clip">{sel.name}</h3>
              <dl>
                <dt>Blocked</dt><dd>{stampFmt.format(new Date(sel.created_at))} <span className="muted">by {sel.created_by}</span></dd>
              </dl>
              <p className="muted">Customers see this hour as Closed.{!owner && ' Ask an owner to unblock it.'}</p>
              <History entries={history} />
              {owner && (
                <form action={unblock} className="actions">
                  <Back /><input type="hidden" name="id" value={sel.id} />
                  <ConfirmButton className="btn ghost" message={`Unblock ${sel.name} on ${shortDay(sel.day)}? Every hour blocked with it opens for booking again.`}>Unblock</ConfirmButton>
                </form>
              )}
            </>
          ) : sel && (
            <>
              <p className="label">{spans(selHours)} <span className="status approved">Booked</span></p>
              <h3 className="clip">{sel.name}</h3>
              <dl>
                <dt>Phone</dt><dd><a href={`tel:${sel.phone}`}>{sel.phone}</a></dd>
                <dt>Code</dt><dd translate="no">{bookingRef(sel.ref ?? sel.id)}</dd>
                {sel.package_id && <><dt>Package</dt><dd>{pk[sel.package_id]?.name} · {rs(sel.rate)}{pk[sel.package_id]?.food && <span className="muted"> · {pk[sel.package_id].food}</span>}</dd></>}
                {money && <><dt>Payment</dt><dd>
                  <Link href={`/admin?${new URLSearchParams({ tab: 'payments', date: sel.day, show: 'all', open: money.ref })}#pay-${money.ref}`}>{STATE[money.state]}</Link>
                  {money.paid > 0 && <span className="muted"> · paid {rs(money.paid)}</span>}
                  {money.due > 0 && <span className="muted"> · due {rs(money.due)}</span>}
                </dd></>}
                <dt>{sel.created_by ? 'Booked' : 'Requested'}</dt>
                <dd>{stampFmt.format(new Date(sel.created_at))} <span className="muted">({ago(sel)}) {sel.created_by ? `by ${sel.created_by}` : 'on the website'}</span></dd>
                {sel.approved_by && <><dt>Approved</dt><dd>{stampFmt.format(new Date(sel.approved_at))} <span className="muted">by {sel.approved_by}</span></dd></>}
                {sel.changed_by && <><dt>Last changed</dt><dd>{stampFmt.format(new Date(sel.changed_at))} <span className="muted">by {sel.changed_by}</span></dd></>}
              </dl>
              <History entries={history} />
              <div className="actions">
                <Popup className="btn ghost" label={<><Icon name="edit" /> Edit</>} title="Edit Booking" guard>
                  <p>{sel.name} · <b translate="no">{bookingRef(selRef)}</b></p>
                  <EditForm action={editBooking} back={here} bookingRef={selRef} name={sel.name} phone={sel.phone} court={court} date={date}
                    own={selHours} t={t} now={hourNow()} pkg={String(selPkg ?? '')} rate={prices[court] ?? null}
                    packages={packages.filter((k) => k.on_sale || k.id === selPkg).map(({ id, name, food, price }) => ({ id, name, food, price }))}
                    discount={discPct ?? (money?.discount ? String(money.discount) : '')} pct={!!discPct}
                    ownRates={ownRates} otherBase={(money?.base ?? 0) - Object.values(ownRates).reduce((s, r) => s + r, 0)} />
                </Popup>
                <form action={cancel}>
                  <Back /><input type="hidden" name="id" value={sel.id} />
                  <ConfirmButton className="btn ghost danger"
                    message={`Cancel ${sel.name}’s ${fmtHour(sel.hour)} booking on ${shortDay(sel.day)}? This frees the slot. It stays listed below the schedule.`}>
                    <Icon name="cancel" /> Cancel
                  </ConfirmButton>
                </form>
              </div>
              {money?.due > 0 && (
                <Popup className="btn wa-btn" label={money.paid > 0 ? 'Add Payment' : 'Payment'} title="Payment">
                  <p>{sel.name} · <b translate="no">{bookingRef(money.ref)}</b></p>
                  {/* read like the bill on the Payments tab: what it's made of, then what's off it and what's left */}
                  <div className="bill">
                    <dl>
                      {money.pkg > 0 && <><dt>{pk[selPkg]?.name ?? 'Package'}</dt><dd>{rs(money.pkg)}</dd></>}
                      {(money.bottles > 0 || money.pkg > 0) && money.base > 0 && <><dt>Court</dt><dd>{rs(money.base)}</dd></>}
                      {money.bottles > 0 && <><dt>Water × {money.bottles}</dt><dd>{rs(money.water)}</dd></>}
                      <dt>Total</dt><dd>{rs(money.total)}</dd>
                    </dl>
                    <dl>
                      {money.discount > 0 && <><dt>Discount{discPct && ` (${discPct}%)`}</dt><dd>−{rs(money.discount)}</dd></>}
                      {money.paid !== 0 && <><dt>Paid so far</dt><dd>−{rs(money.paid)}</dd></>}
                      <dt className="payable">Still due</dt><dd className="payable">{rs(money.due)}</dd>
                    </dl>
                  </div>
                  {/* any amount up to what's due: a deposit now, the rest later */}
                  <form action={addPayment} className="form" autoComplete="off">
                    <Back /><input type="hidden" name="ref" value={money.ref} /><input type="hidden" name="expect" value={money.due} />
                    <label>Amount (Rs)<input name="amount" required inputMode="numeric" defaultValue={money.due} /></label>
                    <p className="label" id={`pm-${money.ref}`}>Paid By</p>
                    <div className="seg" role="radiogroup" aria-labelledby={`pm-${money.ref}`}>
                      <label><input type="radio" name="method" value="cash" defaultChecked />Cash</label>
                      <label><input type="radio" name="method" value="qr" />QR</label>
                    </div>
                    <label>Note <span className="muted">(optional)</span><input name="note" maxLength={200} placeholder="e.g. deposit…" /></label>
                    <SubmitButton className="btn big" pendingLabel="Saving…">Record Payment</SubmitButton>
                  </form>
                </Popup>
              )}
              <a href={waCustomer(sel, spans(selHours), money?.due, pk[day.find((b) => (b.ref ?? b.id) === selRef && b.package_id)?.package_id])} target="_blank" rel="noopener" className="btn ghost wa-btn">
                Send Confirmation on WhatsApp
              </a>
            </>
          )}>
          <nav className="seg" aria-label="Court">
            {Object.entries(COURTS).map(([k, label]) => (
              <Link key={k} href={`/admin?${new URLSearchParams({ court: k, date })}`} aria-current={court === k ? 'page' : undefined}>
                <Icon name={k} /> {label}
              </Link>
            ))}
          </nav>

          <DayPicker date={date} t={t} days={days} link={(d) => href({ date: d })} keep={{ court }} />

          <ul className="legend" aria-label="Legend">
            <li><span className="swatch free" /> Free</li>
            <li><span className="swatch approved" /> Booked</li>
            <li><span className="swatch blocked" /> Blocked</li>
          </ul>
        </HourBoard>
      </div>

      {gone.length > 0 && (
        <>
          <h2 className="admin-h">Cancelled &amp; No-shows <small className="muted">{COURTS[court]}, {shortDay(date)}</small></h2>
          <ul className="gone">
            {gone.map((b) => (
              <li key={b.id}>
                <strong>{fmtHour(b.hour)}</strong>
                <span className="clip">{b.name}{b.phone && <> · <a href={`tel:${b.phone}`}>{b.phone}</a> · <b translate="no">{bookingRef(b.ref ?? b.id)}</b></>}</span>
                <small className="muted">
                  {GONE[b.status]}{b.changed_by && ` by ${b.changed_by}`}
                  {b.changed_at && `, ${stampFmt.format(new Date(b.changed_at))}`}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
      </TabBody>
    </section>
  );
}
