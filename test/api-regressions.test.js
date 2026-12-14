import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import bcrypt from 'bcryptjs';

const sqlitePath = path.join(tmpdir(), `e-baligya-regressions-${randomUUID()}.sqlite`);
process.env.SQLITE_PATH = sqlitePath;
process.env.SELLER_DOCUMENTS_DIR = path.join(tmpdir(), `e-baligya-regression-documents-${randomUUID()}`);
process.env.PRODUCT_IMAGES_DIR = path.join(tmpdir(), `e-baligya-regression-images-${randomUUID()}`);
process.env.PROFILE_IMAGES_DIR = path.join(tmpdir(), `e-baligya-regression-profile-images-${randomUUID()}`);
process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough';
process.env.APP_ORIGIN = 'http://localhost:5173';

const [{ db, initializeDatabase }, { default: app }] = await Promise.all([
  import('../server/database.js'),
  import('../server/app.js')
]);

const password = 'regression-password';
const deliveryAddress = {
  name: 'Regression Customer',
  phone: '09171234567',
  address: '1 Test Street',
  barangay: 'Lahug',
  city: 'Cebu City',
  province: 'Cebu'
};

let server;
let baseUrl;
let adminCookie;
let customerCookie;

async function request(pathname, { cookie, body, rawBody, method } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined || rawBody !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}/api${pathname}`, {
    method,
    headers,
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body))
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) : null,
    cookie: response.headers.get('set-cookie')?.split(';')[0]
  };
}

async function createUser(role, email, extra = {}) {
  const id = randomUUID();
  const now = new Date().toISOString();
  await db('users').insert({
    id,
    email,
    name: `Regression ${role}`,
    phone: '09171234567',
    password_hash: await bcrypt.hash(password, 4),
    role,
    created_at: now,
    updated_at: now,
    ...extra
  });
  return id;
}

async function createSeller(email, province, status) {
  const id = await createUser('seller', email, { first_name: 'Before', last_name: 'Edit' });
  const now = new Date().toISOString();
  await db('seller_profiles').insert({
    user_id: id,
    store_name: 'Regression Store',
    business_name: 'Regression Store',
    province,
    city: 'Tacloban City',
    barangay: 'Barangay 103',
    status,
    created_at: now,
    updated_at: now
  });
  return id;
}

const login = (email, attempt = password) => request('/auth/login', { method: 'POST', body: { email, password: attempt } });

before(async () => {
  await db.schema.createTable('seller_messages', (table) => {
    table.string('id', 36).primary();
    table.string('thread_id', 36).notNullable();
    table.string('seller_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
    table.string('customer_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
    table.string('product_id', 80).nullable().references('products.id').onDelete('SET NULL');
    table.string('product_name', 180).notNullable();
    table.string('sender_role', 20).notNullable();
    table.string('sender_name', 160).notNullable();
    table.string('sender_email', 254).notNullable();
    table.text('message').notNullable();
    table.string('read_at', 40).nullable();
    table.string('created_at', 40).notNullable();
  });
  await initializeDatabase();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  await createUser('admin', 'regression-admin@example.test');
  await createUser('customer', 'regression-customer@example.test');
  adminCookie = (await login('regression-admin@example.test')).cookie;
  customerCookie = (await login('regression-customer@example.test')).cookie;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.destroy();
  for (const suffix of ['', '-shm', '-wal']) rmSync(`${sqlitePath}${suffix}`, { force: true });
  rmSync(process.env.SELLER_DOCUMENTS_DIR, { recursive: true, force: true });
  rmSync(process.env.PRODUCT_IMAGES_DIR, { recursive: true, force: true });
  rmSync(process.env.PROFILE_IMAGES_DIR, { recursive: true, force: true });
});

test('malformed JSON is reported as a bad request', async () => {
  const result = await request('/auth/login', { method: 'POST', rawBody: '{"email":' });
  assert.equal(result.response.status, 400);
});

test('checkout rejects a null basket entry as invalid input', async () => {
  const result = await request('/orders/checkout', {
    method: 'POST',
    cookie: customerCookie,
    body: { items: [null], deliveryAddress }
  });

  test('admin deletion removes a seller account but retains unpublished products and historical conversations', async () => {
    const email = 'regression-delete-seller@example.test';
    const sellerId = await createSeller(email, 'Leyte', 'approved');
    const sellerCookie = (await login(email)).cookie;
    const customerId = (await db('users').where({ email: 'regression-customer@example.test' }).first()).id;
    const productId = 'regression-delete-seller-product';
    const now = new Date().toISOString();
    const profileImage = `${randomUUID()}.webp`;
    const documentName = `${randomUUID()}.pdf`;
    mkdirSync(process.env.PROFILE_IMAGES_DIR, { recursive: true });
    mkdirSync(process.env.SELLER_DOCUMENTS_DIR, { recursive: true });
    writeFileSync(path.join(process.env.PROFILE_IMAGES_DIR, profileImage), 'profile image');
    writeFileSync(path.join(process.env.SELLER_DOCUMENTS_DIR, documentName), 'seller document');
    await db('users').where({ id: sellerId }).update({ profile_image: profileImage });
    await db('products').insert({
      id: productId,
      name: 'Deletion test product',
      maker: 'Regression Store',
      province: 'Leyte',
      city: 'Tacloban City',
      barangay: 'Barangay 103',
      price: 100,
      stock: 5,
      badge: '',
      description: 'Historical product listing',
      image: '',
      status: 'active',
      seller_user_id: sellerId,
      created_at: now,
      updated_at: now
    });
    await db('seller_documents').insert({
      id: randomUUID(),
      seller_user_id: sellerId,
      document_type: 'businessPermit',
      storage_name: documentName,
      mime_type: 'application/pdf',
      created_at: now
    });

    const orderId = randomUUID();
    await db('orders').insert({
      id: orderId,
      order_number: `REG-${randomUUID().slice(0, 8)}`,
      customer_user_id: customerId,
      status: 'processing',
      payment_status: 'demo',
      payment_method: 'cod',
      delivery_address: JSON.stringify(deliveryAddress),
      subtotal: 100,
      shipping_fee: 0,
      total: 100,
      created_at: now,
      updated_at: now
    });
    await db('order_items').insert({
      id: randomUUID(),
      order_id: orderId,
      product_id: productId,
      seller_user_id: sellerId,
      name: 'Deletion test product',
      maker: 'Regression Store',
      unit_price: 100,
      quantity: 1
    });
    await db('seller_order_statuses').insert({
      order_id: orderId,
      seller_user_id: sellerId,
      status: 'processing',
      updated_at: now
    });

    const sellerThreadId = randomUUID();
    await db('seller_messages').insert({
      id: randomUUID(),
      thread_id: sellerThreadId,
      seller_user_id: sellerId,
      customer_user_id: customerId,
      product_id: productId,
      product_name: 'Deletion test product',
      sender_role: 'customer',
      sender_name: 'Regression Customer',
      sender_email: 'regression-customer@example.test',
      message: 'Keep this conversation as history.',
      created_at: now
    });
    const supportThreadId = randomUUID();
    await db('support_messages').insert({
      id: randomUUID(),
      thread_id: supportThreadId,
      sender_user_id: sellerId,
      sender_role: 'seller',
      sender_name: 'Regression seller',
      sender_email: email,
      order_reference: null,
      message: 'Keep this support thread as history.',
      read_at: null,
      created_at: now
    });

    const unauthenticatedDelete = await request(`/admin/sellers/${sellerId}`, { method: 'DELETE' });
    assert.equal(unauthenticatedDelete.response.status, 401);
    const forbiddenDelete = await request(`/admin/sellers/${sellerId}`, { method: 'DELETE', cookie: customerCookie });
    assert.equal(forbiddenDelete.response.status, 403);

    const deletedSeller = await request(`/admin/sellers/${sellerId}`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(deletedSeller.response.status, 200);
    assert.equal(await db('users').where({ id: sellerId }).first(), undefined);
    assert.equal(await db('seller_profiles').where({ user_id: sellerId }).first(), undefined);
    assert.deepEqual(await db('products').where({ id: productId }).select('seller_user_id', 'status'), [{
      seller_user_id: null,
      status: 'suspended'
    }]);
    assert.equal((await db('orders').where({ id: orderId }).first()).status, 'processing');
    assert.equal((await db('order_items').where({ order_id: orderId }).first()).seller_user_id, null);
    assert.equal(await db('seller_order_statuses').where({ seller_user_id: sellerId }).first(), undefined);
    assert.equal((await db('seller_messages').where({ thread_id: sellerThreadId }).first()).seller_user_id, null);
    const retainedSupportMessage = await db('support_messages').where({ thread_id: supportThreadId }).first();
    assert.equal(retainedSupportMessage.sender_user_id, null);
    assert.equal(retainedSupportMessage.message, 'Keep this support thread as history.');
    assert.equal(await db('seller_documents').where({ seller_user_id: sellerId }).first(), undefined);
    assert.equal(existsSync(path.join(process.env.SELLER_DOCUMENTS_DIR, documentName)), false);
    assert.equal(existsSync(path.join(process.env.PROFILE_IMAGES_DIR, profileImage)), false);
    assert.equal((await request('/auth/me', { cookie: sellerCookie })).body.user, null);
  });
  assert.equal(result.response.status, 400);
});

test('approving a seller labels the assigned regional products with the store name', async () => {
  const sellerId = await createSeller('regression-pending@example.test', 'Leyte', 'pending');
  const approval = await request(`/admin/sellers/${sellerId}/status`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'approved' }
  });
  assert.equal(approval.response.status, 200);
  const assigned = await db('products').where({ seller_user_id: sellerId });
  assert.ok(assigned.length > 0);
  assert.deepEqual([...new Set(assigned.map((product) => product.maker))], ['Regression Store']);
});

test('an admin rename updates the first and last name the seller sees', async () => {
  const sellerId = await createSeller('regression-rename@example.test', 'Bohol', 'approved');
  const update = await request(`/admin/sellers/${sellerId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: {
      name: 'Maria Dela Cruz',
      email: 'regression-rename@example.test',
      phone: '09171234567',
      storeName: 'Regression Store',
      province: 'Bohol',
      city: 'Tagbilaran City',
      barangay: 'Poblacion II'
    }
  });
  assert.equal(update.response.status, 200);
  const seller = await login('regression-rename@example.test');
  assert.equal(seller.body.user.firstName, 'Maria');
  assert.equal(seller.body.user.lastName, 'Dela Cruz');
});

