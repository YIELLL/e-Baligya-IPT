# Product Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Use `ui-ux-pro-max:ui-ux-pro-max` for the interface work. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each product card opens a page about that product, with buttons locked according to stock.

**Architecture:** `App.jsx` gets one more view, `product`, driven by the `#product/<id>` address. The page and its quantity stepper are their own components; address and stock rules are pure functions with tests. Product details come from the catalog already loaded from `/api/products`.

**Tech Stack:** React 19, Tailwind 3, Express, Knex (SQLite), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-14-product-page-design.md`

## Global Constraints

- Existing Tailwind styles and wording; no new dependencies.
- No product detail written into the interface; all of it comes from the database.
- Touch targets at least 44px (`min-h-11`); disabled controls use `disabled:cursor-not-allowed disabled:opacity-50`.
- Commit only when the user asks.

## Review Focus

- Unknown id in the address: "Product not found." state (browser check). Malformed id: the shop, no crash (Task 2 test).
- Typed quantity that is blank, negative, decimal or above stock: kept within stock (Task 2 test).
- Basket already holds all the stock, or more than the stock: nothing more can be added (Task 2 test).
- Refresh on a product page: stays on that page and shows loading until the catalog arrives (browser check).
- Back after leaving a product page through the header: returns to the product (browser check).

---

### Task 1: Product descriptions

**Files:** Modify `server/catalog.json` (`description` of all 50 products), `server/upgrade.js` (`fillSampleProducts`). Test `test/upgrade.test.js`, `test/locations.test.js`.

**Interfaces:** Produces descriptions on `/api/products` items.

- [ ] Change the tests: a placeholder description becomes the catalog description; a seller-written one is kept; every catalog product has a description other than the placeholder.
- [ ] Run `node --test test/upgrade.test.js test/locations.test.js`; expect failures.
- [ ] Write the descriptions, and set `changes.description = sample.description` when the saved one equals `<name> from <province>.`.
- [ ] Run the same tests; expect pass.

### Task 2: Address and stock rules

**Files:** Create `src/productPage.js`, `test/product-page.test.js`.

**Interfaces:** Produces `productHash(id): string`, `productIdFromHash(hash): string` (`''` when not a product address), `purchasableQuantity(stock, inCart): number`, `clampQuantity(value, max): number` (0 when `max` is 0).

- [ ] Write the tests, run them, expect failure, implement, run them, expect pass.

### Task 3: Product page

**Files:** Create `src/ProductPage.jsx`, `src/QuantityStepper.jsx`, `src/useProductRoute.js`, `src/productDisplay.js` (`FALLBACK_IMAGE`, `formatPeso`, `formatProductLocation`, moved from `App.jsx`). Modify `src/App.jsx`.

**Interfaces:**
- `useProductRoute(view, setView)` returns `{ productId, rememberShopPosition(event), closeProduct() }`.
- `ProductPage({ product, status, inCart, onBack, onRetry, onAdd(product, quantity), onContactSeller(product) })`.
- `addToCart(product, quantity = 1)`.

- [ ] Build the components and hook; initial view is `product` when the address names one.
- [ ] Link the card photo and name to `productHash(product.id)`; other card buttons unchanged.
- [ ] Run `npm test` and `npm run build`; expect pass.

### Task 4: Browser check

- [ ] Run the app on a copy of the database in a temporary folder, with one product at stock 0 and one at stock 2.
- [ ] Check in stock, out of stock, basket at the limit, unknown id, refresh, Back, and a narrow screen.
- [ ] Stop the servers and delete the temporary files.
