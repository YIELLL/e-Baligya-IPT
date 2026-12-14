# E-Baligya

E-Baligya is a school-project marketplace with a React storefront, Express API, and local SQLite database.

## Run locally (Windows)

With Node.js 20 or newer installed, double-click `start.bat` to run the website and API. It installs dependencies when needed, creates `.env` from `.env.example` if there is none, adds the [demo accounts and records](#generated-presentation-records) on the first run, and opens `http://localhost:5173`. Double-click `stop.bat`, or close the server window, to shut both down.

To set it up by hand instead:

1. Install Node.js 20 or newer.
2. Install dependencies:

   ```powershell
   npm install
   ```

3. Create a local environment file:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

   Keep `.env` private. It is ignored by Git.

4. Start the website and API:

   ```powershell
   npm run dev
   ```

   Open `http://localhost:5173`. The API listens on `http://localhost:3001`, and local data is stored in `data/e-baligya.sqlite`.

The first startup creates the administrator account. Use username `admin` and password `admin123` from the storefront's **Admin sign in** link. These intentionally simple credentials are for local school-project use only; do not expose this setup to the public internet or use it for a real store. Customer and seller accounts require a password of at least 6 characters. Production startup still requires the administrator's `ADMIN_PASSWORD` to be at least 12 characters.

## Checkout

Checkout records an order and updates inventory. Customers choose a Province, City/Municipality, and Barangay from dependent lists served from the database, and may save the address to their address book. The API validates that the selected barangay belongs to that municipality and province, and rejects a street line that names a different city or province. The basket and checkout add one flat shipping fee, `DEFAULT_SHIPPING_FEE` in `.env` (120 pesos by default). Customers can choose COD, GCash, or Card as a payment preference; these choices are stored with the order only, and payment processing and delivery are not active.

New orders automatically appear in the administrator and relevant seller consoles. While those consoles are open, their order lists refresh every 10 seconds; the admin notification bell and seller notification banner indicate newly received orders.

## Email notifications

The server saves account-specific updates in the website's notification inbox and shows a short on-screen toast for new updates. Email is reserved for important events: order confirmations and status changes, seller-application decisions, password-reset codes and password-change alerts, administrator replies, and new support requests to the administrator. Configure SMTP in the server's private `.env` file:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASSWORD=your-smtp-password
SMTP_FROM=E-Baligya <notifications@example.com>
ADMIN_EMAIL=admin@example.com
```

Use `SMTP_SECURE=true` with an implicit-TLS SMTP endpoint, commonly port 465; use `false` with STARTTLS, commonly port 587. `SMTP_USER` and `SMTP_PASSWORD` may both be blank for relays that do not require authentication. The customer delivery email is used for order updates. Without a complete SMTP configuration, emails are skipped and the server warns at startup; persistent notifications remain available in the website. SMTP delivery errors are logged and do not undo a successfully recorded order or message. Password reset uses three stages: request a code using the email entered at sign-in, verify the code, then choose a new password. Codes expire after 10 minutes, can be attempted up to five times, and are stored only as a server-keyed hash. Successful verification issues a short-lived, single-use reset token; password changes invalidate existing sessions. When SMTP is not configured, the reset screen explains that email delivery is unavailable. Reset responses do not disclose whether an email belongs to an account. Customer and seller sign-in suggests and completes `@gmail.com` when omitted; enter another email provider's full address.

## Ratings and reviews

Once an order shows **Delivered**, the customer can rate each of its products from **My Orders**: taste, packaging, and freshness from 1 to 5, with an optional comment of up to 1,000 characters. Each customer has one review per product and can edit it. A product's score is the average of its reviews. Shoppers open the reviews from the product card or the product's own page, and can sort the shop by **Highest Rated**; sellers see the same scores and comments in their console.

## Data

The database is the only place the running app reads locations and products from.

- **Locations** (regions, provinces, cities or municipalities, and barangays) are copied into the database from the bundled PSGC snapshot, `server/philippine-locations.json`, when the location tables are empty.
- **Products** are copied from `server/catalog.json` only when the products table is empty. A product's region and island group come from its province. Catalog photos are files in `public/catalog-photos`, and each product stores the path to its photo.
- **Existing databases** are upgraded in place when the app starts: Maguindanao del Sur is renamed to Maguindanao, city names take their official spelling, the sample products get a province, photo path, and description (only where the description is still the placeholder), and the separate region and island columns on products are removed. Back up `data/e-baligya.sqlite` first if you want to be able to go back.

## Generated presentation records

`start.bat` adds generated marketplace activity to the local SQLite database the first time it runs, and leaves an already seeded database unchanged. To add it by hand, or to move the 30-day window up to today, run this from the project folder. Running it again resets the seeded accounts' passwords and the seeded sellers' store details.

```powershell
npm run seed:records
```

The script is repeatable and adds no catalog products. It removes only old generated product rows from earlier seed versions, preserves existing catalog entries, and links unowned products to the matching regional seller without changing products already assigned to another seller. It creates five customer accounts, generated order records across the 30-day window ending today, and sample reviews on delivered generated orders. A database seeded before reviews existed gets the sample reviews the next time `start.bat` runs. Reviews that someone has edited are never replaced. Dashboard totals are illustrative; the transactions, seller identities, customer details, and addresses are fictional. No payments or deliveries are real, and the seeded sellers have no verification documents. Seeded seller login addresses are not monitored mailboxes; configure real recipient addresses and SMTP before relying on email notifications.

Seller login IDs and passwords:

| Region | Username | Password |
|---|---|---|
| NCR | `ncr@gmail.com` | `ncr123` |
| CAR | `car@gmail.com` | `car123` |
| Region I | `region1@gmail.com` | `region1` |
| Region II | `region2@gmail.com` | `region2` |
| Region III | `region3@gmail.com` | `region3` |
| Region IV-A | `region4a@gmail.com` | `region4a` |
| Region IV-B | `region4b@gmail.com` | `region4b` |
| Region V | `region5@gmail.com` | `region5` |
| Region VI | `region6@gmail.com` | `region6` |
| Region VII | `region7@gmail.com` | `region7` |
| Region VIII | `region8@gmail.com` | `region8` |
| Region IX | `region9@gmail.com` | `region9` |
| Region X | `region10@gmail.com` | `region10` |
| Region XI | `region11@gmail.com` | `region11` |
| Region XII | `region12@gmail.com` | `region12` |
| Region XIII | `region13@gmail.com` | `region13` |
| BARMM | `barmm@gmail.com` | `barmm123` |

Customer login IDs are `customer1@example.test` through `customer5@example.test`, with password `Shopper123!`. These are login IDs, not mailboxes. The seeding command refuses production and PostgreSQL databases.

## Seller console

Register through the account dialog as an **MSME seller**. Choose a province, city or municipality, and barangay from the same lists checkout uses; published products inherit this location from the seller profile. Upload a business permit and a government-issued ID as PDF, JPG, or PNG files (up to 5 MB each). The documents are stored outside the public web directory and only an authenticated administrator can download them from **MSME Partners** to review the application. For this school project, use generated or redacted documents rather than real identity documents. Before any public/production use, add appropriate encryption, retention/deletion controls, audit logging, and a privacy notice.

An administrator must approve the application in **MSME Partners**; admins can open **View / edit** to review and correct the seller’s name, contact details, store name, and location, or set a new seller password. Location and store-name corrections also update that seller’s existing product listings. On approval, unowned catalog listings in the seller’s region are linked to that seller so customers can contact an available regional seller. After approval, sign out and back in to open the seller console. Sellers can publish products with an optional JPG, PNG, or WebP image (up to 5 MB), review stock and orders, and advance their own eligible orders from Pending to Processing, Shipped, and Delivered. Uploaded product images are stored outside the public web directory under `../e-baligya-private-data/product-images` by default; set `PRODUCT_IMAGES_DIR` to use another server-side directory. For orders containing products from multiple sellers, fulfillment is tracked separately for each seller; the customer-facing order status advances as each seller progresses. Sellers also see listing counts, units ordered, open orders, and order values. The **Sales** tab filters demo orders to the last 15 days, last 30 days, or a selected date, and downloads the matching report as CSV. Report values are calculated from that seller’s items, exclude cancelled orders, and are illustrative rather than collected payments. Customers can use **Seller** on a product card to start a conversation; customers and sellers can continue the thread in their respective **Messages** and **Customer messages** inboxes. The seller inbox groups customers first, then their product conversations. Sellers can also contact the marketplace administrator from **Admin messages**; administrators answer in the **Support and seller inbox**. Customers can send a request through **Contact support**; administrators reply to registered customers in that same inbox, and replies appear in the customer’s **Messages** inbox. Guest support submissions remain visible to admins but cannot receive in-app replies. The notification bell keeps order, seller-status, and message updates available to the signed-in customer, seller, or administrator; important events are also emailed when SMTP is configured. The customer, seller, and administrator message panels use the app’s blue-and-neutral palette. Historical figures are generated and do not represent collected payments. Seller documents are kept in the private sibling directory `../e-baligya-private-data/seller-documents` by default; set `SELLER_DOCUMENTS_DIR` to use another private server-side directory.

Admins can delete a seller from **MSME Partners** after confirmation. The seller account, profile photo, and verification files are removed; their products are unpublished and unassigned, while historical orders and support or seller conversations remain. The **Support Inbox** shows conversation names in its list and opens the full chat when a conversation is selected.

Admins can manage customer accounts from **Customers**: edit name, email, and phone, set a new password, or delete an account. Deletion disables sign-in, removes the profile photo and saved addresses, and anonymizes structured account, delivery, and message-sender details. Order totals and items, reviews, and message text remain for history; the deleted account no longer appears in the customer list.

New customer support tickets require a signed-in customer and a ticket title; the customer’s name and email are attached from their account instead of entered in the form. The admin **Support Inbox** groups all tickets and conversation history into one entry per account, with in-app replies and per-ticket resolve/reopen controls. Customers can review ticket titles, replies, and resolution status in **Messages**.

## Checks

```powershell
npm test
npm run build
```