test('seller registration rejects a barangay that is not official', async () => {
  const body = new FormData();
  for (const [field, value] of Object.entries({
    name: 'Regression Applicant',
    email: 'regression-applicant@example.test',
    phone: '09171234567',
    password,
    role: 'seller',
    storeName: 'Applicant Store',
    province: 'Leyte',
    city: 'Tacloban City',
    barangay: 'Not a barangay'
  })) body.append(field, value);
  body.append('businessPermit', new Blob(['%PDF-1.7 permit']), 'permit.pdf');
  body.append('governmentId', new Blob(['%PDF-1.7 identification']), 'id.pdf');
  const response = await fetch(`${baseUrl}/api/auth/register`, { method: 'POST', body });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /barangay/);
});

const sellerDetails = (email, overrides) => ({
  name: 'Before Edit',
  email,
  phone: '09171234567',
  storeName: 'Renamed Store',
  province: 'Leyte',
  city: 'Tacloban City',
  barangay: 'Poblacion',
  ...overrides
});

test('an admin edit that keeps the location accepts a saved value that is not listed', async () => {
  const email = 'regression-unlisted@example.test';
  const sellerId = await createSeller(email, 'Leyte', 'approved');
  await db('seller_profiles').where({ user_id: sellerId }).update({ barangay: 'Poblacion' });
  const product = await db('products').where({ id: 'region-viii-3' }).first();
  await db('products').where({ id: product.id }).update({ seller_user_id: sellerId });

  const update = await request(`/admin/sellers/${sellerId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: sellerDetails(email)
  });
  assert.equal(update.response.status, 200);
  const edited = await db('products').where({ id: product.id }).first();
  assert.equal(edited.maker, 'Renamed Store');
  assert.equal(edited.province, 'Samar');
  assert.equal(edited.barangay, product.barangay);
  await db('products').where({ id: product.id }).update({ seller_user_id: null, maker: product.maker });
});

test('an admin edit that changes the location needs an official one', async () => {
  const email = 'regression-moved@example.test';
  const sellerId = await createSeller(email, 'Leyte', 'approved');
  const update = await request(`/admin/sellers/${sellerId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: sellerDetails(email, { city: 'Nowhere City' })
  });
  assert.equal(update.response.status, 400);
  assert.equal(update.body.error, 'Choose a valid business province, city or municipality, and barangay.');
});

