import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import bcrypt from 'bcryptjs';

const sqlitePath = path.join(tmpdir(), `e-baligya-regressions-${randomUUID()}.sqlite`);
process.env.SQLITE_PATH = sqlitePath;
process.env.SELLER_DOCUMENTS_DIR = path.join(tmpdir(), `e-baligya-regression-documents-${randomUUID()}`);
process.env.PRODUCT_IMAGES_DIR = path.join(tmpdir(), `e-baligya-regression-images-${randomUUID()}`);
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
