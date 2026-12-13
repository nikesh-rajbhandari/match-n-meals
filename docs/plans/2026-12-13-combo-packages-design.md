# Food + Court Combo Packages

Date: 2026-12-13 · Status: approved, built

## Why
Owners want to sell court time and food together for one price (first: a Couple Package, food for 2), with more
packages to come. Mockups: https://claude.ai/artifact/9D7c6eR5VTzNNtx4J5Dotf

## Decisions (from the owner)
- A package is **1 hour** of court on **either court** plus food, for one price (e.g. Couple Package, Rs 2,400).
- Court only = the hourly court price from Settings, as today.
- Booking 2+ hours with a package: the package price for one hour, the court price for the rest.
- **No discount on a package.** A discount (flat or %) is worked out on the court-only hours only.
- The add-booking form gets a Package picker (a button opening a pick-one card), default Court only.
- Repeat weekly is removed from the add form (never used).
- More packages will follow, so owners manage a list.

## Approaches
- **Packages table + `bookings.package_id` (chosen).** Owners add/edit/take off sale; each package has a name, food and
  price. The hour sold as a package stores the price in `rate`, as every hour does, so old bills never change.
- Packages as rows of `prices`: no place for name and food, and a schema change for every new package. Rejected.
- One JSON settings blob: awkward to edit one at a time, no history per package. Rejected.

## Design
- `migrations/006-packages.sql`: `packages (id, name, food, price, on_sale, updated_by, updated_at)`;
  `bookings.package_id` references it. Packages are never deleted.
- Settings tab: a Combo Packages section (owners): the list, an Edit popup each, an Add form, an On sale switch.
- Bookings: the package goes on the **first hour picked**; the other hours are court only. Blocks never carry one.
- Money (`lib/money.js summarize`): the bill also sums package hours (`pkg`); the discount base is `court - pkg`.
  A bill of only package hours shows no discount field.
- Screens: the bill lists the package line apart from court-only time; In Progress and the booking details show the
  package and its food; the WhatsApp confirmation names it.
- Cancel / move / no-show treat a package hour like any other hour (it keeps its price and package).

## Builder's calls
- The package hour is the first one ticked, not chosen by staff.
- A package taken off sale stays on bookings already made with it.

## Follow-ups (same day)
- Booking form and booking details open as popups; times show as "5 PM" / "5 - 7 PM" everywhere.
- Booking form: Time folds to tags with "+ Add hours"; optional discount (Rs or %, court-only hours) saved on the bill.
- Booked hour popup: **Edit** (top right) changes the whole booking: name, phone, date, hours (add / remove), discount.
  Moved hours keep their price and package; added hours take today's price; removed ones are cancelled. One transaction.
  Replaces Change Date / Time (which moved one hour at a time).
- **Payment** on the popup: any amount up to what's due (e.g. a deposit), cash or QR. Record Payment on the Payments tab
  still settles the rest in one go.