test('checkout and saved addresses reject a street address naming another city', async () => {
  const misplaced = { ...deliveryAddress, address: '22 Ayala Ave Makati' };
  const checkout = await request('/orders/checkout', {
    method: 'POST',
    cookie: customerCookie,
    body: { items: [{ productId: 'car-1', quantity: 1 }], deliveryAddress: misplaced }
  });
  assert.equal(checkout.response.status, 400);
  assert.match(checkout.body.error, /mentions Makati/);
  const saved = await request('/addresses', { method: 'POST', cookie: customerCookie, body: misplaced });
  assert.equal(saved.response.status, 400);
  assert.match(saved.body.error, /mentions Makati/);
});

test('customers can update and delete saved addresses without affecting another account', async () => {
  const email = 'regression-address-book@example.test';
  const customerId = await createUser('customer', email);
  const cookie = (await login(email)).cookie;
  const otherCustomerId = await createUser('customer', 'regression-other-address@example.test');
  const otherCookie = (await login('regression-other-address@example.test')).cookie;
  const firstAddress = await request('/addresses', {
    method: 'POST',
    cookie,
    body: { ...deliveryAddress, email, label: 'Home', isDefault: true }
  });
  const secondAddress = await request('/addresses', {
    method: 'POST',
    cookie,
    body: { ...deliveryAddress, email, label: 'Work', address: '2 Test Street' }
  });
  assert.equal(firstAddress.response.status, 201);
  assert.equal(secondAddress.response.status, 201);

  const updatedAddress = await request(`/addresses/${firstAddress.body.address.id}`, {
    method: 'PATCH',
    cookie,
    body: { ...deliveryAddress, email, label: 'Updated home', address: '3 Test Street', isDefault: true }
  });
  assert.equal(updatedAddress.response.status, 200);
  assert.equal(updatedAddress.body.address.address, '3 Test Street');
  assert.equal(updatedAddress.body.address.isDefault, true);

  const otherCustomerCannotEdit = await request(`/addresses/${firstAddress.body.address.id}`, {
    method: 'PATCH',
    cookie: otherCookie,
    body: { ...deliveryAddress, email: 'regression-other-address@example.test', label: 'Changed' }
  });
  assert.equal(otherCustomerCannotEdit.response.status, 404);
  const otherCustomerCannotDelete = await request(`/addresses/${firstAddress.body.address.id}`, {
    method: 'DELETE',
    cookie: otherCookie
  });
  assert.equal(otherCustomerCannotDelete.response.status, 404);

  const deletedDefault = await request(`/addresses/${firstAddress.body.address.id}`, {
    method: 'DELETE',
    cookie
  });
  assert.equal(deletedDefault.response.status, 204);
  const remainingAddresses = await request('/addresses', { cookie });
  assert.equal(remainingAddresses.body.addresses.length, 1);
  assert.equal(remainingAddresses.body.addresses[0].id, secondAddress.body.address.id);
  assert.equal(remainingAddresses.body.addresses[0].isDefault, true);
  assert.equal((await db('users').where({ id: otherCustomerId }).first()).role, 'customer');
  assert.equal((await db('customer_addresses').where({ customer_user_id: customerId }).count({ count: '*' }).first()).count, 1);
});

