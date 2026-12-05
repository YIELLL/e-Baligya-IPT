import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, initializeDatabase } from './database.js';
import { assignUnownedRegionalProducts } from './regional-products.js';

const SHIPPING_FEE = Number.parseInt(process.env.DEFAULT_SHIPPING_FEE || '120', 10);
const regionLoginNames = {
  NCR: 'ncr',
  CAR: 'car',
  'Region I': 'region1',
  'Region II': 'region2',
  'Region III': 'region3',
  'Region IV-A': 'region4a',
  'Region IV-B': 'region4b',
  'Region V': 'region5',
  'Region VI': 'region6',
  'Region VII': 'region7',
  'Region VIII': 'region8',
  'Region IX': 'region9',
  'Region X': 'region10',
  'Region XI': 'region11',
  'Region XII': 'region12',
  'Region XIII': 'region13',
  BARMM: 'barmm'
};
const regions = [
  { region: 'NCR', island: 'Luzon', province: 'Metro Manila', city: 'Manila' },
  { region: 'CAR', island: 'Luzon', province: 'Benguet', city: 'Baguio City' },
  { region: 'Region I', island: 'Luzon', province: 'Pangasinan', city: 'Dagupan City' },
  { region: 'Region II', island: 'Luzon', province: 'Cagayan', city: 'Tuguegarao City' },
  { region: 'Region III', island: 'Luzon', province: 'Pampanga', city: 'Angeles City' },
  { region: 'Region IV-A', island: 'Luzon', province: 'Batangas', city: 'Batangas City' },
  { region: 'Region IV-B', island: 'Luzon', province: 'Palawan', city: 'Puerto Princesa City' },
  { region: 'Region V', island: 'Luzon', province: 'Albay', city: 'Legazpi City' },
  { region: 'Region VI', island: 'Visayas', province: 'Iloilo', city: 'Iloilo City' },
  { region: 'Region VII', island: 'Visayas', province: 'Cebu', city: 'Cebu City' },
  { region: 'Region VIII', island: 'Visayas', province: 'Leyte', city: 'Tacloban City' },
  { region: 'Region IX', island: 'Mindanao', province: 'Zamboanga del Sur', city: 'Pagadian City' },
  { region: 'Region X', island: 'Mindanao', province: 'Misamis Oriental', city: 'Cagayan de Oro City' },
  { region: 'Region XI', island: 'Mindanao', province: 'Davao del Sur', city: 'Digos City' },
  { region: 'Region XII', island: 'Mindanao', province: 'South Cotabato', city: 'Koronadal City' },
  { region: 'Region XIII', island: 'Mindanao', province: 'Agusan del Norte', city: 'Butuan City' },
  { region: 'BARMM', island: 'Mindanao', province: 'Maguindanao del Norte', city: 'Cotabato City' }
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
    .whereIn('email', Object.values(regionLoginNames).map((loginName) => `${loginName}@gmail.com`))
    .first();
  return Boolean(order && seller);
}

async function run() {
  await initializeDatabase();
  // Reseeding resets seeded passwords and seller details, so automatic runs only fill a gap.
  if (process.argv.includes('--if-missing') && await hasPresentationRecords()) return;
  const customerPasswordHash = await bcrypt.hash(CUSTOMER_PASSWORD, 12);
  const now = new Date();
  const endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 30);
  const todayKey = dateKey(endDate);
  const seeded = { linkedProducts: 0, orders: 0 };

  await db.transaction(async (trx) => {
    const sellerAccounts = [];
    for (let index = 0; index < regions.length; index += 1) {
      const location = regions[index];
      const identifier = slug(location.region);
      const loginName = regionLoginNames[location.region];
      const storeName = `${location.region} Pasalubong House`;
      const user = await ensureUser(trx, {
        email: `${loginName}@gmail.com`,
        previousEmails: [`${loginName}@example.test`, `seller.${identifier}@demo.test`],
        role: 'seller',
        name: `Regional Seller - ${location.region}`,
        phone: `0917${String(1000000 + index).padStart(7, '0')}`,
        passwordHash: await bcrypt.hash(loginName.length > 5 ? loginName : `${loginName}123`, 12)
      });

      let profile = await trx('seller_profiles').where({ user_id: user.id }).first();
      if (!profile) {
        profile = {
          user_id: user.id,
          store_name: storeName,
          business_name: storeName,
          province: location.province,
          city: location.city,
          barangay: 'Poblacion',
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
          province: location.province,
          city: location.city,
          barangay: 'Poblacion',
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
        .where({ region: location.region, seller_user_id: user.id })
        .whereNot('id', 'like', 'demo-product-%')
        .first();
      const linkedProducts = await assignUnownedRegionalProducts(trx, location.region, user.id, storeName);
      seeded.linkedProducts += linkedProducts.length;
      if (!product) product = linkedProducts[0];
      if (!product) throw new Error(`No existing catalog product is available for ${location.region}.`);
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
  });

  console.log(`Presentation records complete: ${regions.length} regional seller accounts, ${customers.length} customer accounts, ${seeded.linkedProducts} existing products linked to sellers, ${seeded.orders} new orders, 0 products added.`);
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
