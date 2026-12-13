'use client';
import { useEffect, useState } from 'react';
import { hours } from '@/lib/config';
import { parseDiscount } from '@/lib/money';
import SubmitButton from './SubmitButton';
import PackagePicker from './PackagePicker';
import TimePicker from './TimePicker';

// Edit popup for a whole booking (one code): name, phone, date, hours and the bill's discount. Offers only hours on that
// court that are free (or already this booking's) and haven't started, read from /api/bookings. The server re-checks
// everything (editBooking in booking-actions.js). own = the booking's hours on `date`; discount / pct = the bill's
// current discount, prefilled (it comes off court-only hours, never packages). pkg = the booking's package id ('' = Court
// only); packages = those on sale, plus the booking's own; rate = the court's hourly price. ownRates = {hour: booked price}
// of its court-only hours; otherBase = the rest of its bill's court-only total: what a discount can come off.
export default function EditForm({ action, back, bookingRef, name, phone, court, date, own, t, now, discount, pct, pkg: pkg0 = '', packages = [], rate, ownRates = {}, otherBase = 0 }) {
  const [pkg, setPkg] = useState(pkg0);
  const [day, setDay] = useState(date);
  const [picked, setPicked] = useState(own);
  const [busy, setBusy] = useState(null); // others' booked / blocked hours on `day`; null while loading, 'err' if it failed
  const [tries, setTries] = useState(0); // Retry bumps it to fetch again
  const [isPct, setPct] = useState(pct);
  const [disc, setDisc] = useState(discount);
  useEffect(() => {
    if (!day) return;
    let live = true;
    setBusy(null);
    fetch(`/api/bookings?${new URLSearchParams({ court, date: day })}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (!live) return;
        const mine = day === date ? own : [];
        const taken = [...d.taken, ...d.held, ...d.closed].filter((h) => !mine.includes(h));
        setBusy(taken);
        setPicked((p) => p.filter((h) => !taken.includes(h))); // keep the hours still free on the new day
      }, () => live && setBusy('err'));
    return () => { live = false; };
  }, [court, day, tries]);

  const mineHere = (h) => day === date && own.includes(h); // its own hours stay offered, even once started
  const started = (h) => day < t || (day === t && h < now);
  const open = Array.isArray(busy) ? hours().filter((h) => !busy.includes(h) && (mineHere(h) || !started(h))) : [];
  const toggle = (h) => setPicked((p) => (p.includes(h) ? p.filter((x) => x !== h) : [...p, h].sort((a, b) => a - b)));
  // court-only hours after the edit (the package takes the first hour), each at its booked price or today's
  const courtHours = pkg ? picked.slice(1) : picked;
  const base = otherBase + courtHours.reduce((s, h) => s + ((day === date && ownRates[h]) || rate || 0), 0);
  const { error: discErr } = parseDiscount(disc, base, isPct);
  const note = !day ? 'Pick a date.' : busy === null ? 'Checking free hours…'
    : busy === 'err' ? 'Couldn’t load free hours. Check the connection and retry.' : !open.length ? 'No free hours on this day.' : null;

  return (
    <form action={action} className="form" autoComplete="off">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="ref" value={bookingRef} />
      <label>Name<input name="name" required maxLength={100} defaultValue={name} /></label>
      <label>Phone<input name="phone" type="tel" inputMode="tel" required maxLength={20} defaultValue={phone} /></label>
      <label>Date<input type="date" name="date" required value={day} onChange={(e) => setDay(e.target.value)} /></label>
      <TimePicker options={open} picked={picked} onToggle={toggle} note={note && <>
        {note}
        {busy === 'err' && <button type="button" className="btn ghost small" onClick={() => setTries((n) => n + 1)}>Retry</button>}
      </>} />
      <PackagePicker packages={packages} rate={rate} value={pkg} onChange={setPkg} />
      <label htmlFor={`ed-${bookingRef}-d`}>Discount <span className="muted">(optional · court hours only)</span></label>
      <div className="disc-row">
        <input id={`ed-${bookingRef}-d`} name="discount" inputMode="decimal" placeholder={isPct ? 'e.g. 10…' : 'e.g. 200…'} value={disc}
          onChange={(e) => setDisc(e.target.value)} aria-invalid={!!discErr} aria-describedby={discErr ? `ed-${bookingRef}-e` : undefined} />
        <div className="seg" role="radiogroup" aria-label="Discount in">
          <label><input type="radio" name="unit" value="npr" checked={!isPct} onChange={() => setPct(false)} />NPR</label>
          <label><input type="radio" name="unit" value="pct" checked={isPct} onChange={() => setPct(true)} />%</label>
        </div>
      </div>
      {discErr && <p className="err" id={`ed-${bookingRef}-e`} role="alert">{discErr}</p>}
      <SubmitButton className="btn big" disabled={!picked.length || !Array.isArray(busy) || !!discErr} pendingLabel="Saving…">
        {picked.length ? `Save Changes (${picked.length} ${picked.length === 1 ? 'hour' : 'hours'})` : 'Pick an hour'}
      </SubmitButton>
    </form>
  );
}
