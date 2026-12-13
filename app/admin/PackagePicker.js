'use client';
import { useId, useRef } from 'react';
import { rs } from '@/lib/config';

// The Package field of the add-booking and Edit forms: a button that opens the choices in a popup of its own (over the
// form, so nothing shifts). Its radios (name="package"; '' = Court only) sit inside the form, so the pick is sent.
// packages = [{ id, name, food, price }]; value / onChange = the picked id as a string; rate = the court's hourly price.
export default function PackagePicker({ packages, rate, value, onChange }) {
  const box = useRef(null), id = useId();
  const pkg = packages.find((k) => String(k.id) === value);
  return (
    <div className="pkg">
      <p className="label" id={`${id}-l`}>Package</p>
      <button type="button" className="pkg-btn" aria-haspopup="dialog" aria-labelledby={`${id}-l ${id}-now`} onClick={() => box.current.showModal()}>
        <span id={`${id}-now`}><b>{pkg ? pkg.name : 'Court only'}</b><small className="clip">{pkg ? `1 hour${pkg.food ? ` + ${pkg.food}` : ''}` : rate ? `${rs(rate)} an hour` : 'Price not set'}</small></span>
        <b>{pkg ? rs(pkg.price) : rate ? rs(rate) : ''}</b>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {/* the stopPropagation keeps Esc / close here from also closing the form's popup underneath */}
      <dialog ref={box} className="popup pkg-pop" aria-labelledby={`${id}-t`} onCancel={(e) => e.stopPropagation()} onClose={(e) => e.stopPropagation()}
        onClick={(e) => e.target === box.current && box.current.close()}>
        <fieldset className="pkg-card">
          <legend id={`${id}-t`}>Pick a Package</legend>
          {[{ id: '', name: 'Court only', food: null, price: rate }, ...packages].map((k) => (
            <label key={k.id} className="pkg-opt">
              <input type="radio" name="package" value={k.id} checked={value === String(k.id)} onChange={() => onChange(String(k.id))}
                onClick={() => box.current.close()} /* a tap closes it, even on the option already picked */ />
              <span>{k.name}<small>{k.id === '' ? 'Any number of hours' : `1 hour${k.food ? ` + ${k.food}` : ''}`}</small></span>
              {k.price ? rs(k.price) : ''}
            </label>
          ))}
        </fieldset>
      </dialog>
    </div>
  );
}
