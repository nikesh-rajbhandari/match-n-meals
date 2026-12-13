'use client';
import { useId, useRef } from 'react';
import { span, ranges } from '@/lib/config';

// The Time field of the add-booking and Edit forms: one line with the picked hours as tags ("5 - 7 PM"); tapping it opens
// the free hours in a popup of its own (over the form, so nothing shifts). The checkboxes (name="hours") sit inside the
// form, so the picks are sent. options = the hours offered; note = shown under them (loading, nothing free, Retry...).
export default function TimePicker({ options, picked, onToggle, note }) {
  const box = useRef(null), id = useId();
  return (
    <div className="time">
      <p className="label" id={`${id}-l`}>Time</p>
      <button type="button" className="time-btn" aria-haspopup="dialog" aria-labelledby={`${id}-l ${id}-now`} onClick={() => box.current.showModal()}>
        <span className="time-tags" id={`${id}-now`}>
          {picked.length ? ranges(picked).map((r) => <span key={r}>{r}</span>) : <span className="none">Pick hours</span>}
        </span>
        <span className="time-change">{picked.length ? 'Change' : 'Pick'}</span>
      </button>
      {/* the stopPropagation keeps Esc / close here from also closing the form's popup underneath */}
      <dialog ref={box} className="popup pkg-pop" aria-labelledby={`${id}-t`} onCancel={(e) => e.stopPropagation()} onClose={(e) => e.stopPropagation()}
        onClick={(e) => e.target === box.current && box.current.close()}>
        <div className="pkg-card">
          <fieldset className="hour-picks">
            <legend id={`${id}-t`}>Pick Hours <span className="muted">({picked.length} picked)</span></legend>
            {options.map((h) => (
              <label key={h} className="pick">
                <input type="checkbox" name="hours" value={h} checked={picked.includes(h)} onChange={() => onToggle(h)} />
                {span(h, h + 1)}
              </label>
            ))}
          </fieldset>
          {/* always mounted: a live region only announces changes to an element that was already there */}
          <div className="muted" aria-live="polite">{note}</div>
          <button type="button" className="btn big" onClick={() => box.current.close()}>Done</button>
        </div>
      </dialog>
    </div>
  );
}
