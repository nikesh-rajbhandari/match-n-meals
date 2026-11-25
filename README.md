# Match & Meals

Court booking (pickleball / basketball, 6 AM - 9 PM) + admin panel. Next.js on Vercel, Postgres on Neon.

## What it is
A staff-only app, installed on phones as a PWA from `/admin` (`/` redirects there). Customers book by phone, WhatsApp
or at the counter; staff enter every booking, so there's no public site and no deposit flow.

- **Bookings:** In Progress (games on court right now, their water counter and what they owe), then a schedule per court
  and day: tap an hour to see who booked it, cancel, move it, or add a booking or a block on free hours.
- **Payments:** bills by day / week / month: record payments and discounts (court price only), refunds, no-shows.
- **Settings** (owners): staff accounts and prices for courts and water.

Opening hours and courts live in `lib/config.js`.

## Setup
1. Create a free project at https://neon.tech.
2. Create `.env.local`:
   ```
   DATABASE_URL=postgresql://...   # Neon "pooled" connection string
   ADMIN_USERNAME=admin                 # username of the permanent owner account (optional, default admin)
   ADMIN_PASSWORD=pick-something-long   # its password
   ```
3. `npm install`, then `DB_ENV=production npm run migrate` to create the tables in Neon, then `npm run dev` → http://localhost:3000.
   For a local database instead: add `DB_ENV=local` to `.env.local` and run `npm run db:up` (Docker; applies the migrations too).

## Tests
- `npm test`: money and password unit tests.
- `npm run e2e`: one phone-size Playwright run of a counter day (book, water on In Progress, pay, Taken, add water on Payments and pay for it) against the
  running `npm run dev`. Local Docker database only (refuses otherwise); it creates and deletes only its own
  `e2e-staff` login and `E2E …` bookings.

## Database changes
Every schema change is a new file in `migrations/` (`004-what-it-does.sql`; plain SQL, statements end with `;` at the end of a
line). `npm run migrate` applies the files a database hasn't had yet, each in one transaction, and records them in
`schema_migrations`. Run it locally, then against production **before** deploying code that needs it:
`DB_ENV=production npm run migrate`. It never runs during the Vercel build (preview builds would change production).
4. Open `/admin` and log in with `ADMIN_USERNAME` / `ADMIN_PASSWORD`. That's the permanent owner: it always uses those two
   values and can't be edited, disabled or demoted in the app. Add the other staff on the **Staff** tab.
   Each change on Bookings and Payments records who made it.

### Forgotten passwords
- **Staff:** an owner opens the **Staff** tab, taps **Edit** on that person, types a **New password** and tells them in person.
  That also unlocks the account and logs it out on other devices.
- **Owners:** log in as the permanent owner (`ADMIN_USERNAME` / `ADMIN_PASSWORD`) and reset it the same way.
- **The permanent owner:** change `ADMIN_PASSWORD` and/or `ADMIN_USERNAME` (`.env.local`, or Vercel project settings then
  redeploy). The next login with the new values renames the same account (history kept) and signs out every session from
  before, so changing them also locks out anyone who knew the old ones.

## Deploy (free)
1. Push this repo to GitHub.
2. https://vercel.com/new → import the repo.
3. Add env vars `DATABASE_URL`, `ADMIN_USERNAME` (optional) and `ADMIN_PASSWORD` → Deploy. Keep `ADMIN_PASSWORD` long and
   private: it's the owner key.
4. `vercel.json` runs the functions in `sin1` (Singapore), next to the Neon database (`ap-southeast-1`): every query is one
   round trip, ~220 ms from the default US region, a few ms from Singapore.
