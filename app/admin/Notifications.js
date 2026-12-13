'use client';
import { useEffect, useState } from 'react';
import Icon from '@/app/Icon';
import { saveSubscription, removeSubscription, sendTest } from './push-actions';
import { SW_URL } from './Refresher';

const key = () => {
  const b64 = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const raw = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

// Why the bell can't turn on, shown when it's tapped in those states.
const HELP = {
  blocked: 'Notifications are blocked. Allow them for this site in your browser or phone settings, then reload.',
  'ios-install': 'Install the app to get notifications: in Safari, tap Share, then Add to Home Screen, and open Match & Meals Admin from there.',
  unsupported: 'This browser can’t show push notifications. Use Chrome on Android, or Safari after adding the app to your Home Screen.',
};

// Menu rows (Tabs.js): one tap turns booking notifications on or off for this device; when on, Send a test fires one.
// Stays mounted while the menu is closed: it also forwards notification taps to the page (onMessage).
// state: loading | ios-install | unsupported | blocked | off | on
export default function Notifications() {
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  useEffect(() => { // "Test sent" etc. clear themselves
    if (!note) return;
    const id = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(id);
  }, [note]);

  useEffect(() => {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
      setState(ios && !standalone ? 'ios-install' : 'unsupported'); // iOS only exposes push to Home Screen apps
      return;
    }
    // fallback from sw.js when it can't navigate this window itself (window not yet controlled by it)
    const onMessage = (e) => { if (e.data?.type === 'open' && e.data.url?.startsWith(location.origin + '/admin')) location.assign(e.data.url); };
    navigator.serviceWorker.addEventListener('message', onMessage);
    navigator.serviceWorker.register(SW_URL, { scope: '/admin', updateViaCache: 'none' })
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setState(Notification.permission === 'denied' ? 'blocked' : sub ? 'on' : 'off'))
      .catch(() => setState('unsupported'));
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  const run = (fn) => async () => {
    setBusy(true); setNote(null);
    try { await fn(); } catch { setNote('Something went wrong. Try again.'); }
    setBusy(false);
  };

  const turnOn = run(async () => {
    if ((await Notification.requestPermission()) !== 'granted') { setState('blocked'); return setNote(HELP.blocked); }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() });
    const res = await saveSubscription(sub.toJSON());
    if (!res.ok) { await sub.unsubscribe(); throw new Error('save failed'); }
    setState('on'); setNote('Notifications on. This device will ring when someone else adds a booking.');
  });

  const turnOff = run(async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await removeSubscription(sub.endpoint); await sub.unsubscribe(); }
    setState('off'); setNote('Notifications off for this device.');
  });

  const test = run(async () => { await sendTest(); setNote('Test sent. It should arrive in a few seconds.'); });

  if (state === 'loading') return null;
  const on = state === 'on', canToggle = on || state === 'off';
  return (
    <>
      <button type="button" className={`menu-item${on ? ' on' : ''}`} disabled={busy}
        onClick={canToggle ? (on ? turnOff : turnOn) : () => setNote(HELP[state])} aria-pressed={canToggle ? on : undefined}>
        <Icon name={on ? 'bell' : 'bell-off'} />
        <span>Booking Notifications<small>{on ? 'On for this device · tap to turn off' : canToggle ? 'Off · tap to turn on' : 'Unavailable here · tap for why'}</small></span>
      </button>
      {on && <button type="button" className="menu-item" onClick={test} disabled={busy}><Icon name="send" /><span>Send a Test Notification</span></button>}
      <p className="menu-note" role="status">{note}</p>
    </>
  );
}
