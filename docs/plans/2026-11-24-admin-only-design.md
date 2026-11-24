# Match & Meals: Admin-Only App Design

Date: 2026-11-24 · Status: approved, not started

## Context

Match & Meals started as a public booking site plus an admin panel. In practice customers never use the site: staff
take every booking by phone, WhatsApp or at the counter, and use the admin as an installed PWA on their phones.

This design makes the product what it is actually used as: **a phone-first admin app**. It removes the public site,
fills the gaps staff hit every day (matching the cash drawer, selling water to people who aren't playing), and fixes
the engineering risks found in review (hand-run migrations, a slow bill lookup, one oversized file, no end-to-end test).

### Already built (uncommitted at the time of writing)
- Owner-editable prices for courts and water (`prices` table, Settings tab).
- In Progress list on the Bookings tab with a water counter per booking. Water is stored as `payments` rows with
  `kind = 'charge'`, one per bottle, and discounts apply to the court price only.
- Cash / QR boxes on the Payments tab (by booking date; part 2 changes this).
- The over-engineering cuts from the audit.

### Decisions made during design
| Question | Decision |
|---|---|
| What to do with the public site | Remove it. Every booking is made by staff and approved straight away. |
| Push notifications | Keep. They tell other staff phones about counter bookings. |
| Discounts | Court price only, never water. |
| Water sales without a booking | Yes, as paid-on-the-spot counter sales. |
| Main device | Phone, installed PWA (standalone, portrait). The desktop browser is rare. |

## Target shape

```mermaid
C4Container
  Person(staff, "Staff / Owner", "Installed PWA on a phone")
  Container_Boundary(app, "Next.js on Vercel") {
    Container(admin, "Admin /admin", "Server components + server actions", "Bookings, In Progress, water, payments, settings")
    Container(api, "GET /api/bookings", "Route handler, staff-only", "Free hours for Change Date / Time")
    Container(sw, "Service worker", "public/sw.js", "Push, offline page")
  }
  ContainerDb(db, "Neon Postgres", "bookings, payments, prices, activity, admins, push_subscriptions, schema_migrations")
  System_Ext(push, "Web Push")
  Rel(staff, admin, "HTTPS")
  Rel(admin, db, "SQL over HTTP")
  Rel(api, db, "SQL")
  Rel(admin, push, "Notify other staff")
  Rel(push, sw, "Deliver")
```

`/` redirects to `/admin`. There are no public endpoints apart from the login page.

## Part 1: Remove the public site

**Delete**
- `app/book/Booker.js`, `app/book/PayDeposit.js`, `app/book/route.js`, `app/b/[code]/page.js`.
- `POST` in `app/api/bookings/route.js`.
- The pending flow: the `approve` action, the deposit field, the "Pending" colour and legend entry, the
  "Ask for deposit" WhatsApp message, Reject (only Cancel is left), and `DEPOSIT`.
- `WHATSAPP` and `PAY_QR` from `lib/config.js`, `public/courts/`, and the `qrcode` package.
- The home page's price reads and its 5-minute refresh.

**Change**
- `app/page.js` redirects to `/admin`. The root layout sets `robots: noindex` for the whole site.
- `GET /api/bookings` requires a staff session (`isAdmin()`), returning 401 otherwise.
- The WhatsApp confirmation sent from the admin drops the status-page link.

**Data** (migration): leftover `pending` rows become `rejected`, with a history line "Closed: website requests switched
off". This frees their slots. `pending` stays allowed in the status check so old records still read correctly.

## Part 2: Daily operations

### A. Matching the cash drawer
- **Cash**, **QR** and the owners' "Who collected it" table switch from booking date to **the day the money was taken**
  (Nepal time), under the heading **"Taken (cash / QR)"**.
- Billed, Discounts, Collected and To collect stay by booking date. A footnote explains that the two groups use
  different dates and so don't add up to each other.
- **Payments** add to the day they were recorded, by method and by the staff member who took them.
- **Refunds** come off the day they were given back and off the staff member who handed the money out. This matches
  the physical drawer.
- The court filter does not apply to Taken, because the drawer holds money for both courts.
- Every staff member sees the Cash / QR totals. Owners also see the per-staff table.
- `collectedBy` (which takes refunds off the original payer) is replaced by a by-day, by-staff sum.
  `lib/money.test.mjs` is updated to match.

### B. Water sales for people who aren't playing
- A **Sell Water** popup takes a number of bottles and Cash / QR. It's on the Bookings tab next to In Progress and on
  the Payments tab.
- One SQL statement takes a new code from the bookings id sequence (`MNM-…`), inserts N `charge` rows at the current
  water price, and inserts one `payment` row for the total. There is no booking row.
- The Payments tab gets a **Counter sales** list for the period (time, bottles, amount, method, staff, **Undo**).
  Undo voids the sale's rows, which stay crossed out. Counter sales count in the Water and Taken totals.
- If no water price is set, Sell Water is refused with a message pointing to the Settings tab.
- Not included: unpaid counter sales and items other than water.

## Part 3: Engineering clean-up

### A. Migrations as files
- `migrations/001-baseline.sql` (today's schema), `002-prices.sql`, `003-water-charge.sql`, then the parts 1 and 2
  migrations.
- `scripts/migrate.mjs` (`npm run migrate`, about 40 lines): records applied files in a `schema_migrations` table and
  applies new ones in filename order, each in a transaction. It uses `@neondatabase/serverless` and follows the same
  `DB_ENV` local/production switch as `lib/db.js`.
- On an existing database (`bookings` already exists), the baseline is recorded as applied without being run.
- Run by hand before each deploy, never during the Vercel build, because preview builds would otherwise migrate
  production. `schema.sql` is deleted, and the README describes the new workflow.
- Alternatives considered: drizzle-kit (adds an ORM and packages to replace ~40 lines); re-running `schema.sql`
  on every build (can't express column or constraint changes safely).

### B. Faster `moneyFor`
Look up the booking's court and date first, then group only that court and day. The result is unchanged. Today it
groups every booking ever made on each call, and it now runs once per In Progress card.

### C. Split `app/admin/page.js`
Move the server actions (cancel, move, add booking, unblock, water, sell water) into `app/admin/booking-actions.js`,
matching `payment-actions.js` and `staff-actions.js`. Reads stay out of `'use server'` files, because their exports
become public endpoints.

### D. One end-to-end test
- Playwright as a dev dependency, at phone size (390×844), against the local dev server.
- Flow: log in → counter walk-in named `E2E …` → water +1 → Record Payment (cash) → Taken (cash) went up →
  Sell Water → Undo → delete only `E2E` rows and the test's session.
- Runs only when asked, because the local database is shared with the developer's own dev server.

**Not included:** error monitoring. Vercel logs are enough for one venue. Revisit if failures go unnoticed.

## Part 4: Phone-first PWA

1. **App feel**
   - Bottom tab bar (Bookings, Payments, Settings) in standalone mode, with the top tabs kept for desktop. A compact
     header with the title, refresh and notifications.
   - `viewport-fit=cover` plus `env(safe-area-inset-*)` padding at the top and above the home indicator.
   - `:hover` rules wrapped in `@media (hover: hover)` so tapped buttons don't stay highlighted.
   - Inputs at least 16px so iPhones don't zoom in on focus.
2. **Instant taps**
   - The water counter updates immediately with `useOptimistic`. If the server refuses the tap, the number reverts and
     the error banner shows.
   - Other actions keep their "Saving…" button state.
3. **Bad connections**
   - The service worker caches an offline page and the app shell. With no connection, staff see a clear offline
     screen. Nothing can be entered offline.
   - The loading screen says "Waking up…" while Neon starts.
4. **Manifest**
   - `scope: "/"` with `start_url: "/admin"`, so old links open inside the app.
   - Long-press shortcuts: Sell Water and Payments today (Android).
5. **Checks**
   - Run the `web-design-guidelines` audit.
   - Before and after screenshots at 390×844 in standalone mode, light and dark.

**Not included:** offline data entry and background sync.

## Build order

Each step is a separate commit that can be reviewed and deployed on its own.

1. **3A** Migrations (everything after it needs migrations).
2. **Part 1** Remove the public site.
3. **Part 2** Cash drawer and Sell Water.
4. **3B–D** Faster `moneyFor`, split `page.js`, end-to-end test.
5. **Part 4** Phone-first PWA.

## Before deploying anything
- Production needs the `prices` table and the `charge` payment kind. Until 3A exists, run them by hand in the Neon SQL
  editor. After 3A, run `npm run migrate`.
- Set the water price on the Settings tab.

## Open items
- The water price is not set yet.
- Counter sales are paid on the spot. Revisit if staff need to run a tab.
