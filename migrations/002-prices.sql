-- Prices owners set on the admin Settings tab: Rs per court-hour, Rs per water bottle. Bookings copy the court price into
-- bookings.rate when made, so changing a price never rewrites past bills.
create table if not exists prices (
  item       text primary key check (item in ('pickleball', 'basketball', 'water')),
  amount     int  not null check (amount > 0 and amount < 10000000),
  updated_by text,                 -- staff name; null = the starting price below
  updated_at timestamptz not null default now()
);
insert into prices (item, amount) values ('pickleball', 1500), ('basketball', 1500) on conflict do nothing;
