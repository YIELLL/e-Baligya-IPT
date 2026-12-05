# Database as the single source of truth, ratings, and leftover fixes

Date: 2026-12-05
Status: approved 2026-12-06

## Intent

Locations and products are each defined in more than one place, and the copies have
drifted (Quirino is missing Nagtipunan in one list, and the hand-typed lists name a
province that the official snapshot does not). The database becomes the only source the
running app reads, so data cannot be duplicated or disagree. The remaining unfinished
features and small defects are fixed in the same pass.

## Goals

- Regions, provinces, cities, barangays and products are served from the database.
- The duplicate lists and all unused code are deleted.
- Existing local databases keep working and are upgraded in place on startup.
- Customers can rate and review delivered products, and "Highest Rated" works.
- Seller registration and the admin seller editor use the same location data as checkout.
- The delivery address check catches more wrong cities and provinces.
- The cart describes shipping correctly, sample products name a real province, and the
  build no longer warns about a large script file.

## Non-goals

- Review moderation, reporting, seller replies, or photos on reviews.
- Changing how product maker or store names are stored.
- Rewriting order history. Saved delivery addresses and order lines stay as recorded.
- Redesigning screens beyond what these changes need.

## Anti-goals

- A second copy of any location or product list that the app reads while running.
- Losing or silently changing records in an existing database.
- Raising the build's size limit to hide the warning.

## Constraints

- SQLite locally and PostgreSQL in production, both through Knex. Only SQLite can be
  tested here.
- `start.bat` and `stop.bat` keep working.
- Upgrades follow the existing pattern in `server/database.js`: check, then change, safe to
  run on every start.

## Approaches

| Approach | Trade-off | Decision |
|---|---|---|
| Locations and products in database tables; photos stay as files and each product row stores the photo's address | A full backup is the database plus the photo folders | **Chosen.** Matches how seller uploads already work |
| Same, with the photo bytes stored in the database | One file to back up, but the database grows from 320 KB to about 6 MB before new uploads, and seller uploads and existing images would have to be moved | Rejected: more work and more risk to current data |
| Provinces in the database, barangays read from the snapshot file | Less work, but location data stays split | Rejected: works against the intent |

## Design

### Locations

Tables for regions (code, display name, island group, order), provinces (name, region,
hub city), cities and municipalities (name, province, optional map coordinates) and
barangays (name, city).

`server/philippine-locations.json` is the starter file. It gains the region list and each
province's region and hub city, and is read only to fill empty location tables. Editing it
later does not change an existing database. Loading its 42,029 barangays took 55 ms in a
throwaway in-memory test.

Everything reads locations from the database through the API: checkout, the address book,
seller registration, the admin seller editor, the region menu and island filter, the
delivery map, server validation, and the lookup of a seller's region.

Removed: `sellerRegions` in `server/app.js`, `PH_PROVINCES` and `PROVINCE_OPTIONS` in
`src/addressUtils.js`, `REGION_GROUPS`, `ISLANDS` and `KNOWN_CITY_COORDINATES` in
`src/App.jsx` (the five saved coordinates move onto their city rows; island icons stay in
the frontend), and the region and island values repeated in `server/seed-records.js`.

### Products and photos

- The `products` table is the only product source. `src/products.js` is deleted.
- Photos move from `src/Photo` to `public/catalog-photos/`, named by product id. Both the
  development server and the production server already serve `public` output.
- `server/catalog.json` is the starter file, read only when the products table is empty. It
  holds each sample product's real province and photo address.
- Products stop storing their own region and island. Both are looked up from the province,
  so they cannot disagree with it.
- The shop shows a loading state while products load and an error with a retry button if
  they cannot be loaded, since there is no built-in copy to show first.

### Upgrading an existing database

1. Create and fill the location and review tables.
2. Rename `Maguindanao del Sur` to `Maguindanao` in seller profiles, products and saved
   addresses. Records under `Maguindanao del Norte` whose city the official data places in
   `Maguindanao` move there.
3. Where a saved city differs from exactly one official city in its province only by
   capitals, the word "City" or "(Pob.)", use the official spelling. Leave all others.
4. Sample products (matched by id): replace a region name in the province field with the
   real province, and fill an empty photo address. Anything already changed stays.
5. Remove the region and island columns from products. A product whose province still
   cannot be matched is given its old region's hub province, and this is logged.

Sample sellers already saved with the barangay `Poblacion` keep it. Running
`npm run seed:records` again gives them a real barangay, and also resets the sample
passwords and seller details, as it does today.

### Ratings and reviews

- A customer can review a product from their own order once that order shows Delivered.
- A review has taste, packaging and freshness scores of 1 to 5 and an optional comment of
  up to 1,000 characters.
- One review per customer per product. Submitting again edits it.
- A product's score is the average of its reviews' three-score averages, to one decimal,
  calculated from the reviews each time. No averages are stored.
- **My Orders:** delivered orders list their products, each with "Rate" or "Edit rating".
  The existing popup is used. A new review starts with no stars selected.
- **Shop:** cards with reviews show the score and count. Selecting it opens the reviews:
  the average for each of the three scores, then each review with the reviewer's first
  name, date and comment.
