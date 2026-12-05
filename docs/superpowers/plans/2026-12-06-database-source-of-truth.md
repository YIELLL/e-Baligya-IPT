# Database as Source of Truth, Ratings and Leftover Fixes: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve locations and products only from the database, finish ratings and reviews, and fix the leftover defects.

**Architecture:** Location tables are filled once from the bundled snapshot; products lose their own region and island and look them up from the province. Startup upgrades existing databases in place. The frontend holds no location or product lists and asks the API.

**Tech Stack:** React 19, Vite 6, Express 5, Knex (better-sqlite3 locally, pg in production), `node --test`.

**Spec:** [docs/superpowers/specs/2026-12-05-database-source-of-truth-design.md](../specs/2026-12-05-database-source-of-truth-design.md)

## Global Constraints

- Do not commit or push unless the user asks. No commit steps in this plan.
- `start.bat` and `stop.bat` keep working.
- Upgrades run on every start: check, then change.
- SQL must work on SQLite and PostgreSQL. Only SQLite can be tested here.
- No second copy of a location or product list that the running app reads.
- Never run against `data/e-baligya.sqlite` while testing; use temp databases or a copy.
- Review scores are integers 1 to 5; comments are at most 1,000 characters.
- UI work follows `ui-ux-pro-max:ui-ux-pro-max`: visible labels, keyboard operation, visible focus, 44 px star targets, submit disabled only while sending, loading/empty/error states.
- Build finishes with no chunk-size warning and no raised limit.

## Review Focus

- A database whose messages or orders point at products keeps those links through the upgrade (Task 2).
- Starting twice after an upgrade changes nothing the second time (Task 2).
- An address in capitals or with `ñ` ("PARAÑAQUE CITY") is checked like its plain form (Task 3).
- A review sent with string scores, a missing score, or an over-long comment is rejected and nothing is saved (Task 4).
- A basket saved before the update still shows product photos (Task 6, checked in the browser).

---

### Task 1: Location tables and starter data

**Files:**
- Modify: `server/philippine-locations.json` (add `regions`, per province `region` and `hubCity`, `latitude`/`longitude` on the five saved cities)
- Create: `server/locations.js`
- Modify: `server/database.js`
- Test: `test/locations.test.js`

**Interfaces (produces, all in `server/locations.js`):**
- `readLocationSnapshot(): { regions: {code,name,island,hubProvince}[], provinces: {name,code,region,hubCity,municipalities}[] }`
- `initializeLocations(knex): Promise<void>` creates `regions(code,name,island,sort_order)`, `provinces(name,region_code,hub_city,psgc_code)`, `cities(id,province_name,name,psgc_code,latitude,longitude)`, `barangays(id,city_id,name)` and fills them when `regions` is empty, in one transaction.
- `findProvince(knex, name): Promise<{name,region,island,hubCity}|null>`
- `listProvinceNames(knex): Promise<string[]>`
- `listCityNames(knex, province): Promise<string[]|null>` and `listBarangayNames(knex, province, city): Promise<string[]|null>` (`null` = unknown parent)
- `isOfficialLocation(knex, {province,city,barangay}): Promise<boolean>` (barangay ignores case and a trailing `(Pob.)`)
- `listRegionTree(knex): Promise<{regions:{code,name,island,provinces:{name,hubCity}[]}[], coordinates:{province,city,latitude,longitude}[]}>`

Region codes, display names, islands and province membership come from `sellerRegions` in `server/app.js` and `REGION_GROUPS` in `src/App.jsx`, with `Maguindanao` (not `del Sur`). Hub cities are the first city of each entry in `PH_PROVINCES`, in the snapshot's spelling; `Maguindanao` uses `Shariff Aguak`. `hubProvince` is the province `server/seed-records.js` uses for the region.

- [ ] **Step 1:** Write `test/locations.test.js` on a temp database: after `initializeDatabase()` twice, counts are regions 17, provinces 83, cities 1634, barangays 42029; `listCityNames(db,'Quirino')` includes `Nagtipunan`; `findProvince(db,'Leyte')` is `{region:'Region VIII', island:'Visayas', hubCity:'Tacloban City', ...}`; every province's `hubCity` is one of its cities; `isOfficialLocation` is true for `Cebu / Cebu City / lahug` and false for `Cebu / Cebu City / Nowhere`.
- [ ] **Step 2:** `node --test test/locations.test.js` fails (module missing).
- [ ] **Step 3:** Enrich the snapshot with a one-off script in the scratchpad, then write `server/locations.js` and call `initializeLocations(db)` from `initializeDatabase()`.
- [ ] **Step 4:** The test passes.

