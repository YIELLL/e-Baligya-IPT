import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, initializeDatabase } from './database.js';
import { findProvince, listBarangayNames } from './locations.js';
import { assignUnownedRegionalProducts } from './regional-products.js';
import { addSampleReviews } from './sample-reviews.js';

const SHIPPING_FEE = Number.parseInt(process.env.DEFAULT_SHIPPING_FEE || '120', 10);
const sellers = [
  { loginName: 'ncr', province: 'Metro Manila', city: 'Manila' },
  { loginName: 'car', province: 'Benguet', city: 'Baguio City' },
  { loginName: 'region1', province: 'Pangasinan', city: 'Dagupan City' },
  { loginName: 'region2', province: 'Cagayan', city: 'Tuguegarao City' },
  { loginName: 'region3', province: 'Pampanga', city: 'Angeles City' },
  { loginName: 'region4a', province: 'Batangas', city: 'Batangas City' },
  { loginName: 'region4b', province: 'Palawan', city: 'Puerto Princesa City' },
  { loginName: 'region5', province: 'Albay', city: 'Legazpi City' },
  { loginName: 'region6', province: 'Iloilo', city: 'Iloilo City' },
  { loginName: 'region7', province: 'Cebu', city: 'Cebu City' },
  { loginName: 'region8', province: 'Leyte', city: 'Tacloban City' },
  { loginName: 'region9', province: 'Zamboanga del Sur', city: 'Pagadian City' },
  { loginName: 'region10', province: 'Misamis Oriental', city: 'Cagayan de Oro City' },
  { loginName: 'region11', province: 'Davao del Sur', city: 'Digos City' },
  { loginName: 'region12', province: 'South Cotabato', city: 'Koronadal City' },
  { loginName: 'region13', province: 'Agusan del Norte', city: 'Butuan City' },
  { loginName: 'barmm', province: 'Maguindanao del Norte', city: 'Cotabato City' }
];
const customers = [
  'Customer One',
  'Customer Two',
  'Customer Three',
  'Customer Four',
  'Customer Five'
];
const CUSTOMER_PASSWORD = 'Shopper123!';

const dateKey = (date) => [
  date.getUTCFullYear(),
  String(date.getUTCMonth() + 1).padStart(2, '0'),
  String(date.getUTCDate()).padStart(2, '0')
].join('-');

const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

if (process.env.NODE_ENV === 'production' || process.env.DB_CLIENT === 'pg') {
  throw new Error('Presentation-data seeding is restricted to the local SQLite school-project database.');
}