- **Sorting:** "Highest Rated" orders by score, then review count. Unreviewed products
  come last.
- **Seller console:** each product shows its score and count and opens the same reviews.
- The sample-data script creates sample reviews so ratings are not empty. Each belongs to a
  sample customer and one of that customer's delivered sample orders, with varied scores.
  Only products that have such an order get reviews. On a database that already has the
  other sample records, `--if-missing` (what `start.bat` runs) adds the missing sample
  reviews without resetting passwords or seller details. It never replaces a review someone
  wrote or edited.

### Seller registration and admin seller editor

- Both use the province, city and barangay dropdowns that checkout uses, moved into a
  shared component.
- The server checks all three on registration, and on an admin edit that changes location.
- An unchanged saved value that is not in the official data is kept, shown as saved but
  not listed.
- An admin edit rewrites the location of the seller's products only when the seller's
  location actually changed, so fixing a name no longer overwrites a sample product's
  province. The store name still carries through every time.

### Delivery address check

The check moves to the server, where the location data is, and runs for checkout and for
saving an address. The form still shows the message before the customer moves on.

A city or province other than the selected one is reported when it:

- makes up a whole comma-separated part (as today);
- is written as "Makati City", "City of Makati", "Batangas Province" or
  "Province of Batangas"; or
- ends a part directly after a street word, as in "22 Ayala Ave Makati".

A name followed by a street or building word ("Rizal Street") is never reported. The
selected city, province and barangay, and other cities in the selected province, stay
allowed. A bare name elsewhere inside a part is still not caught, because it cannot be told
apart from a street or village name such as "Villa Aurora".

### Smaller items

- The cart states the flat shipping fee, using the configured amount.
- The seller console, admin console, About page and map library load only when needed, with
  a loading indicator, until the build produces no size warning.
- `src/styles.css`, which nothing imports, is deleted.
- The README, the About page and the flowchart dialog are updated to match.

### Interface standards

Checked against UI/UX Pro Max guidance, within the current visual style:

- Star scores are labelled, work by keyboard, show focus, and have 44 px touch targets.
- Submit buttons are disabled only while sending. Missing scores are explained beside the
  field.
- Reviews and products have loading, empty and error states.
- Dependent dropdowns show when they are loading and look disabled until usable.

## Verification

- Tests: all 28 current tests pass or are replaced where they test a removed list. New
  tests cover filling an empty database, upgrading an old-style one, review rules,
  registration validation and the address check.
- `npm run build` finishes with no size warning (the main script is 822 kB today).
- The running app is checked in the browser against a copy of the current local database
  and against a new one: shopping, checkout, rating, seller registration, admin editing.
- `start.bat` and `stop.bat` are run.
- PostgreSQL cannot be run here and will be reported as untested.

## Left to the builder

Table and column details, API shapes, file layout, how the shared dropdowns are split out,
the hub city for `Maguindanao`, and test structure.

## Appendix: provinces for the sample products

These are judgment calls. "Check" marks the ones with the least support.

| Product | Province | |
|---|---|---|
| Eng Bee Tin Hopia, Goldilocks Red Ribbon Polvoron, Mary Grace Ensaymada | Metro Manila | |
| Baguio Country Club Raisin Bread, Good Shepherd Ube Jam, Lengua de Gato | Benguet | |
| Bagnet, Royal Bibingka, Vigan Longganisa | Ilocos Sur | |
| Alcala Milk Candy, Chicharabao, Piat Ybanag Candy | Cagayan | |
| Pastillas de Leche | Bulacan | |
| Sasmuan Polvoron, Tibok-Tibok | Pampanga | |
| Buko Pie, Espasol | Laguna | |
| Masiram Chicharon | Batangas | Check: the label in the photo says "San Juan City", which is in Metro Manila |
| Arrowroot Cookies | Marinduque | |
| Baker's Hill Hopia | Palawan | |
| Cashew Nuts | Palawan | Check |
| Bicol Express in Jars, Pili Nut Candies | Albay | Check |
| Toasted Siopao | Camarines Sur | |
| Barquillos & Barquiron, Biscocho | Iloilo | |
| MERZCI Piaya | Negros Occidental | |
| Dried Mangoes, Otap | Cebu | |
| Peanut Kisses | Bohol | |
| Binagol, Chocolate Moron | Leyte | |
| Salukara | Samar | |
| Alavar Sauce, Dried Seafood, Lokot-Lokot | Zamboanga del Sur | Check Lokot-Lokot |
| Cagayan de Oro Ham | Misamis Oriental | |
| Cheding's Toasted Peanuts | Lanao del Norte | |
| Vjandep Pastel | Camiguin | |
| Lola Abon's Durian Candies, Malagos Dark Chocolate | Davao del Sur | |
| Durian Chips, Frozen Processed Tuna Cuts, Tuna Chicharon | South Cotabato | Check Durian Chips |
| Banana Chips | Agusan del Norte | Check |
| Danggit, Sayongsong | Surigao del Norte | Check Danggit |
| Dodol, Kumukunsi | Maguindanao | Check Dodol |
| Palapa (Marawi) | Lanao del Sur | |
