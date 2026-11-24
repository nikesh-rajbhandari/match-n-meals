-- The public booking site is gone (staff book everything). Close any website requests still waiting for a deposit:
-- they become 'rejected' (kept for the record, slot freed) with a history line. 'pending' stays allowed for old rows.
insert into activity (who, ref, text)
  select null, coalesce(ref, id), 'Closed: website requests switched off' from bookings where status = 'pending'
  group by coalesce(ref, id);
update bookings set status = 'rejected', changed_at = now() where status = 'pending';