async function ensureUser(trx, { email, previousEmails = [], legacyNames = [], role, name, phone, passwordHash }) {
  const existing = await trx('users').where({ email }).first();
  const previousAccounts = [];
  for (const previousEmail of previousEmails) {
    const previousAccount = await trx('users').where({ email: previousEmail }).first();
    if (previousAccount) previousAccounts.push(previousAccount);
  }
  const previousIds = new Set(previousAccounts.map((account) => account.id));
  if ((existing && [...previousIds].some((id) => id !== existing.id)) || previousIds.size > 1) {
    throw new Error(`The login ${email} is already in use.`);
  }
  const account = existing || previousAccounts[0];
  if (account) {
    if (account.role !== role) throw new Error(`The login ${email} is assigned to another account type.`);
    if (existing && existing.name !== name && !legacyNames.includes(existing.name)) {
      throw new Error(`The login ${email} is already in use.`);
    }
    const updatedAt = new Date().toISOString();
    await trx('users').where({ id: account.id }).update({
      email,
      name,
      password_hash: passwordHash,
      updated_at: updatedAt
    });
    return { ...account, email, name, role };
  }

  const user = {
    id: randomUUID(),
    email,
    name,
    phone,
    password_hash: passwordHash,
    role,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  await trx('users').insert(user);
  return user;
}

async function hasPresentationRecords() {
  const order = await db('orders').where('id', 'like', 'demo-order-%').first();
  const seller = await db('users')
    .whereIn('email', sellers.map(({ loginName }) => `${loginName}@gmail.com`))
    .first();
  return Boolean(order && seller);
}

async function run() {
  await initializeDatabase();
  // Reseeding resets seeded passwords and seller details, so automatic runs only fill a gap.
  if (process.argv.includes('--if-missing') && await hasPresentationRecords()) {
    if (!(await db('reviews').where('id', 'like', 'demo-review-%').first())) await db.transaction(addSampleReviews);
    return;
  }
  const customerPasswordHash = await bcrypt.hash(CUSTOMER_PASSWORD, 12);
  const now = new Date();
  const endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 30);
  const todayKey = dateKey(endDate);
  const seeded = { linkedProducts: 0, orders: 0, reviews: 0 };

  await db.transaction(async (trx) => {
    const sellerAccounts = [];
    for (let index = 0; index < sellers.length; index += 1) {
      const { loginName, province, city } = sellers[index];
      const { region } = await findProvince(trx, province);
      const barangays = await listBarangayNames(trx, province, city);
      const barangay = barangays.find((name) => /poblacion/i.test(name)) || barangays[0];
      const identifier = slug(region);
      const storeName = `${region} Pasalubong House`;
      const user = await ensureUser(trx, {
        email: `${loginName}@gmail.com`,
        previousEmails: [`${loginName}@example.test`, `seller.${identifier}@demo.test`],
        role: 'seller',
        name: `Regional Seller - ${region}`,
        phone: `0917${String(1000000 + index).padStart(7, '0')}`,
        passwordHash: await bcrypt.hash(loginName.length > 5 ? loginName : `${loginName}123`, 12)
      });

      let profile = await trx('seller_profiles').where({ user_id: user.id }).first();
      if (!profile) {
        profile = {
          user_id: user.id,
          store_name: storeName,
          business_name: storeName,
          province,
          city,
          barangay,
          status: 'approved',
          created_at: now.toISOString(),
          updated_at: now.toISOString()
        };
        await trx('seller_profiles').insert(profile);
      } else {
        profile = {
          ...profile,
          store_name: storeName,
          business_name: storeName,
          province,
          city,
          barangay,
          status: 'approved',
          updated_at: now.toISOString()
        };
        await trx('seller_profiles').where({ user_id: user.id }).update({
          store_name: profile.store_name,
          business_name: profile.business_name,
          province: profile.province,
          city: profile.city,
          barangay: profile.barangay,
          status: profile.status,
          updated_at: profile.updated_at
        });
      }

      let product = await trx('products')
        .whereIn('province', trx('provinces').where({ region_code: region }).select('name'))
        .where({ seller_user_id: user.id })
        .whereNot('id', 'like', 'demo-product-%')
        .first();
      const linkedProducts = await assignUnownedRegionalProducts(trx, region, user.id, storeName);
      seeded.linkedProducts += linkedProducts.length;
      if (!product) product = linkedProducts[0];
      if (!product) throw new Error(`No existing catalog product is available for ${region}.`);
      sellerAccounts.push({ user, profile, product });
    }

    const customerAccounts = [];
    for (let index = 0; index < customers.length; index += 1) {
      const user = await ensureUser(trx, {
        email: `customer${index + 1}@example.test`,
        previousEmails: [
          `customer${index + 1}@example.test`,
          `customer.${String(index + 1).padStart(2, '0')}@demo.test`
        ],
        legacyNames: [
          `Sample Shopper ${['One', 'Two', 'Three', 'Four', 'Five'][index]}`,
          `Demo Shopper ${['One', 'Two', 'Three', 'Four', 'Five'][index]}`
        ],
        role: 'customer',
        name: customers[index],
        phone: `0918${String(1000000 + index).padStart(7, '0')}`,
        passwordHash: customerPasswordHash
      });
      customerAccounts.push(user);
    }

    const statuses = ['delivered', 'delivered', 'delivered', 'shipped', 'processing', 'pending'];
    for (const date = new Date(startDate); date <= endDate; date.setUTCDate(date.getUTCDate() + 1)) {
      const dayIndex = Math.round((date - startDate) / 86400000);
      const dateString = dateKey(date);
      const compactDate = dateString.replaceAll('-', '');
      const ordersToday = 3 + (dayIndex % 3);

      for (let index = 0; index < ordersToday; index += 1) {
        const orderNumber = `EB-ORD-${compactDate}-${String(index + 1).padStart(2, '0')}`;
        const orderId = `demo-order-${compactDate}-${String(index + 1).padStart(2, '0')}`;
        const sellerIndex = (dayIndex * 3 + index * 5) % sellerAccounts.length;
        const seller = sellerAccounts[sellerIndex];
        const customerIndex = (dayIndex + index * 2) % customerAccounts.length;
        const customer = customerAccounts[customerIndex];
        const quantity = 1 + ((dayIndex + index) % 3);
        const subtotal = seller.product.price * quantity;
        const address = JSON.stringify({
          name: customer.name,
          phone: customer.phone,
          email: customer.email,
          address: '100 Market Road',
          city: seller.profile.city,
          province: seller.profile.province,
          deliveryNotes: 'Presentation record only; do not fulfill.'
        });
        const existingOrder = await trx('orders').where({ id: orderId }).first();
        if (existingOrder) {
          const item = await trx('order_items').where({ order_id: orderId }).first();
          if (!item) throw new Error(`Recorded order ${orderNumber} has no order item.`);
          const currentSubtotal = seller.product.price * item.quantity;
          await trx('order_items').where({ order_id: orderId }).update({
            product_id: seller.product.id,
            seller_user_id: seller.user.id,
            name: seller.product.name,
            maker: seller.product.maker,
            unit_price: seller.product.price
          });
          await trx('orders').where({ id: orderId }).update({
            order_number: orderNumber,
            customer_user_id: customer.id,
            delivery_address: address,
            subtotal: currentSubtotal,
            total: currentSubtotal + existingOrder.shipping_fee
          });
          await trx('seller_order_statuses').where({ order_id: orderId }).delete();
          await trx('seller_order_statuses').insert({
            order_id: orderId,
            seller_user_id: seller.user.id,
            status: existingOrder.status,
            updated_at: existingOrder.updated_at
          });
          continue;
        }

        const isCancelled = (dayIndex * 5 + index) % 31 === 0;
        const ageInDays = endDate.getTime() - date.getTime();
        const status = isCancelled
          ? 'cancelled'
          : ageInDays > 3 * 86400000
            ? 'delivered'
            : statuses[(dayIndex + index) % statuses.length];
        const scheduledAt = Date.UTC(
          date.getUTCFullYear(),
          date.getUTCMonth(),
          date.getUTCDate(),
          1 + index,
          0,
          0
        );
        const createdAt = new Date(dateString === todayKey
          ? Math.min(scheduledAt, now.getTime() - 60000)
          : scheduledAt).toISOString();
        await trx('orders').insert({
          id: orderId,
          order_number: orderNumber,
          customer_user_id: customer.id,
          status,
          payment_status: 'demo',
          payment_method: 'demo',
          delivery_address: address,
          subtotal,
          shipping_fee: SHIPPING_FEE,
          total: subtotal + SHIPPING_FEE,
          created_at: createdAt,
          updated_at: createdAt
        });
        await trx('order_items').insert({
          id: `demo-item-${compactDate}-${String(index + 1).padStart(2, '0')}`,
          order_id: orderId,
          product_id: seller.product.id,
          seller_user_id: seller.user.id,
          name: seller.product.name,
          maker: seller.product.maker,
          unit_price: seller.product.price,
          quantity
        });
        await trx('seller_order_statuses').insert({
          order_id: orderId,
          seller_user_id: seller.user.id,
          status,
          updated_at: createdAt
        });
        seeded.orders += 1;
      }
    }
    await trx('products').where('id', 'like', 'demo-product-%').delete();
    seeded.reviews = await addSampleReviews(trx);
  });

  console.log(`Presentation records complete: ${sellers.length} regional seller accounts, ${customers.length} customer accounts, ${seeded.linkedProducts} existing products linked to sellers, ${seeded.orders} new orders, ${seeded.reviews} new sample reviews, 0 products added.`);
  console.log(`Date range: ${dateKey(startDate)} through ${dateKey(endDate)}. Regional seller password: region name (e.g. region8); customer password: ${CUSTOMER_PASSWORD}.`);
  console.log('Regional seller login IDs use region-style names at @gmail.com. No mailboxes or email delivery are configured.');
  console.log('These generated records are fictional; no payments or fulfillment are real.');
}

run()
  .catch((error) => {
    console.error('Presentation-data seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