### Task 2: Products only in the database, and the upgrade

**Files:**
- Modify: `server/catalog.json` (real `province` from the spec appendix, `image: "/catalog-photos/<id>.<ext>"`, no `region`/`island`)
- Move: `src/Photo/**` to `public/catalog-photos/<id>.<ext>`
- Create: `server/upgrade.js`, `server/product-queries.js`
- Modify: `server/database.js`, `server/regional-products.js`, `server/app.js`
- Test: `test/upgrade.test.js`, `test/regional-products.test.js`, `test/api.test.js`

**Interfaces:**
- `productsWithLocation(knex): QueryBuilder` selects `products.*` plus `region` and `island` through left joins on `provinces` and `regions`.
- `assignUnownedRegionalProducts(trx, region, sellerUserId, storeName)`: same signature, matches by the region's provinces.
- `upgradeDatabase(knex, catalog): Promise<void>`: spec steps 2 to 5 in order. Columns are removed with `ALTER TABLE ... DROP COLUMN` after dropping the `(status, region)` index, never by rebuilding the table.

- [ ] **Step 1:** Write `test/upgrade.test.js`. Build an old-style database by hand (products with `region`, `island` and the old index; a `seller_messages` row pointing at `car-1`), holding: `car-1` with province `Cordillera Administrative Region` and empty image; `ncr-1` with a custom image; a seller profile and product in `Maguindanao del Sur`; one in `Maguindanao del Norte` with city `Parang`; a saved address in `Agusan del Norte` with city `Cabadbaran`; a product with province `Nowhere` and region `Region XI`. After `initializeDatabase()` twice assert: `car-1` is `Benguet` with `/catalog-photos/car-1.<ext>`; `ncr-1` keeps its image; both Maguindanao records are `Maguindanao`; the address city is `Cabadbaran City`; the `Nowhere` product is `Davao del Sur`; `products` has no `region` or `island` column; the message still has `product_id = 'car-1'`.
- [ ] **Step 2:** Add to the same file: on a fresh database all 50 products have an official province and an image whose file exists under `public/`.
- [ ] **Step 3:** Update `test/regional-products.test.js` to create `provinces` and products by province, keeping its assertions. Update `test/api.test.js` where it filters `products` by the `region` column to use `productsWithLocation`.
- [ ] **Step 4:** Run these tests; they fail.
- [ ] **Step 5:** Implement. Replace `sellerRegions`/`sellerLocationForProvince` in `server/app.js` with `findProvince` and `productsWithLocation` everywhere (current user, registration, messages, seller product create and list, admin seller list/edit/approval, public and admin product lists, ordered by region then name). `GET /api/locations` reads the database with unchanged response shapes. Add `GET /api/regions` returning `listRegionTree`.
- [ ] **Step 6:** `npm test` passes except `address-utils` tests, which still pass unchanged until Task 6.

### Task 3: Server-side address check and seller location validation

**Files:**
- Create: `server/address-check.js`
- Modify: `server/app.js`
- Test: `test/address-check.test.js`, `test/api.test.js`, `test/api-regressions.test.js`

**Interfaces:**
- `findAddressLocationMismatch({address,barangay,city,province}, {provinces: string[], cities: {name,province}[]}): string` (`''` = fine). Messages stay as in `src/addressUtils.js` today.
- In `server/app.js`: `deliveryAddressError(address): Promise<string>` replaces `validateAddress`; incomplete or unofficial gives `Enter a complete delivery address.`, a mismatch gives the check's message.

Rule: compare accent-free, lower-case words, per comma, semicolon or line part, ignoring a trailing ZIP. A name is reported when (a) it is the whole part, (b) it is written `<city> City`, `City of <city>`, `<province> Province` or `Province of <province>`, or (c) it ends the part directly after a street word (`st street rd road ave avenue blvd boulevard drive dr lane highway hwy extension ext`). Never when the next word is a street or building word (those plus `village subdivision subd compound building bldg tower residences heights homes phase hall`). Longest name wins; a `City` marker looks at cities first. Allowed: selected city, province, barangay, and every city of the selected province.