test('customers can update profiles and upload retrievable private profile images', async () => {
  const email = 'regression-profile@example.test';
  await createUser('customer', email);
  const cookie = (await login(email)).cookie;
  const update = await request('/auth/profile', {
    method: 'PATCH',
    cookie,
    body: {
      firstName: 'Updated',
      lastName: 'Customer',
      phone: '09271234567',
      email
    }
  });
  assert.equal(update.response.status, 200);
  assert.equal(update.body.user.name, 'Updated Customer');
  assert.equal((await request('/auth/me', { cookie })).body.user.phone, '09271234567');

  const imageBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const form = new FormData();
  for (const [field, value] of Object.entries({
    firstName: 'Updated',
    lastName: 'Customer',
    phone: '09271234567',
    email
  })) form.append(field, value);
  form.append('profilePhoto', new Blob([imageBytes], { type: 'image/png' }), 'profile.png');
  const imageUpdate = await fetch(`${baseUrl}/api/auth/profile`, {
    method: 'PATCH',
    headers: { cookie },
    body: form
  });
  assert.equal(imageUpdate.status, 200);
  const updatedUser = await imageUpdate.json();
  assert.match(updatedUser.user.profileImage, /^\/api\/profile-images\/[0-9a-f-]{36}\.png$/);

  const imageResponse = await fetch(`${baseUrl}${updatedUser.user.profileImage}`);
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get('content-type'), 'image/png');
  assert.equal(imageResponse.headers.get('cache-control'), 'private, max-age=3600');
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), imageBytes);
});

