import { rs } from './config.js'; // extension so plain node (money.test.mjs) can load it

// Whole rupees typed by staff: "2,000", "Rs 500" -> 2000, 500. Anything else (or an obvious typo, 1 crore+) -> null.
const clean = (v) => String(v ?? '').replace(/rs\.?|,|\s/gi, '');
export const parseRs = (v) => {
  const n = Number(clean(v));
  return clean(v) && Number.isInteger(n) && n > 0 && n < 1e7 ? n : null;
};

// Staff pick NPR (flat) or % with a switch: ('200', total) -> 200; ('10', total, true) -> 10% of total, rounded to the rupee.
// Blank or 0 clears the discount.
export function parseDiscount(input, total, pct = false) {
  let v = clean(input) || '0';
  if (pct) v = v.replace(/%$/, ''); // "10%" is fine once % is picked
  if (!/^\d+(\.\d+)?$/.test(v)) return { error: pct ? 'Enter a percentage, e.g. 10' : 'Enter an amount in rupees, e.g. 200' };
  const amount = Math.round(pct ? (total * Number(v)) / 100 : Number(v));
  // `total` is always the court-only part (packages and water are never discounted), so say that
  if (amount > 0 && !total) return { error: 'Packages aren’t discounted. Clear the discount, or add a court-only hour.' };
  if (amount > total) return { error: `A discount can’t be more than the court-only hours, ${rs(total)}` };
  return { amount };
}

// One booking's money. `total` passed in = sum of hourly rates still booked (0 once every hour is cancelled or a no-show);
// noShow = the customer didn't come: whatever was paid is kept, nothing is held or due.
// entries = its payments rows; voided ones (undone, kept for the record) don't count. Water bottles (charge rows) are owed
// even if the court is cancelled later. The discount comes off the court price only: a percent one ("10%" in its note)
// is worked out on the court price as it is now (an hour cancelled later lowers it too), a flat one never exceeds it.
// Returns total = court + water. due < 0 means it was overpaid (e.g. an hour cancelled after paying in full).
// pkg = the part of the court price sold as packages (court + food, one price): never discounted, so the discount works on
// base = court - pkg.
const pctOf = (e) => Number(e.note?.match(/^([\d.]+)%/)?.[1] ?? 0); // "10%" -> 10, flat discount -> 0
// one discount row's rupees on today's court price (the bill line shows the same figure summarize uses)
export const discountOf = (e, court) => (pctOf(e) ? Math.round((court * pctOf(e)) / 100) : e.amount);

export function summarize({ total: court, pkg = 0, no_show: noShow }, entries) {
  entries = entries.filter((e) => !e.voided_at);
  const sum = (kind) => entries.filter((e) => e.kind === kind).reduce((s, e) => s + e.amount, 0);
  const water = sum('charge'), bottles = entries.filter((e) => e.kind === 'charge').length;
  const total = court + water, refunded = sum('refund');
  const paid = sum('payment') - refunded, base = { total, court, pkg, base: court - pkg, water, bottles, paid, refunded };
  if (!total && noShow) return { ...base, discount: 0, held: 0, due: 0, state: 'noshow' };
  if (!total) {
    const state = paid > 0 ? 'held' : refunded ? 'refunded' : 'cancelled';
    return { ...base, discount: 0, held: Math.max(0, paid), due: 0, state };
  }
  const off = entries.filter((e) => e.kind === 'discount').reduce((s, e) => s + discountOf(e, court - pkg), 0);
  const discount = Math.min(court - pkg, off), due = total - discount - paid;
  const state = due < 0 ? 'over' : due === 0 ? 'paid' : paid > 0 ? 'part' : 'unpaid';
  return { ...base, discount, held: 0, due, state };
}

// The Payments tab's boxes for a list of bills (each summarize()'s result). They add up:
// billed - discounts - paid = toCollect - oweBack, for the bills that still have a price. Money on bills with no price left
// is counted apart: kept (no-shows: paid and kept) and held (cancelled, still to refund).
export function totals(ms) {
  const sum = (f) => ms.reduce((s, m) => s + f(m), 0);
  return {
    billed: sum((m) => m.total), water: sum((m) => m.water), bottles: sum((m) => m.bottles), discounts: sum((m) => m.discount),
    paid: sum((m) => (m.total ? m.paid : 0)), toCollect: sum((m) => Math.max(0, m.due)), oweBack: sum((m) => Math.max(0, -m.due)),
    kept: sum((m) => (m.state === 'noshow' ? m.paid : 0)), held: sum((m) => m.held),
  };
}

export const STATE = { unpaid: 'Unpaid', part: 'Part paid', paid: 'Paid', over: 'Overpaid', held: 'Cancelled', refunded: 'Refunded', noshow: 'No-show' };