- [ ] **Step 1:** Move the address cases from `test/address-utils.test.js` into `test/address-check.test.js` (location data from the snapshot) and add: `22 Ayala Ave Makati` and `Unit 4 Makati City near the market` with Malolos/Bulacan report Makati; `12 Quezon City Road` and `3 Villa Aurora` report nothing; `PARAÑAQUE CITY` with Malolos/Bulacan reports Parañaque; `5 Mabini St Quezon City` with Malolos/Bulacan reports `Quezon City`; `Blk 3, San Jose, Malolos` with barangay `San Jose` reports nothing.
- [ ] **Step 2:** In API tests: seller registration with barangay `Not a barangay` is 400; an admin edit changing the city to an unofficial one is 400; an admin edit that only renames a seller whose saved barangay is unofficial is 200 and leaves product provinces untouched; checkout with `22 Ayala Ave Makati` in Cebu is 400 mentioning Makati. Replace `Downtown` (Tacloban) with a real barangay in existing tests.
- [ ] **Step 3:** Run; they fail.
- [ ] **Step 4:** Implement. Registration and location-changing admin edits require `isOfficialLocation`. An admin edit updates product `maker` always and product `province`/`city`/`barangay` only when the seller's location changed.
- [ ] **Step 5:** `npm test` passes.

### Task 4: Reviews on the server

**Files:**
- Create: `server/reviews.js`
- Modify: `server/database.js`, `server/app.js`
- Test: `test/reviews.test.js`

**Interfaces:**
- Table `reviews(id, product_id, customer_user_id, order_id, taste, packaging, freshness, comment, created_at, updated_at)`, unique `(product_id, customer_user_id)`, cascading foreign keys.
- `productScores(knex, productIds?): Promise<Map<id,{rating:number,reviewCount:number}>>`
- `productReviews(knex, productId): Promise<{summary:{rating,reviewCount,taste,packaging,freshness}, reviews:{id,reviewer,taste,packaging,freshness,comment,createdAt,updatedAt}[]}>` (`reviewer` = first name, newest first)
- `saveReview(knex, customerId, productId, input): Promise<review>` throws `{status,message}`: 400 `Rate taste, packaging, and freshness from 1 to 5.`; 400 `Comments can be up to 1,000 characters.`; 403 `You can review a product after an order that includes it is delivered.`
- API: `GET /api/products` and `GET /api/seller/products` add `rating`, `reviewCount` (0 when none); `GET /api/products/:productId/reviews` (public, 404 unknown product); `PUT /api/products/:productId/review` (customer) returns `{review}`; `GET /api/reviews/mine` (customer) returns `{reviews:[{productId,taste,packaging,freshness,comment}]}`.