test('admins can inspect customers and safely update product inventory and availability', async () => {
  const original = await db('products').where({ id: 'car-1' }).first();
  assert.ok(original);
  const customers = await request('/admin/customers', { cookie: adminCookie });
  assert.equal(customers.response.status, 200);
  assert.ok(customers.body.customers.some((customer) => customer.email === 'regression-customer@example.test'));
  assert.equal((await request('/admin/customers', { cookie: customerCookie })).response.status, 403);

  const products = await request('/admin/products', { cookie: adminCookie });
  assert.equal(products.response.status, 200);
  assert.ok(products.body.products.some((product) => product.id === original.id));
  assert.equal((await request('/admin/products', { cookie: customerCookie })).response.status, 403);

  const update = await request(`/admin/products/${original.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { stock: original.stock + 2, price: original.price + 1, status: 'suspended' }
  });
  assert.equal(update.response.status, 200);
  const publicProducts = await request('/products');
  assert.ok(!publicProducts.body.products.some((product) => product.id === original.id));

  const invalidUpdate = await request(`/admin/products/${original.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { stock: -1 }
  });
  assert.equal(invalidUpdate.response.status, 400);
  await db('products').where({ id: original.id }).update({
    stock: original.stock,
    price: original.price,
    status: original.status
  });
});

test('sellers can update and delete only their own products', async () => {
  const sellerId = await createSeller('regression-product-owner@example.test', 'Leyte', 'approved');
  const otherSellerId = await createSeller('regression-other-product-owner@example.test', 'Leyte', 'approved');
  const sellerCookie = (await login('regression-product-owner@example.test')).cookie;
  const otherSellerCookie = (await login('regression-other-product-owner@example.test')).cookie;
  const productId = `regression-seller-product-${randomUUID()}`;
  const now = new Date().toISOString();
  await db('products').insert({
    id: productId,
    name: 'Physical store listing',
    maker: 'Regression Store',
    province: 'Leyte',
    city: 'Tacloban City',
    barangay: 'Barangay 103',
    price: 250,
    stock: 8,
    badge: '',
    description: 'Original description',
    image: '',
    status: 'active',
    seller_user_id: sellerId,
    created_at: now,
    updated_at: now
  });

  const update = await request(`/seller/products/${productId}`, {
    method: 'PATCH',
    cookie: sellerCookie,
    body: { name: 'Updated listing', price: '275', stock: '3', description: 'Updated description' }
  });
  assert.equal(update.response.status, 200);
  assert.equal(update.body.product.name, 'Updated listing');
  assert.equal(update.body.product.price, 275);
  assert.equal(update.body.product.stock, 3);
  assert.equal(update.body.product.description, 'Updated description');

  const invalidStock = await request(`/seller/products/${productId}`, {
    method: 'PATCH',
    cookie: sellerCookie,
    body: { stock: '-1' }
  });
  assert.equal(invalidStock.response.status, 400);
  assert.equal((await request(`/seller/products/${productId}`, {
    method: 'PATCH',
    cookie: otherSellerCookie,
    body: { stock: '1' }
  })).response.status, 404);
  assert.equal((await request(`/seller/products/${productId}`, {
    method: 'PATCH',
    cookie: customerCookie,
    body: { stock: '1' }
  })).response.status, 403);
  assert.equal((await request(`/seller/products/${productId}`, {
    method: 'DELETE',
    cookie: otherSellerCookie
  })).response.status, 404);

  const deletion = await request(`/seller/products/${productId}`, {
    method: 'DELETE',
    cookie: sellerCookie
  });
  assert.equal(deletion.response.status, 200);
  assert.equal(await db('products').where({ id: productId }).first(), undefined);
});

test('a delivered order cannot be cancelled or moved back', async () => {
  const product = await db('products').where({ status: 'active' }).where('stock', '>', 0).first();
  const checkout = await request('/orders/checkout', {
    method: 'POST',
    cookie: customerCookie,
    body: { items: [{ productId: product.id, quantity: 1 }], deliveryAddress }
  });
  assert.equal(checkout.response.status, 201);
  const setStatus = (status) => request(`/admin/orders/${checkout.body.order.id}/status`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status }
  });
  assert.equal((await setStatus('delivered')).response.status, 200);
  assert.equal((await setStatus('cancelled')).response.status, 409);
  assert.equal((await setStatus('pending')).response.status, 409);
  assert.equal((await db('products').where({ id: product.id }).first()).stock, product.stock - 1);
});

test('the API limit leaves room for dashboards that poll', async () => {
  const statuses = new Set();
  for (let index = 0; index < 600; index += 1) {
    statuses.add((await request('/health')).response.status);
  }
  assert.deepEqual([...statuses], [200]);
});

test('only failed sign-ins count toward the sign-in limit', async () => {
  for (let index = 0; index < 15; index += 1) {
    assert.equal((await login('regression-customer@example.test')).response.status, 200);
  }
  const failures = [];
  for (let index = 0; index < 12; index += 1) {
    failures.push((await login('regression-customer@example.test', 'wrong-password')).response.status);
  }
  assert.ok(failures.includes(401));
  assert.equal(failures.at(-1), 429);
});
