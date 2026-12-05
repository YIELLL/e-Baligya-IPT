import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import bcrypt from 'bcryptjs';

const sqlitePath = path.join(tmpdir(), `e-baligya-reviews-${randomUUID()}.sqlite`);
process.env.SQLITE_PATH = sqlitePath;
process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough';
process.env.APP_ORIGIN = 'http://localhost:5173';

const [{ db, initializeDatabase }, { default: app }] = await Promise.all([
  import('../server/database.js'),
  import('../server/app.js')
]);

const password = 'review-password';
const deliveryAddress = {
  name: 'Review Customer',
  phone: '09171234567',
  address: '1 Test Street',
  barangay: 'Lahug',
  city: 'Cebu City',
  province: 'Cebu'
};
const denied = 'You can review a product after an order that includes it is delivered.';
const badScores = 'Rate taste, packaging, and freshness from 1 to 5.';

let server;
let baseUrl;
let admin;
let seller;
let ana;
let ben;

async function request(pathname, { cookie, body, method } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}/api${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    cookie: response.headers.get('set-cookie')?.split(';')[0]
  };
}

async function signedIn(role, email, firstName) {
  const now = new Date().toISOString();
  await db('users').insert({
    id: randomUUID(),
    email,
    name: `${firstName} Santos`,
    first_name: firstName,
    last_name: 'Santos',
    phone: '09171234567',
    password_hash: await bcrypt.hash(password, 4),
    role,
    created_at: now,
    updated_at: now
  });
  return (await request('/auth/login', { method: 'POST', body: { email, password } })).cookie;
}

async function order(cookie, productId) {
  const checkout = await request('/orders/checkout', {
    method: 'POST',
    cookie,
    body: { items: [{ productId, quantity: 1 }], deliveryAddress }
  });
  assert.equal(checkout.status, 201);
  return checkout.body.order.id;
}

const deliver = async (orderId) => {
  const result = await request(`/admin/orders/${orderId}/status`, { method: 'PATCH', cookie: admin, body: { status: 'delivered' } });
  assert.equal(result.status, 200);
};

const review = (cookie, productId, body) => request(`/products/${productId}/review`, { method: 'PUT', cookie, body });
const scores = (taste, packaging, freshness, comment) => ({ taste, packaging, freshness, comment });
const listedProduct = async (id) => (await request('/products')).body.products.find((product) => product.id === id);

before(async () => {
  await initializeDatabase();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  admin = await signedIn('admin', 'review-admin@example.test', 'Admin');
  seller = await signedIn('seller', 'review-seller@example.test', 'Selma');
  ana = await signedIn('customer', 'review-ana@example.test', 'Ana');
  ben = await signedIn('customer', 'review-ben@example.test', 'Ben');
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.destroy();
  for (const suffix of ['', '-shm', '-wal']) rmSync(`${sqlitePath}${suffix}`, { force: true });
});

test('an unreviewed product has no score', async () => {
  const product = await listedProduct('car-2');
  assert.equal(product.rating, 0);
  assert.equal(product.reviewCount, 0);
  const reviews = await request('/products/car-2/reviews');
  assert.deepEqual(reviews.body, { summary: { rating: 0, reviewCount: 0, taste: 0, packaging: 0, freshness: 0 }, reviews: [] });
  assert.equal((await request('/products/not-a-product/reviews')).status, 404);
});

test('a product can be reviewed once the order that includes it is delivered', async () => {
  const orderId = await order(ana, 'car-1');
  const early = await review(ana, 'car-1', scores(5, 4, 3));
  assert.equal(early.status, 403);
  assert.equal(early.body.error, denied);
  assert.deepEqual((await request('/reviews/mine', { cookie: ana })).body, { reviews: [] });

  await deliver(orderId);
  const saved = await review(ana, 'car-1', scores(5, 4, 3, 'Soft and sweet.'));
  assert.equal(saved.status, 200);
  assert.equal(saved.body.review.comment, 'Soft and sweet.');
  const product = await listedProduct('car-1');
  assert.equal(product.rating, 4);
  assert.equal(product.reviewCount, 1);
});

test('submitting again edits the same review', async () => {
  assert.equal((await review(ana, 'car-1', scores(5, 5, 5, '   '))).status, 200);
  const product = await listedProduct('car-1');
  assert.equal(product.rating, 5);
  assert.equal(product.reviewCount, 1);
  assert.deepEqual((await request('/reviews/mine', { cookie: ana })).body, {
    reviews: [{ productId: 'car-1', taste: 5, packaging: 5, freshness: 5, comment: '' }]
  });
});

test('scores and comments outside the limits change nothing', async () => {
  for (const score of ['5', 0, 6, 4.5, undefined, null]) {
    const result = await review(ana, 'car-1', scores(score, 1, 1));
    assert.equal(result.status, 400, String(score));
    assert.equal(result.body.error, badScores);
  }
  const long = await review(ana, 'car-1', scores(1, 1, 1, 'a'.repeat(1001)));
  assert.equal(long.status, 400);
  assert.equal(long.body.error, 'Comments can be up to 1,000 characters.');
  assert.equal((await listedProduct('car-1')).rating, 5);
  assert.equal((await review(ana, 'car-1', scores(5, 5, 5, 'a'.repeat(1000)))).status, 200);
});

test('only a customer who received the product can review it', async () => {
  assert.equal((await review(ben, 'car-1', scores(1, 1, 1))).status, 403);
  assert.equal((await review(seller, 'car-1', scores(1, 1, 1))).status, 403);
  assert.equal((await review(undefined, 'car-1', scores(1, 1, 1))).status, 401);
  assert.equal((await review(ana, 'not-a-product', scores(1, 1, 1))).status, 404);
});

test('scores combine across reviews and only first names are shown', async () => {
  await deliver(await order(ben, 'car-1'));
  assert.equal((await review(ben, 'car-1', scores(4, 4, 3, 'Good.'))).status, 200);
  assert.equal((await listedProduct('car-1')).rating, 4.3);
  const { body } = await request('/products/car-1/reviews');
  assert.equal(body.summary.reviewCount, 2);
  assert.equal(body.summary.freshness, 4);
  assert.deepEqual(body.reviews.map((entry) => entry.reviewer), ['Ben', 'Ana']);
  assert.doesNotMatch(JSON.stringify(body), /Santos|example\.test/);
});
