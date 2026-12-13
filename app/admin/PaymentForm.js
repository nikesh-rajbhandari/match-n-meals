'use client';
import { useState } from 'react';
import { rs } from '@/lib/config';
import { parseDiscount } from '@/lib/money';

// Record Payment popup body, read like a bill: total, discount (NPR / %), what's already paid, total payable.
// Staff confirm once the customer has paid; the server re-works the payable amount and refuses if it differs from `expect`.
// total = court + water; the discount comes off the court price only, never packages (pkg: part of court).
export default function PaymentForm({ action, back, bookingRef, total, court, pkg = 0, water, bottles, paid, discount, pct }) {
  const [d, setD] = useState(discount);
  const [isPct, setPct] = useState(pct);
  const base = court - pkg; // court-only time, the part a discount can come off
  const { amount: off = 0, error } = parseDiscount(base ? d : '', base, isPct);
  const payable = total - off - paid;
  const id = `pay-f-${bookingRef}`;
  return (
    <form action={action} autoComplete="off">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="ref" value={bookingRef} />
      <input type="hidden" name="expect" value={payable} />

      <div className="bill">
        <dl>
          {pkg > 0 && <><dt>Package</dt><dd>{rs(pkg)}</dd></>}
          {(bottles > 0 || pkg > 0) && base > 0 && <><dt>Court</dt><dd>{rs(base)}</dd></>}
          {bottles > 0 && <><dt>Water × {bottles}</dt><dd>{rs(water)}</dd></>}
          <dt>Total</dt><dd>{rs(total)}</dd>
        </dl>
        {base > 0 ? <>
        <label htmlFor={`${id}-d`}>Discount <span className="muted">(optional{(bottles > 0 || pkg > 0) && ', court only'})</span></label>
        <div className="disc-row">
          <input id={`${id}-d`} name="discount" inputMode="decimal" placeholder={isPct ? 'e.g. 10…' : 'e.g. 200…'} value={d}
            onChange={(e) => setD(e.target.value)} aria-invalid={!!error} aria-describedby={`${id}-sum`} />
          <div className="seg" role="radiogroup" aria-label="Discount in">
            <label><input type="radio" name="unit" value="npr" checked={!isPct} onChange={() => setPct(false)} />NPR</label>
            <label><input type="radio" name="unit" value="pct" checked={isPct} onChange={() => setPct(true)} />%</label>
          </div>
        </div>
        </> : <p className="muted">Packages aren’t discounted.</p>}
        {error && <p className="err" role="alert">{error}</p>}
        <dl id={`${id}-sum`} aria-live="polite">
          {off > 0 && <><dt>Discount</dt><dd>−{rs(off)}</dd></>}
          {paid !== 0 && <><dt>Paid already</dt><dd>−{rs(paid)}</dd></>}
          <dt className="payable">Total payable</dt><dd className="payable">{error ? '–' : rs(Math.max(0, payable))}</dd>
        </dl>
        {!error && payable < 0 && <p className="err">That’s {rs(-payable)} more than what’s left to pay.</p>}
      </div>

      <p className="label" id={`${id}-m`}>Paid By</p>
      <div className="seg" role="radiogroup" aria-labelledby={`${id}-m`}>
        <label><input type="radio" name="method" value="cash" defaultChecked />Cash</label>
        <label><input type="radio" name="method" value="qr" />QR</label>
      </div>
      <label htmlFor={`${id}-n`}>Note <span className="muted">(optional)</span></label>
      <input id={`${id}-n`} name="note" maxLength={200} placeholder="e.g. regular customer…" />

      <button className="btn big" disabled={!!error || payable <= 0}>Confirm Payment</button>
    </form>
  );
}
