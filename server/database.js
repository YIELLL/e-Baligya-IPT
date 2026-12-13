import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import knexFactory from 'knex';
import { initializeLocations } from './locations.js';
import { upgradeDatabase } from './upgrade.js';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(serverDirectory, '..');
const dbClient = process.env.DB_CLIENT || (process.env.NODE_ENV === 'production' ? 'pg' : 'better-sqlite3');

if (dbClient === 'better-sqlite3') {
  const sqlitePath = path.resolve(projectDirectory, process.env.SQLITE_PATH || 'data/e-baligya.sqlite');
  mkdirSync(path.dirname(sqlitePath), { recursive: true });
}

if (dbClient === 'pg' && !process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required when DB_CLIENT=pg.');
}

export const db = knexFactory({
  client: dbClient,
  connection: dbClient === 'pg'
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined
      }
    : { filename: path.resolve(projectDirectory, process.env.SQLITE_PATH || 'data/e-baligya.sqlite') },
  useNullAsDefault: dbClient === 'better-sqlite3',
  pool: dbClient === 'pg' ? { min: 0, max: 10 } : undefined
});

export async function initializeDatabase() {
  if (!(await db.schema.hasTable('users'))) {
    await db.schema.createTable('users', (table) => {
      table.string('id', 36).primary();
      table.string('email', 254).notNullable().unique();
      table.string('name', 160).notNullable();
      table.string('first_name', 80).notNullable().defaultTo('');
      table.string('last_name', 80).notNullable().defaultTo('');
      table.string('phone', 40).notNullable().defaultTo('');
      table.string('profile_image', 80).notNullable().defaultTo('');
      table.string('password_hash', 100).notNullable();
      table.string('role', 20).notNullable().defaultTo('customer');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
    });
  }
  if (!(await db.schema.hasColumn('users', 'profile_image'))) {
    await db.schema.alterTable('users', (table) => {
      table.string('profile_image', 80).notNullable().defaultTo('');
    });
  }
  if (!(await db.schema.hasColumn('users', 'first_name'))) {
    await db.schema.alterTable('users', (table) => {
      table.string('first_name', 80).notNullable().defaultTo('');
    });
  }
  if (!(await db.schema.hasColumn('users', 'last_name'))) {
    await db.schema.alterTable('users', (table) => {
      table.string('last_name', 80).notNullable().defaultTo('');
    });
  }
  const usersWithoutSplitNames = await db('users')
    .where((builder) => builder.whereNull('first_name').orWhere('first_name', '').orWhereNull('last_name').orWhere('last_name', ''));
  for (const user of usersWithoutSplitNames) {
    const parts = String(user.name || '').trim().split(/\s+/);
    const firstName = user.first_name || parts.shift() || '';
    const lastName = user.last_name || parts.join(' ') || '';
    await db('users').where({ id: user.id }).update({ first_name: firstName, last_name: lastName });
  }

  if (!(await db.schema.hasTable('seller_profiles'))) {
    await db.schema.createTable('seller_profiles', (table) => {
      table.string('user_id', 36).primary().references('users.id').onDelete('CASCADE');
      table.string('store_name', 160).notNullable();
      table.string('business_name', 160).notNullable().defaultTo('');
      table.string('province', 100).notNullable();
      table.string('city', 100).notNullable().defaultTo('');
      table.string('barangay', 100).notNullable().defaultTo('');
      table.string('status', 20).notNullable().defaultTo('pending');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
    });
  }

  if (!(await db.schema.hasColumn('seller_profiles', 'city'))) {
    await db.schema.alterTable('seller_profiles', (table) => {
      table.string('city', 100).notNullable().defaultTo('');
    });
  }
  if (!(await db.schema.hasColumn('seller_profiles', 'barangay'))) {
    await db.schema.alterTable('seller_profiles', (table) => {
      table.string('barangay', 100).notNullable().defaultTo('');
    });
  }

  if (!(await db.schema.hasTable('seller_documents'))) {
    await db.schema.createTable('seller_documents', (table) => {
      table.string('id', 36).primary();
      table.string('seller_user_id', 36).notNullable().references('seller_profiles.user_id').onDelete('CASCADE');
      table.string('document_type', 30).notNullable();
      table.string('storage_name', 80).notNullable().unique();
      table.string('mime_type', 80).notNullable();
      table.string('created_at', 40).notNullable();
      table.unique(['seller_user_id', 'document_type']);
    });
  }

  if (!(await db.schema.hasTable('customer_addresses'))) {
    await db.schema.createTable('customer_addresses', (table) => {
      table.string('id', 36).primary();
      table.string('customer_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
      table.string('label', 80).notNullable().defaultTo('Address');
      table.string('name', 160).notNullable();
      table.string('phone', 40).notNullable();
      table.string('email', 254).notNullable().defaultTo('');
      table.string('address', 240).notNullable();
      table.string('barangay', 100).notNullable().defaultTo('');
      table.string('city', 100).notNullable();
      table.string('province', 100).notNullable();
      table.boolean('is_default').notNullable().defaultTo(false);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.index(['customer_user_id', 'is_default']);
    });
  }
  if (!(await db.schema.hasColumn('customer_addresses', 'barangay'))) {
    await db.schema.alterTable('customer_addresses', (table) => {
      table.string('barangay', 100).notNullable().defaultTo('');
    });
  }

  if (!(await db.schema.hasTable('products'))) {
    await db.schema.createTable('products', (table) => {
      table.string('id', 80).primary();
      table.string('name', 180).notNullable();
      table.string('maker', 160).notNullable().defaultTo('');
      table.string('province', 100).notNullable();
      table.string('city', 100).notNullable().defaultTo('');
      table.string('barangay', 100).notNullable().defaultTo('');
      table.integer('price').notNullable();
      table.integer('stock').notNullable().defaultTo(0);
      table.string('badge', 80).notNullable().defaultTo('');
      table.text('description').notNullable().defaultTo('');
      table.text('image').notNullable().defaultTo('');
      table.string('status', 20).notNullable().defaultTo('active');
      table.string('seller_user_id', 36).nullable().references('users.id').onDelete('SET NULL');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.index(['status', 'province']);
      table.index(['seller_user_id']);
    });
  }

  if (!(await db.schema.hasColumn('products', 'city'))) {
    await db.schema.alterTable('products', (table) => {
      table.string('city', 100).notNullable().defaultTo('');
    });
  }
  if (!(await db.schema.hasColumn('products', 'barangay'))) {
    await db.schema.alterTable('products', (table) => {
      table.string('barangay', 100).notNullable().defaultTo('');
    });
  }

  if (!(await db.schema.hasTable('orders'))) {
    await db.schema.createTable('orders', (table) => {
      table.string('id', 36).primary();
      table.string('order_number', 40).notNullable().unique();
      table.string('customer_user_id', 36).notNullable().references('users.id');
      table.string('status', 30).notNullable();
      table.string('payment_status', 30).notNullable();
      table.string('payment_method', 40).notNullable().defaultTo('demo');
      table.text('delivery_address').notNullable();
      table.integer('subtotal').notNullable();
      table.integer('shipping_fee').notNullable();
      table.integer('total').notNullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.index(['customer_user_id', 'created_at']);
      table.index(['status', 'payment_status']);
    });
  }

  if (!(await db.schema.hasTable('order_items'))) {
    await db.schema.createTable('order_items', (table) => {
      table.string('id', 36).primary();
      table.string('order_id', 36).notNullable().references('orders.id').onDelete('CASCADE');
      table.string('product_id', 80).notNullable();
      table.string('seller_user_id', 36).nullable().references('users.id').onDelete('SET NULL');
      table.string('name', 180).notNullable();
      table.string('maker', 160).notNullable().defaultTo('');
      table.integer('unit_price').notNullable();
      table.integer('quantity').notNullable();
      table.index(['seller_user_id', 'order_id']);
    });
  }

  if (!(await db.schema.hasTable('seller_order_statuses'))) {
    await db.schema.createTable('seller_order_statuses', (table) => {
      table.string('order_id', 36).notNullable().references('orders.id').onDelete('CASCADE');
      table.string('seller_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
      table.string('status', 30).notNullable();
      table.string('updated_at', 40).notNullable();
      table.primary(['order_id', 'seller_user_id']);
      table.index(['seller_user_id', 'status']);
    });
  }

  const sellerOrders = await db('order_items')
    .join('orders', 'order_items.order_id', 'orders.id')
    .whereNotNull('order_items.seller_user_id')
    .groupBy('order_items.order_id', 'order_items.seller_user_id', 'orders.status', 'orders.updated_at')
    .select({
      orderId: 'order_items.order_id',
      sellerUserId: 'order_items.seller_user_id',
      status: 'orders.status',
      updatedAt: 'orders.updated_at'
    });
  for (let index = 0; index < sellerOrders.length; index += 200) {
    const sellerOrderStatuses = sellerOrders.slice(index, index + 200).map((sellerOrder) => ({
      order_id: sellerOrder.orderId,
      seller_user_id: sellerOrder.sellerUserId,
      status: sellerOrder.status,
      updated_at: sellerOrder.updatedAt
    }));
    await db('seller_order_statuses')
      .insert(sellerOrderStatuses)
      .onConflict(['order_id', 'seller_user_id'])
      .ignore();
  }

  if (!(await db.schema.hasTable('seller_messages'))) {
    await db.schema.createTable('seller_messages', (table) => {
      table.string('id', 36).primary();
      table.string('thread_id', 36).notNullable();
      table.string('seller_user_id', 36).nullable().references('users.id').onDelete('CASCADE');
      table.string('customer_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
      table.string('product_id', 80).nullable().references('products.id').onDelete('SET NULL');
      table.string('product_name', 180).notNullable();
      table.string('sender_role', 20).notNullable();
      table.string('sender_name', 160).notNullable();
      table.string('sender_email', 254).notNullable();
      table.text('message').notNullable();
      table.string('read_at', 40).nullable();
      table.string('created_at', 40).notNullable();
      table.index(['seller_user_id', 'created_at']);
      table.index(['seller_user_id', 'read_at']);
      table.index(['thread_id', 'created_at']);
    });
  }

  if (!(await db.schema.hasColumn('seller_messages', 'thread_id'))) {
    await db.schema.alterTable('seller_messages', (table) => {
      table.string('thread_id', 36).nullable();
      table.index(['thread_id', 'created_at']);
    });
  }
  if (!(await db.schema.hasColumn('seller_messages', 'sender_role'))) {
    await db.schema.alterTable('seller_messages', (table) => {
      table.string('sender_role', 20).notNullable().defaultTo('customer');
    });
  }
  const sellerMessageColumns = await db('seller_messages').columnInfo();
  if (sellerMessageColumns.seller_user_id?.nullable === false) {
    await db.schema.alterTable('seller_messages', (table) => {
      table.string('seller_user_id', 36).nullable().alter();
    });
  }
  await db('seller_messages').whereNull('thread_id').update({ thread_id: db.ref('id') });

  if (!(await db.schema.hasTable('support_messages'))) {
    await db.schema.createTable('support_messages', (table) => {
      table.string('id', 36).primary();
      table.string('thread_id', 36).notNullable();
      table.string('sender_user_id', 36).nullable().references('users.id').onDelete('SET NULL');
      table.string('sender_role', 20).notNullable();
      table.string('sender_name', 160).notNullable();
      table.string('sender_email', 254).notNullable();
      table.string('subject', 180).nullable();
      table.string('order_reference', 100).nullable();
      table.text('message').notNullable();
      table.string('resolved_at', 40).nullable();
      table.string('read_at', 40).nullable();
      table.string('created_at', 40).notNullable();
      table.index(['created_at']);
      table.index(['read_at']);
      table.index(['thread_id', 'created_at']);
    });
  }

  if (!(await db.schema.hasColumn('support_messages', 'thread_id'))) {
    await db.schema.alterTable('support_messages', (table) => {
      table.string('thread_id', 36).nullable();
      table.index(['thread_id', 'created_at']);
    });
  }
  if (!(await db.schema.hasColumn('support_messages', 'sender_role'))) {
    await db.schema.alterTable('support_messages', (table) => {
      table.string('sender_role', 20).notNullable().defaultTo('customer');
    });
  }
  if (!(await db.schema.hasColumn('support_messages', 'subject'))) {
    await db.schema.alterTable('support_messages', (table) => {
      table.string('subject', 180).nullable();
    });
  }
  if (!(await db.schema.hasColumn('support_messages', 'resolved_at'))) {
    await db.schema.alterTable('support_messages', (table) => {
      table.string('resolved_at', 40).nullable();
    });
  }
  await db('support_messages').whereNull('thread_id').update({ thread_id: db.ref('id') });

  if (!(await db.schema.hasTable('notifications'))) {
    await db.schema.createTable('notifications', (table) => {
      table.string('id', 36).primary();
      table.string('user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
      table.string('recipient_role', 20).nullable();
      table.string('type', 60).notNullable();
      table.string('title', 120).notNullable();
      table.string('message', 500).notNullable();
      table.string('target', 30).notNullable().defaultTo('shop');
      table.string('created_at', 40).notNullable();
      table.string('read_at', 40).nullable();
      table.index(['user_id', 'created_at']);
      table.index(['user_id', 'read_at']);
    });
  }
  if (!(await db.schema.hasColumn('notifications', 'recipient_role'))) {
    await db.schema.alterTable('notifications', (table) => {
      table.string('recipient_role', 20).nullable();
    });
  }
  for (const role of ['customer', 'seller', 'admin']) {
    await db('notifications')
      .whereNull('recipient_role')
      .whereIn('user_id', db('users').select('id').where({ role }))
      .update({ recipient_role: role });
  }

  if (!(await db.schema.hasTable('password_reset_codes'))) {
    await db.schema.createTable('password_reset_codes', (table) => {
      table.string('user_id', 36).primary().references('users.id').onDelete('CASCADE');
      table.string('code_hash', 64).notNullable();
      table.string('created_at', 40).notNullable();
      table.string('expires_at', 40).notNullable();
      table.integer('attempts').notNullable().defaultTo(0);
      table.string('verified_token_hash', 64).nullable();
      table.string('verified_token_expires_at', 40).nullable();
    });
  }
  if (!(await db.schema.hasColumn('password_reset_codes', 'verified_token_hash'))) {
    await db.schema.alterTable('password_reset_codes', (table) => {
      table.string('verified_token_hash', 64).nullable();
    });
  }
  if (!(await db.schema.hasColumn('password_reset_codes', 'verified_token_expires_at'))) {
    await db.schema.alterTable('password_reset_codes', (table) => {
      table.string('verified_token_expires_at', 40).nullable();
    });
  }

  if (!(await db.schema.hasTable('sessions'))) {
    await db.schema.createTable('sessions', (table) => {
      table.string('sid', 160).primary();
      table.text('sess').notNullable();
      table.string('expires_at', 40).notNullable();
      table.index(['expires_at']);
    });
  }

  if (!(await db.schema.hasTable('reviews'))) {
    await db.schema.createTable('reviews', (table) => {
      table.string('id', 120).primary();
      table.string('product_id', 80).notNullable().references('products.id').onDelete('CASCADE');
      table.string('customer_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
      table.string('order_id', 36).notNullable().references('orders.id').onDelete('CASCADE');
      table.integer('taste').notNullable();
      table.integer('packaging').notNullable();
      table.integer('freshness').notNullable();
      table.text('comment').notNullable().defaultTo('');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.unique(['product_id', 'customer_user_id']);
      table.index(['customer_user_id']);
    });
  }

  await initializeLocations(db);

  const catalog = JSON.parse(readFileSync(path.join(serverDirectory, 'catalog.json'), 'utf8'));
  await upgradeDatabase(db, catalog);

  const productCount = Number((await db('products').count({ count: '*' }).first()).count);
  if (productCount === 0) {
    const now = new Date().toISOString();
    await db('products').insert(catalog.map((product) => ({
      ...product,
      status: 'active',
      seller_user_id: null,
      created_at: now,
      updated_at: now
    })));
  }
}
