'use client';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/app/Icon';
import { TZ } from '@/lib/config';

// One URL for every register() call (two different URLs would replace each other). The version names the worker's
// caches, so a deploy brings a fresh worker that drops the old build's saved screens (public/sw.js). Dev: no caching.
export const SW_URL = `/sw.js?v=${process.env.NODE_ENV === 'production' ? process.env.APP_VERSION : 'dev'}`;
const clock = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeStyle: 'short' });
// this page came from the service worker's saved screens (it marks them with a server-timing header)
const fromSaved = () => performance.getEntriesByType('navigation')[0]?.serverTiming?.some((t) => t.name === 'saved');
const onNet = (fn) => {
  addEventListener('online', fn); addEventListener('offline', fn);
  return () => { removeEventListener('online', fn); removeEventListener('offline', fn); };
};

// Keeps the admin current. An iOS Home Screen app resumes on whatever page it last showed and has no reload gesture,
// so re-fetch the server data every 30s while visible, whenever the app comes back to the front, and on pull-down.
// router.refresh() keeps client state (a half-filled add-booking form survives). Also renders the header's refresh button.
// `at`: when the server rendered this data. A saved screen (the service worker shows the last one at launch), or data
// older than 15 s when a refresh starts (an app resumed after a while): a thin bar says so until the fresh data is in.
export default function Refresher({ at }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [by, setBy] = useState(null); // 'pull' | 'button': what to animate; the quiet background refreshes show nothing
  const online = useSyncExternalStore(onNet, () => navigator.onLine, () => true);
  const pill = useRef(null);
  const stamp = useRef(at);
  stamp.current = at;
  // A ref, not state, read while `busy` re-renders: a state update made while a saved screen hydrates was sometimes lost.
  const loud = useRef(false); // this refresh replaces old data: show the bar
  // Offline, a refresh fails and Next reloads the page instead, so wait for the connection (the saved screen stays up).
  const refresh = (old = false) => {
    loud.current = old;
    if (navigator.onLine) start(() => router.refresh());
  };
  const old = () => Date.now() - stamp.current > 15_000; // (a fresh render takes a few seconds at most)
  const update = () => refresh(old());
  const bar = busy && loud.current ? 'updating…' : !online ? 'offline' : null;

  useEffect(() => { if (!busy) setBy(null); }, [busy]);

  // the service worker gives the installed app its saved screens and offline page (and push, once turned on in Notifications.js)
  useEffect(() => { navigator.serviceWorker?.register(SW_URL, { scope: '/admin', updateViaCache: 'none' }).catch(() => {}); }, []);

  useEffect(() => {
    const tick = () => document.visibilityState === 'visible' && refresh(); // every 30 s: quiet
    const back = () => document.visibilityState === 'visible' && update(); // back in front: maybe long-stale
    const restored = (e) => e.persisted && back(); // from the back/forward cache (not the first load: that's fresh or handled below)
    const timer = setInterval(tick, 30_000);
    if (fromSaved() || old()) refresh(true); // a saved screen: fetch fresh data right away
    document.addEventListener('visibilitychange', back);
    addEventListener('pageshow', restored);
    addEventListener('online', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      removeEventListener('pageshow', restored);
      removeEventListener('online', back);
    };
  }, []);

  // pull-to-refresh only in the installed app; browsers have their own
  useEffect(() => {
    if (!matchMedia('(display-mode: standalone)').matches && !navigator.standalone) return;
    const READY = 80;
    let y0 = null, d = 0;
    const down = (e) => { y0 = scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; d = 0; };
    const move = (e) => {
      if (y0 === null) return;
      d = Math.max(0, e.touches[0].clientY - y0);
      // move the pill straight from the touch, outside React renders
      pill.current.classList.add('pulling');
      pill.current.style.transform = `translateY(${Math.min(d, 120) * 0.6 - 64}px)`;
      pill.current.dataset.ready = d > READY;
    };
    const up = () => {
      if (y0 !== null && d > READY) { setBy('pull'); refresh(); }
      y0 = null; d = 0;
      pill.current.classList.remove('pulling');
      pill.current.style.transform = '';
      pill.current.dataset.ready = false;
    };
    const opts = { passive: true };
    addEventListener('touchstart', down, opts);
    addEventListener('touchmove', move, opts);
    addEventListener('touchend', up, opts);
    addEventListener('touchcancel', up, opts);
    return () => {
      removeEventListener('touchstart', down, opts);
      removeEventListener('touchmove', move, opts);
      removeEventListener('touchend', up, opts);
      removeEventListener('touchcancel', up, opts);
    };
  }, []);

  return (
    <>
      <button type="button" className={`icon-btn${by === 'button' ? ' spin' : ''}`} onClick={() => { setBy('button'); refresh(); }}
        disabled={by === 'button'} aria-label="Refresh" title="Refresh"><Icon name="refresh" /></button>
      <div ref={pill} className={`ptr${by === 'pull' ? ' busy' : ''}`} aria-hidden="true"><span>↓</span></div>
      <p className="saved-bar" role="status">{bar && `Saved at ${clock.format(at)} · ${bar}`}</p>
    </>
  );
}
