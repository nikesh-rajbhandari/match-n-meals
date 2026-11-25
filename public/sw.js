// Admin PWA service worker (registered with scope /admin by Refresher.js as /sw.js?v=<build>). Push notifications, an
// offline page, and saved screens so the installed app opens at once instead of waiting for the server (and a sleeping
// database) on every launch. Reads only: forms, server actions and data fetches always go to the server.
const V = new URL(location).searchParams.get('v') || 'dev';
const DEV = V === 'dev'; // next dev: file names aren't hashed and change on every edit, so save nothing but the offline page
// Caches are per build: a deploy registers a new ?v=, whose activate drops the old build's screens and files (their
// chunk names and server action IDs mean nothing to the new server).
const OFFLINE_CACHE = `mnm-offline-${V}`, FILES = `mnm-files-${V}`, SCREENS = `mnm-screens-${V}`, OFFLINE = '/offline.html';
const SKIP = ['msg', 'err', 'open']; // one-off params: /admin?msg=Booked is the same screen as /admin
// A saved screen is shown before the server has checked the login (this worker can't read the httpOnly cookie), so keep
// the exposure small: screens expire after a shift, the owners-only Who Took It page is never saved, and the moment the
// server answers a page load with the login page (logged out, password changed, account disabled) they're all dropped.
const MAX_AGE = 12 * 60 * 60 * 1000;
const PRIVATE = (u) => u.searchParams.get('view') === 'staff';

// Take over right away (also on updates), so open admin windows are controlled and can be navigated from a notification tap.
self.addEventListener('install', (event) => event.waitUntil(caches.open(OFFLINE_CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (![OFFLINE_CACHE, FILES, SCREENS].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

// Logout (page.js shows the login page, whose Forget component posts this): drop every saved screen, and don't save
// one that was still downloading.
let wiped = 0;
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'wipe') return;
  wiped++;
  event.waitUntil(caches.delete(SCREENS));
});

const screenKey = (url) => {
  const u = new URL(url);
  SKIP.forEach((k) => u.searchParams.delete(k));
  u.searchParams.sort();
  return u.pathname + u.search;
};
// Only a logged-in admin page carries data-snap (page.js head()), so the login page and error pages are never saved.
const SNAP = /data-snap="\d+"/;
const updating = new Map(); // screen key -> its save in progress
let failedAt = 0; // when a page load last failed for lack of network

// Page loads: show the saved screen at once and update it in the background (the page itself then refreshes its data,
// see Refresher.js). No saved screen: network, then the offline page.
async function load(event) {
  const req = event.request, key = screenKey(req.url), run = wiped;
  // Next reloads the page when the server runs a newer build; the update started at launch brings that build, so
  // wait for it rather than show the old screen again.
  await updating.get(key);
  const hit = await caches.match(key, { cacheName: SCREENS });
  const saved = hit && Date.now() - Number(hit.headers.get('x-saved-at')) < MAX_AGE ? hit : null;
  const net = fetch(req);
  const save = net.then(async (res) => {
    const u = new URL(req.url), clean = SKIP.every((k) => !u.searchParams.has(k)); // a ?msg= page would show its message again
    if (res.status !== 200 || !(res.headers.get('content-type') || '').includes('text/html')) return;
    const html = await res.clone().text();
    // the login page instead of an admin page: the session is over, forget every saved screen now
    if (!SNAP.test(html)) { wiped++; return caches.delete(SCREENS); }
    if (!clean || PRIVATE(u) || run !== wiped) return;
    // server-timing: lets the page see it was shown from here (Refresher.js), so it refreshes at once however recent
    const headers = { 'content-type': 'text/html; charset=utf-8', 'server-timing': 'saved', 'x-saved-at': String(Date.now()) };
    await (await caches.open(SCREENS)).put(key, new Response(html, { headers }));
  }).catch(() => { failedAt = Date.now(); });
  updating.set(key, save);
  save.then(() => updating.get(key) === save && updating.delete(key));
  event.waitUntil(save);
  // Just failed (on a "connected" phone with no internet)? Then the page's own refresh would fail and reload it, so
  // go to the offline page instead of round and round through the saved screen.
  if (saved && Date.now() - failedAt > 30_000) return saved;
  return net.catch(() => caches.match(OFFLINE));
}

// App files: names change whenever their content does, so a saved copy is always right.
const FILE = /^\/(_next\/static|icons)\//;
async function file(req) {
  const cache = await caches.open(FILES);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') event.respondWith(DEV ? fetch(req).catch(() => caches.match(OFFLINE)) : load(event));
  else if (!DEV && FILE.test(url.pathname)) event.respondWith(file(req));
});

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(data.title || 'Match & Meals', {
    body: data.body,
    icon: '/icons/app-192.png',
    badge: '/icons/badge-96.png',
    tag: data.url, // a repeat push for the same slot replaces the old one
    data: { url: data.url || '/admin' },
  }));
});

// Tap: bring the installed app forward on that booking.
// Order matters: focus() first, while the tap still counts as a user gesture (Android drops it after a slow await),
// then move the window. navigate() only works on windows this worker controls; otherwise ask the page to go itself.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/admin', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).pathname.startsWith('/admin'));
    if (!win) return self.clients.openWindow(url); // app closed: opens in the installed app (url is inside its /admin scope)
    const focused = await win.focus().catch(() => win);
    try { await focused.navigate(url); } catch { focused.postMessage({ type: 'open', url }); }
  })());
});
