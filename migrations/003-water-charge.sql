-- Water counter: one payments row per bottle, kind 'charge', note 'Water', amount = the water price when it was taken.
-- Discounts come off the court price only (lib/money.js summarize).
alter table payments drop constraint payments_kind_check;
alter table payments add constraint payments_kind_check check (kind in ('payment', 'discount', 'refund', 'charge'));
