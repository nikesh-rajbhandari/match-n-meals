// npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRs, parseDiscount, summarize, totals } from './money.js';

test('parseRs', () => {
  assert.equal(parseRs('2,000'), 2000);
  assert.equal(parseRs('Rs 500'), 500);
  for (const bad of ['', '0', '-5', '12.5', 'abc', '99999999', null]) assert.equal(parseRs(bad), null);
});

test('parseDiscount', () => {
  assert.deepEqual(parseDiscount('200', 3000), { amount: 200 });
  assert.deepEqual(parseDiscount('Rs 1,000', 3000), { amount: 1000 });
  assert.deepEqual(parseDiscount('10', 3000, true), { amount: 300 });
  assert.match(parseDiscount('5000', 3000).error, /more than the court-only hours/);
  assert.match(parseDiscount('100', 0).error, /Packages aren’t discounted/); // a package-only booking
  assert.deepEqual(parseDiscount('', 0), { amount: 0 }); // no discount: fine
  assert.deepEqual(parseDiscount('12.5%', 1500, true), { amount: 188 });
  assert.deepEqual(parseDiscount('', 3000), { amount: 0 });
  assert.ok(parseDiscount('10%', 3000).error); // % typed while NPR is picked: ask, don't guess
  assert.ok(parseDiscount('5000', 3000).error);
  assert.ok(parseDiscount('110', 3000, true).error);
  assert.ok(parseDiscount('ten', 3000).error);
  assert.ok(parseDiscount('-5', 3000, true).error);
});

test('summarize', () => {
  const pay = (amount) => ({ kind: 'payment', amount });
  assert.equal(summarize({ total: 3000 }, []).state, 'unpaid');
  assert.deepEqual(summarize({ total: 3000 }, [pay(700), { kind: 'discount', amount: 300 }]),
    { total: 3000, court: 3000, pkg: 0, base: 3000, water: 0, bottles: 0, discount: 300, paid: 700, refunded: 0, held: 0, due: 2000, state: 'part' });
  assert.equal(summarize({ total: 3000 }, [pay(700), pay(2300)]).state, 'paid');
  assert.equal(summarize({ total: 1500 }, [pay(1500), { kind: 'discount', amount: 100 }]).state, 'over');
  // every hour cancelled: money paid is held until refunded
  assert.deepEqual(summarize({ total: 0 }, [pay(500)]), { total: 0, court: 0, pkg: 0, base: 0, water: 0, bottles: 0, discount: 0, paid: 500, refunded: 0, held: 500, due: 0, state: 'held' });
  assert.equal(summarize({ total: 0 }, [pay(500), { kind: 'refund', amount: 500 }]).state, 'refunded');
  // no-show: the deposit is kept, nothing held or due
  assert.deepEqual(summarize({ total: 0, no_show: true }, [pay(500)]), { total: 0, court: 0, pkg: 0, base: 0, water: 0, bottles: 0, discount: 0, paid: 500, refunded: 0, held: 0, due: 0, state: 'noshow' });
  // an unconfirmed (voided) payment is kept for the record but doesn't count
  assert.deepEqual(summarize({ total: 3000 }, [pay(700), { ...pay(2300), voided_at: '2026-10-07' }]),
    { total: 3000, court: 3000, pkg: 0, base: 3000, water: 0, bottles: 0, discount: 0, paid: 700, refunded: 0, held: 0, due: 2300, state: 'part' });
  // water: one charge row per bottle, priced when taken; a removed bottle (voided) doesn't count
  const water = (amount, voided_at) => ({ kind: 'charge', amount, voided_at });
  const w = summarize({ total: 1500 }, [water(50), water(60), water(50, 'x'), { kind: 'discount', amount: 150 }, pay(500)]);
  assert.deepEqual([w.total, w.water, w.bottles, w.discount, w.due], [1610, 110, 2, 150, 960]);
  // court cancelled after water was taken: the water is still owed, the court discount isn't
  const c = summarize({ total: 0 }, [water(50), { kind: 'discount', amount: 150 }]);
  assert.deepEqual([c.total, c.discount, c.due, c.state], [50, 0, 50, 'unpaid']);
});

test('discounts follow the court price', () => {
  // 10% on 2 hours was Rs 300; one hour cancelled later: 10% of what's left, Rs 150 (the stored amount is ignored)
  assert.deepEqual([summarize({ total: 1500 }, [{ kind: 'discount', amount: 300, note: '10%' }]).discount], [150]);
  // a flat discount never exceeds the court price that's left
  const m = summarize({ total: 1500 }, [{ kind: 'discount', amount: 2000 }]);
  assert.deepEqual([m.discount, m.due], [1500, 0]);
  // 12.5% rounds the same way as the popup (parseDiscount)
  assert.equal(summarize({ total: 1500 }, [{ kind: 'discount', amount: 188, note: '12.5%' }]).discount, parseDiscount('12.5', 1500, true).amount);
});

test('packages are never discounted', () => {
  // Couple Package Rs 2,400 + one court-only hour Rs 1,500: 10% comes off the Rs 1,500 only
  const m = summarize({ total: 3900, pkg: 2400 }, [{ kind: 'discount', amount: 150, note: '10%' }]);
  assert.deepEqual([m.court, m.pkg, m.base, m.discount, m.due], [3900, 2400, 1500, 150, 3750]);
  // a flat discount is capped at the court-only time
  assert.equal(summarize({ total: 3900, pkg: 2400 }, [{ kind: 'discount', amount: 2000 }]).discount, 1500);
  // only package hours: nothing to discount
  assert.equal(summarize({ total: 2400, pkg: 2400 }, [{ kind: 'discount', amount: 100 }]).discount, 0);
});

test('totals add up', () => {
  const pay = (amount) => ({ kind: 'payment', amount }), water = (amount) => ({ kind: 'charge', amount });
  const bills = [
    summarize({ total: 1500 }, []),                                                        // unpaid
    summarize({ total: 1500 }, [water(50), water(50), { kind: 'discount', amount: 150, note: '10%' }, pay(1400)]), // 50 due
    summarize({ total: 1500 }, [pay(1500), { kind: 'discount', amount: 200 }]),            // owe back 200
    summarize({ total: 0, no_show: true }, [pay(400)]),                                    // no-show kept 400
    summarize({ total: 0 }, [pay(500)]),                                                   // cancelled, 500 held
  ];
  const t = totals(bills);
  assert.deepEqual(t, { billed: 4600, water: 100, bottles: 2, discounts: 350, paid: 2900, toCollect: 1550, oweBack: 200, kept: 400, held: 500 });
  assert.equal(t.billed - t.discounts - t.paid, t.toCollect - t.oweBack);
  // every rupee paid shows up in exactly one box
  assert.equal(t.paid + t.kept + t.held, bills.reduce((s, m) => s + m.paid, 0));
});

