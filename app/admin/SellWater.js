'use client';
import { useState } from 'react';
import { rs } from '@/lib/config';
import Popup from './Popup';
import SubmitButton from './SubmitButton';

// Sell Water popup: bottles for someone with no booking, paid on the spot (sellWater in payment-actions.js).
// `expect` is the total shown, so a price changed meanwhile is refused instead of charged differently.
export default function SellWater({ action, back, price }) {
  const [n, setN] = useState(1);
  const qty = Math.min(50, Math.max(1, Math.floor(Number(n)) || 1));
  return (
    <Popup className="btn small" label="Sell Water" title="Sell Water">
      {!price ? <p>Set the water price on the Settings tab first.</p> : (
        <form action={action} className="form sell-water" autoComplete="off">
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="expect" value={qty * price} />
          <label htmlFor="sw-qty">Bottles <span className="muted">· {rs(price)} each</span></label>
          <div className="water">
            <button type="button" className="icon-btn" aria-label="One bottle fewer" disabled={qty <= 1} onClick={() => setN(qty - 1)}>−</button>
            <input id="sw-qty" name="qty" type="number" inputMode="numeric" min={1} max={50} required value={n}
              onChange={(e) => setN(e.target.value)} />
            <button type="button" className="icon-btn" aria-label="One bottle more" disabled={qty >= 50} onClick={() => setN(qty + 1)}>+</button>
          </div>
          <p className="label" id="sw-m">Paid By</p>
          <div className="seg" role="radiogroup" aria-labelledby="sw-m">
            <label><input type="radio" name="method" value="cash" defaultChecked />Cash</label>
            <label><input type="radio" name="method" value="qr" />QR</label>
          </div>
          <SubmitButton className="btn big" pendingLabel="Saving…">Record Sale · {rs(qty * price)}</SubmitButton>
        </form>
      )}
    </Popup>
  );
}
