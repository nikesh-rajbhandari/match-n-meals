'use client';
import { useOptimistic } from 'react';
import { useFormStatus } from 'react-dom';

// Water counter on an In Progress card and on each Payments bill. The number changes the moment it's tapped (useOptimistic); the server action
// (water in booking-actions.js) confirms it. If the server refuses, the page reloads with the real count and an error.
// Buttons wait while a tap is saving, so `expect` (the count the server should still have) is always right.
export default function WaterCounter({ action, back, bookingRef, count, name }) {
  const [shown, change] = useOptimistic(count, (n, d) => n + d);
  const tap = (d) => async (fd) => { change(d); fd.set('delta', String(d)); await action(fd); };
  return (
    <form className="water">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="ref" value={bookingRef} />
      <input type="hidden" name="expect" value={count} />
      <Tap formAction={tap(-1)} disabled={shown <= 0} label={`Remove a water bottle from ${name}`}>−</Tap>
      <span aria-live="polite"><small>Water</small><b>{shown}</b></span>
      <Tap formAction={tap(1)} label={`Add a water bottle for ${name}`}>+</Tap>
    </form>
  );
}

function Tap({ formAction, disabled, label, children }) {
  const { pending } = useFormStatus();
  return <button className="icon-btn" formAction={formAction} disabled={disabled || pending} aria-label={label}>{children}</button>;
}
