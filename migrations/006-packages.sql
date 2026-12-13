-- Combo packages owners set on the Settings tab: one hour of court (either court) plus food, for one price.
-- Never deleted, only taken off sale, so old bookings keep their package's name and food.
create table if not exists packages (
  id         serial primary key,
  name       text not null check (length(name) between 1 and 60),
  food       text not null check (length(food) between 1 and 200),
  price      int  not null check (price > 0 and price < 10000000),
  on_sale    boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now()
);
-- The booked hour sold as a package: its rate is the package price at booking time. Discounts skip these hours.
alter table bookings add column if not exists package_id int references packages;
