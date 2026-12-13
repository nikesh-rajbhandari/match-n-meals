'use client';
import { useEffect, useId, useRef } from 'react';

// A button that opens `children` in the shared .popup dialog (native <dialog>: Esc, focus trap, backdrop for free).
// The children are server-rendered forms; submitting redirects, which remounts the page and so closes the dialog.
// open: start opened (?open=… in the URL: back on a bill or Settings section after one of its actions); closing it drops
// ?open= from the URL, so a reload doesn't bring it back. close: the bottom button's label.
// guard: once something in it was typed or picked, closing without saving asks first.
// Opening focuses the first field (the browser's default), except on touch screens: there the title takes focus, so the
// keyboard doesn't pop up over the popup before a field is tapped.
export default function Popup({ label, title, className, children, open, close = 'Cancel', guard }) {
  const dialog = useRef(null);
  const dirty = useRef(false);
  const head = useRef(null);
  const id = useId();
  const show = () => {
    dirty.current = false;
    head.current.autofocus = matchMedia('(pointer: coarse)').matches; // showModal focuses the first autofocus element
    dialog.current.showModal();
  };
  useEffect(() => { if (open && !dialog.current.open) show(); }, [open]);
  const leave = () => !guard || !dirty.current || confirm('Discard your changes?');
  const shut = () => leave() && dialog.current.close();
  const closed = (e) => {
    if (e.target !== e.currentTarget || !open) return; // a popup inside this one closed
    const u = new URL(location.href);
    if (u.searchParams.has('open')) { u.searchParams.delete('open'); history.replaceState(null, '', u); }
  };
  return (
    <>
      <button type="button" className={className} onClick={show}>{label}</button>
      {/* a click on the backdrop lands on the <dialog> itself (the body fills it), so that closes it too */}
      <dialog ref={dialog} className="popup" aria-labelledby={id} onClick={(e) => e.target === dialog.current && shut()}
        onInput={() => { dirty.current = true; }} onCancel={(e) => e.target === e.currentTarget && !leave() && e.preventDefault()} onClose={closed}>
        <div className="popup-body admin-pop">
          <h2 id={id} ref={head} tabIndex={-1}>{title}</h2>
          {children}
          <button type="button" className="btn ghost" onClick={shut}>{close}</button>
        </div>
      </dialog>
    </>
  );
}
