-- Almost every lookup finds a booking by its code (coalesce(ref, id)) or a court's day (moneyFor, the schedule).
create index if not exists bookings_code on bookings ((coalesce(ref, id)));
create index if not exists bookings_day on bookings (date, court);
