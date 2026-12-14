# Product page design

## Intent

Each product card opens a page about that product, so shoppers can read about a delicacy before adding it to the basket. Every product detail on the page comes from the database. The page uses the site's existing styling.

## Goals

- A page per product: photo, region and island, name, rating, maker and location, description, price, quantity, Add to basket, stock status, Message seller, ratings and reviews, and a way back to the shop.
- Each product has its own address, `#product/<id>`, so refresh and the browser's Back button work.
- Buttons are locked according to stock.
- Real descriptions for the 50 catalog products.

## Non-goals

- Sizes or variations.
- A screen for editing descriptions or photos after publishing.
- New card layout or changes to what the card's own buttons do.

## Approaches

1. Page state plus a `#product/<id>` address. Refresh and Back work, no new dependency. Chosen.
2. Page state only, with no address. Smaller, but refresh and Back leave the shop in the wrong place.
3. A routing library with real paths. Cleaner addresses, but a new dependency and a rewrite of how every page is switched.

## Behaviour

- Clicking a card's photo or name opens the page. Rating, Seller, and Add on the card work as before.
- Out of stock: the quantity controls and Add to basket are disabled. The existing suggestion of another product stays available.
- Limited stock: the quantity cannot exceed the stock left after what is already in the basket. When the basket holds all of it, the controls are disabled.
- Adding and messaging need a signed-in customer, as on the cards.
- A product that is missing or no longer active shows a "not found" state with a way back to the shop.

## Data

Product details come from `/api/products`, ratings and reviews from `/api/products/:productId/reviews`. Descriptions are stored in `server/catalog.json` for new databases. Existing databases get them on startup, only where the description is still the placeholder "<name> from <province>.", so edited descriptions are kept.

## Left to the builder

Component boundaries, spacing and responsive layout, within the existing Tailwind styles.
