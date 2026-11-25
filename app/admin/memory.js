// What this phone remembers between launches (localStorage): the view on each tab and a half-typed booking.
// Nice to have, never needed: private mode, full storage or blocked site data just means nothing is remembered.
const PREFIX = 'mnm:';

export const recall = (key) => {
  try { return JSON.parse(localStorage.getItem(PREFIX + key)); } catch { return null; }
};
export const remember = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {}
};

// Logout: wipe everything this app saved on the phone, so the next person sees nothing of it.
export async function forgetAll() {
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); } catch {}
  navigator.serviceWorker?.controller?.postMessage({ type: 'wipe' }); // also stops a screen still downloading from being saved
  try { for (const k of await caches.keys()) if (k.startsWith('mnm-screens-')) await caches.delete(k); } catch {}
}
