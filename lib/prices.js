import { sql } from './db';
import { COURTS } from './config.js';

// What owners can price on the Settings tab (prices table): Rs per court-hour, Rs per water bottle.
// Bookings keep the rate they were made at (bookings.rate), so a new price only applies from then on.
export const ITEMS = {
  pickleball: { label: COURTS.pickleball, unit: 'hour' },
  basketball: { label: COURTS.basketball, unit: 'hour' },
  water: { label: 'Water', unit: 'bottle' },
};

// { pickleball: 1500, basketball: 1500, water: 50 }; an item never priced is missing.
export const getPrices = async () =>
  Object.fromEntries((await sql`select item, amount from prices`).map((r) => [r.item, r.amount]));

// Combo packages (Settings tab): 1 hour of either court + food, one price. Never deleted; on sale first.
export const getPackages = () => sql`select * from packages order by not on_sale, lower(name)`;
