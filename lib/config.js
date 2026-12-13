export const COURTS = { pickleball: 'Pickleball', basketball: 'Basketball' };
export const rs = (n) => `Rs ${new Intl.NumberFormat('en-IN').format(n)}`;
// Court and water prices are set by owners on the admin Settings tab (prices table, see lib/prices.js).


export const bookingRef = (id) => `MNM-${id}`;
export const waLink = (number, text) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
// customer phone -> wa.me number: Nepali mobiles (98XXXXXXXX / 97XXXXXXXX) get the 977 country code
export const waNumber = (phone) => {
  const d = String(phone).replace(/\D/g, '');
  return /^9[78]\d{8}$/.test(d) ? `977${d}` : d;
};
export const TZ = 'Asia/Kathmandu'; // business timezone; servers (Vercel) run in UTC
export const OPEN_HOUR = 6;
export const CLOSE_HOUR = 21; // last slot starts at 20:00

export const hours = () =>
  Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => OPEN_HOUR + i);

// Every slot starts on the hour, so times show without ":00"
const hourFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZone: 'UTC' });
export const fmtHour = (h) => hourFmt.format(Date.UTC(2000, 0, 1, h)); // "6 AM", non-breaking space included
// (17, 19) -> "5 - 7 PM"; AM/PM shown once unless the range crosses noon ("11 AM - 1 PM")
export const span = (from, to) => {
  const [a, b] = [fmtHour(from), fmtHour(to)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} - ${b}` : `${a} - ${b}`;
};
// [13, 14, 16] -> ["1 - 3 PM", "4 - 5 PM"]: back-to-back hours as one range (admin bookings can skip hours)
export const ranges = (hs) => hs.reduce((out, h) => {
  const last = out[out.length - 1];
  if (last && last[1] === h) last[1] = h + 1; else out.push([h, h + 1]);
  return out;
}, []).map(([a, b]) => span(a, b));
export const spans = (hs) => ranges(hs).join(', '); // "1 - 3 PM, 4 - 5 PM"