- [ ] **Step 1:** Write `test/reviews.test.js`: 403 before delivery; admin marks delivered; 200 with scores 5,4,3 and product shows `rating 4`, `reviewCount 1`; second PUT with 5,5,5 keeps count 1, rating 5; `"5"`, 0, 6, 4.5, a missing score and a 1,001-character comment are 400 and change nothing; a whitespace comment saves as `''`; another customer 403; a seller 403; the public list shows only the reviewer's first name; two reviews 5/5/5 and 4/4/3 give `rating 4.3`.
- [ ] **Step 2:** Run; it fails.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` passes.

### Task 5: Sample data

**Files:**
- Create: `server/sample-reviews.js`
- Modify: `server/seed-records.js`
- Test: `test/seed-records.test.js`

**Interfaces:**
- `addSampleReviews(trx): Promise<number>`: for sample customers' delivered `demo-order-` items, up to three reviews per product, ids `demo-review-<productId>-<n>`, deterministic scores 3 to 5, some without comments, dated after the order. Skips any `(product, customer)` that already has a review.
- The seller list becomes `{loginName, province, city}`; region and island come from `findProvince`; barangay is the city's first official barangay containing `Poblacion`, else its first.

- [ ] **Step 1:** Extend `test/seed-records.test.js`: after the first run every seller location is official; reviews exist and each matches a delivered order of that customer containing that product; after deleting all reviews, `--if-missing` restores them and leaves the changed password; after editing one sample review's comment, a full reseed keeps the edit.
- [ ] **Step 2:** Run; it fails.
- [ ] **Step 3:** Implement. With `--if-missing` and records present, add sample reviews only if no `demo-review-` row exists.
- [ ] **Step 4:** `npm test` passes.

### Task 6: Frontend reads locations and products from the API

**Files:**
- Create: `src/LocationFields.jsx` (moved from `DeliveryLocationFields` in `src/App.jsx`)
- Modify: `src/App.jsx`, `src/AdminDashboard.jsx`, `src/SellerDashboard.jsx`, `src/addressUtils.js`, `test/address-utils.test.js`
- Delete: `src/products.js`

**Interfaces:**
- `<LocationFields address onChange compact? labels? allowUnlisted? />`, `address = {province,city,barangay}`; `allowUnlisted` shows a saved value missing from the list as `<value> (saved, not in official list)`.
- `src/addressUtils.js` keeps only `isValidEmail`, `isValidPhilippinePhone`, `validateDeliveryAddress` (required fields, phone, email).

- [ ] **Step 1:** Cut `test/address-utils.test.js` down to the required-field, phone and email cases.
- [ ] **Step 2:** Region menu, island filter and map hub use `GET /api/regions` (island icons stay in the frontend; counts come from the data). Catalog starts empty with loading, error-with-retry and ready states. Remove `delicacies` fallbacks. Basket rows take their photo from the loaded catalog when the product is in it.
- [ ] **Step 3:** Seller registration and the admin seller editor use `LocationFields`; the admin editor passes `allowUnlisted`. Server address errors appear where the client message appears today, with a toast on checkout.
- [ ] **Step 4:** `npm test` and `npm run build` pass; no import of removed names remains.

### Task 7: Ratings in the interface

**Files:**
- Create: `src/Reviews.jsx`
- Modify: `src/App.jsx`, `src/SellerDashboard.jsx`

**Interfaces (`src/Reviews.jsx`):** `<RatingSummary rating reviewCount onOpen />` (button, renders nothing without reviews); `<ReviewForm initial onSubmit onCancel />` where `onSubmit({taste,packaging,freshness,comment})` may reject with an `Error`; `<ProductReviews productId />` loads and shows loading, error, empty and list states.

- [ ] **Step 1:** Stars are radio groups, one per score, nothing selected for a new review; a missing score is explained beside that group on submit.
- [ ] **Step 2:** My Orders lists each delivered order's products that are still in the catalog, each with `Rate` or `Edit rating`. Replace the old popup, `ratings` state and `submitReview`.
- [ ] **Step 3:** Shop cards and seller product cards show `RatingSummary` opening `ProductReviews`. `Highest Rated` sorts by rating, then count, then name; unreviewed last. Catalog refreshes after saving a review. Reviews state clears on sign-out.
- [ ] **Step 4:** `npm run build` passes.

### Task 8: Smaller items and documentation

**Files:** `src/App.jsx`, `src/AboutPage.jsx`, `README.md`; delete `src/styles.css`

- [ ] **Step 1:** Basket text: `A flat shipping fee of ₱<fee> is added at checkout.`
- [ ] **Step 2:** `React.lazy` for the seller console, admin console and About page with a loading fallback; Leaflet and its CSS load when a tracking map opens, and a failed load shows a map message.
- [ ] **Step 3:** Delete `src/styles.css`. Update README (registration dropdowns, sample reviews, photos, location tables, upgrade), About page and flowchart text.
- [ ] **Step 4:** `npm run build` prints no chunk-size warning.

### Task 9: Verify

- [ ] **Step 1:** `npm test` and `npm run build`.
- [ ] **Step 2:** Run the app against a copy of `data/e-baligya.sqlite` and against a new database; in the browser check shopping, region filter, checkout, address rejection, tracking map, delivery then rating, Highest Rated, seller registration, admin seller edit, seller console, a narrow screen.
- [ ] **Step 3:** Run `start.bat` and `stop.bat`.
- [ ] **Step 4:** Search for leftover references to removed names; remove scratch files, temp databases, `dist/`; check `git status`.
- [ ] **Step 5:** Review the whole diff against the spec.
