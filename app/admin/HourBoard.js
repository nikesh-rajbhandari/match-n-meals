'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, ViewTransition } from 'react';
import { fmtHour, span, rs } from '@/lib/config';
import { parseDiscount } from '@/lib/money';
import SubmitButton from './SubmitButton';
import PackagePicker from './PackagePicker';
import { SLIDE } from './slide';
import TimePicker from './TimePicker';
import { recall, remember } from './memory';

const hourSpan = (h) => span(h, h + 1); // 13 -> "1 - 2 PM"

// The hour grid and the add-booking form share one selection, so they can't drift apart:
// free hours toggle (grid or chips), booked hours link to their details (rendered by the server as `detail`).
// Both open in popups: the form on the first hour picked (closing it clears the picks), a booking's details when its
// hour is in the URL (closing them drops the hour from the URL).
// packages = combo packages on sale ({ id, name, food, price }); rate = the court's price per hour (null if not set).
export default function HourBoard({ children, slots, query, selected, detail, addAction, back, courtLabel, court, date, canBlock, packages = [], rate }) {
  const [picked, setPicked] = useState(() => (selected !== null && !detail ? [selected] : []));
  const [mode, setMode] = useState('book'); // book = walk-in / phone booking; block = maintenance, events (not bookable)
  const block = mode === 'block';
  // Package: Court only ('') or a combo package, which goes on the first hour picked; the other hours are court only
  const [pkgId, setPkgId] = useState('');
  const pkg = !block && packages.find((k) => String(k.id) === pkgId);
  const sheet = useRef(null); // the add-booking popup (native <dialog>: Esc, focus trap, backdrop)
  // this device's push endpoint, so the "new booking" push skips the admin who made it
  const [push, setPush] = useState('');
  useEffect(() => {
    navigator.serviceWorker?.getRegistration('/admin')
      .then((reg) => reg?.pushManager?.getSubscription())
      .then((sub) => setPush(sub?.endpoint ?? '')).catch(() => {});
  }, []);

  // A booking half-typed when the app was closed (a call came in, iOS dropped the app) comes back on the same court and day.
  const [draft, setDraft] = useState(null);
  useEffect(() => { // on mount and on each new day (the board stays mounted across days)
    setDraft(null);
    const d = recall('draft');
    if (d?.court !== court || d.date !== date || selected !== null) return;
    const free = new Set(slots.filter((s) => s.state === 'free').map((s) => s.h));
    if (!d.hours.some((h) => free.has(h))) return;
    setDraft(d);
    setPicked(d.hours.filter((h) => free.has(h)));
  }, [date]);
  const saveDraft = (e) => {
    if (block) return;
    const f = new FormData(e.currentTarget), name = f.get('name'), phone = f.get('phone');
    remember('draft', name || phone ? { court, date, hours: f.getAll('hours').map(Number), name, phone } : null);
  };

  const toggle = (h) => {
    const next = picked.includes(h) ? picked.filter((x) => x !== h) : [...picked, h].sort((a, b) => a - b);
    setPicked(next);
    if (!next.length) remember('draft', null); // closed the form on purpose
  };
  // open the popup while hours are picked (a tap, ?hour= or a restored draft), close it when none are
  const isOpen = picked.length > 0;
  useEffect(() => {
    const d = sheet.current;
    if (isOpen && !d.open) { // touch screens: the title takes focus, so the keyboard waits for a tap on a field (see Popup.js)
      d.querySelector('#book-title').autofocus = matchMedia('(pointer: coarse)').matches;
      d.showModal();
    }
    if (!isOpen && d.open) d.close();
  }, [isOpen]);
  const closed = () => { setPicked([]); setPkgId(''); setDisc(''); remember('draft', null); };
  const router = useRouter();
  const info = useRef(null); // the booked hour's details popup
  const showDetail = !!detail && !picked.length;
  useEffect(() => {
    const d = info.current;
    if (showDetail && !d.open) d.showModal();
    if (!showDetail && d.open) d.close();
  }, [showDetail]);

  const past = new Set(slots.filter((s) => s.past).map((s) => s.h));
  // chips: every free upcoming hour, plus past hours the admin clicked on the left (record-keeping)
  const chips = slots.filter((s) => s.state === 'free' && (!s.past || picked.includes(s.h)));
  const recording = picked.some((h) => past.has(h));
  const courtHours = picked.length - (pkg ? 1 : 0);
  const base = courtHours * (rate ?? 0); // court-only time: the part a discount can come off, never the package
  const [disc, setDisc] = useState(''), [discPct, setDiscPct] = useState(false);
  const { amount: off = 0, error: discErr } = parseDiscount(base ? disc : '', base, discPct);
  const total = (pkg ? pkg.price : 0) + base - off;

  return (
    <>
      <div className="schedule-main">
      {children /* court toggle, day strip, legend: server-rendered */}
      {/* another day's hours slide in from the side the date moved to (DayPicker's link types) */}
      <ViewTransition key={date} {...SLIDE} default="none">
      <nav className="slots admin-slots" aria-label="Hours">
        {slots.map(({ h, state, name, code, alt, past: isPast }) => state === 'free' ? (
          <button key={h} type="button" className={`slot free${isPast ? ' past' : ''}`} aria-pressed={picked.includes(h)} onClick={() => toggle(h)}>
            <span className="slot-time">{fmtHour(h)}</span>
            <small className="clip">{isPast ? 'Past' : 'Free'}</small>
          </button>
        ) : (
          <Link key={h} href={`/admin?${query}&hour=${h}`} scroll={false} className={`slot ${state}${alt ? ' alt' : ''}`}
            aria-current={showDetail && selected === h ? 'true' : undefined}>
            <span className="slot-time">{fmtHour(h)}</span>
            <small className="clip">{name}</small>
            <small className="slot-code" translate="no">{code}</small>
          </Link>
        ))}
      </nav>
      </ViewTransition>
      </div>

      {/* a booked hour's details (server-rendered); closing goes back to the plain day, without the hour */}
      <dialog ref={info} className="popup book-pop" aria-label="Booking details"
        onClose={(e) => e.target === e.currentTarget && showDetail && router.replace(back, { scroll: false })}
        onClick={(e) => e.target === info.current && info.current.close()}>
        {showDetail && <div className="popup-body admin-pop slot-info">
          {detail}
          <form method="dialog"><button className="btn ghost">Close</button></form>
        </div>}
      </dialog>

      <dialog ref={sheet} className="popup book-pop" aria-labelledby="book-title" onClose={(e) => e.target === e.currentTarget && closed()}
        onClick={(e) => e.target === sheet.current && sheet.current.close()}>
        {isOpen && <div className="popup-body admin-pop">
          <h2 id="book-title" tabIndex={-1}>{block ? `Block ${courtLabel}` : `${recording ? 'Record' : 'Book'} ${courtLabel}`}</h2>
          <p>{new Date(`${date}T00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</p>
          <form action={addAction} className="form" autoComplete="off" onInput={saveDraft} onSubmit={() => remember('draft', null)}>
            {canBlock && ( // owners only
              <div className="seg" role="radiogroup" aria-label="Add">
                <label><input type="radio" name="mode" value="book" checked={!block} onChange={() => setMode('book')} />Booking</label>
                <label><input type="radio" name="mode" value="block" checked={block} onChange={() => setMode('block')} />Block</label>
              </div>
            )}
            {block && <p className="muted">For maintenance or events. Customers see these hours as Closed.</p>}
            {!block && recording && <p className="muted">Some of these hours have passed. Saving records them for your books.</p>}
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="court" value={court} />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="push" value={push} />
            {block ? (
              <label>Reason<input key="reason" name="name" required maxLength={100} autoComplete="off" placeholder="e.g. Maintenance…" /></label>
            ) : <>
              <label>Name<input key="name" name="name" required maxLength={100} autoComplete="off" placeholder="Customer name…" defaultValue={draft?.name} /></label>
              <label>Phone<input name="phone" type="tel" inputMode="tel" required maxLength={20} autoComplete="off" placeholder="98XXXXXXXX…" defaultValue={draft?.phone} /></label>
            </>}
            <TimePicker options={chips.map((c) => c.h)} picked={picked} onToggle={toggle}
              note={!chips.length && 'No free hours left on this day.'} />
            {!block && <PackagePicker packages={packages} rate={rate} value={pkgId} onChange={setPkgId} />}
            {!block && base > 0 && <>
              <label htmlFor="b-disc">Discount <span className="muted">(optional · court hours only)</span></label>
              <div className="disc-row">
                <input id="b-disc" name="discount" inputMode="decimal" placeholder={discPct ? 'e.g. 10…' : 'e.g. 200…'} value={disc}
                  onChange={(e) => setDisc(e.target.value)} aria-invalid={!!discErr} aria-describedby="b-sum" />
                <div className="seg" role="radiogroup" aria-label="Discount in">
                  <label><input type="radio" name="unit" value="npr" checked={!discPct} onChange={() => setDiscPct(false)} />NPR</label>
                  <label><input type="radio" name="unit" value="pct" checked={discPct} onChange={() => setDiscPct(true)} />%</label>
                </div>
              </div>
              {discErr && <p className="err" role="alert">{discErr}</p>}
            </>}
            {!block && picked.length > 0 && (
              <div className="pkg-sum" id="b-sum" aria-live="polite">
                {pkg && <div><span>{pkg.name} <small className="muted">({hourSpan(picked[0])})</small></span><b>{rs(pkg.price)}</b></div>}
                {courtHours > 0 && <div><span>Court · {courtHours} {courtHours === 1 ? 'hour' : 'hours'}{rate ? ` × ${rs(rate)}` : ''}</span><b>{rate ? rs(courtHours * rate) : '–'}</b></div>}
                {off > 0 && <div><span>Discount{discPct ? ` (${disc.replace(/[%\s]/g, '')}%)` : ''}</span><b>−{rs(off)}</b></div>}
                <div><b>Total</b><b>{rs(total)}</b></div>
                {pkg && !courtHours && <small className="muted">Packages aren’t discounted.</small>}
              </div>
            )}
            <SubmitButton className="btn big" disabled={!picked.length || (!block && !!discErr)} pendingLabel="Saving…">
              {!picked.length ? 'Pick an hour first'
                : `${block ? 'Block' : 'Add Booking'} (${picked.length} ${picked.length === 1 ? 'hour' : 'hours'})`}
            </SubmitButton>
          </form>
          <form method="dialog"><button className="btn ghost">Cancel</button></form>
        </div>}
      </dialog>
    </>
  );
}
