import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import bcrypt from 'bcryptjs';
import { hashPasswordResetCode, hashPasswordResetToken } from '../server/password-reset.js';

const sqlitePath = path.join(tmpdir(), `e-baligya-${randomUUID()}.sqlite`);
const sellerDocumentsPath = path.join(tmpdir(), `e-baligya-documents-${randomUUID()}`);
const productImagesPath = path.join(tmpdir(), `e-baligya-product-images-${randomUUID()}`);
process.env.SQLITE_PATH = sqlitePath;
process.env.SELLER_DOCUMENTS_DIR = sellerDocumentsPath;
process.env.PRODUCT_IMAGES_DIR = productImagesPath;
process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough';
process.env.APP_ORIGIN = 'http://localhost:5173';

const [{ db, initializeDatabase }, { default: app }, { productsWithLocation }] = await Promise.all([
  import('../server/database.js'),
  import('../server/app.js'),
  import('../server/product-queries.js')
]);

let server;
let baseUrl;
const legacySellerMessageId = randomUUID();
const legacySupportMessageId = randomUUID();
const legacyAddressId = randomUUID();

before(async () => {
  await db.schema.createTable('seller_messages', (table) => {
    table.string('id', 36).primary();
    table.string('seller_user_id', 36).notNullable();
    table.string('customer_user_id', 36).notNullable();
    table.string('product_id', 80).nullable();
    table.string('product_name', 180).notNullable();
    table.string('sender_name', 160).notNullable();
    table.string('sender_email', 254).notNullable();
    table.text('message').notNullable();
    table.string('read_at', 40).nullable();
    table.string('created_at', 40).notNullable();
  });
  await db.schema.createTable('support_messages', (table) => {
    table.string('id', 36).primary();
    table.string('sender_user_id', 36).nullable();
    table.string('sender_name', 160).notNullable();
    table.string('sender_email', 254).notNullable();
    table.string('order_reference', 100).nullable();
    table.text('message').notNullable();
    table.string('read_at', 40).nullable();
    table.string('created_at', 40).notNullable();
  });
  await db.schema.createTable('customer_addresses', (table) => {
    table.string('id', 36).primary();
    table.string('customer_user_id', 36).notNullable();
    table.string('label', 80).notNullable().defaultTo('Address');
    table.string('name', 160).notNullable();
    table.string('phone', 40).notNullable();
    table.string('email', 254).notNullable().defaultTo('');
    table.string('address', 240).notNullable();
    table.string('city', 100).notNullable();
    table.string('province', 100).notNullable();
    table.boolean('is_default').notNullable().defaultTo(false);
    table.string('created_at', 40).notNullable();
    table.string('updated_at', 40).notNullable();
  });
  const legacyCreatedAt = new Date().toISOString();
  await db('seller_messages').insert({
    id: legacySellerMessageId,
    seller_user_id: randomUUID(),
    customer_user_id: randomUUID(),
    product_name: 'Legacy product message',
    sender_name: 'Legacy customer',
    sender_email: 'legacy-customer@example.test',
    message: 'Previous message',
    created_at: legacyCreatedAt
  });
  await db('support_messages').insert({
    id: legacySupportMessageId,
    sender_name: 'Legacy guest',
    sender_email: 'legacy-guest@example.test',
    message: 'Previous support request',
    created_at: legacyCreatedAt,
    read_at: legacyCreatedAt
  });
  await db('customer_addresses').insert({
    id: legacyAddressId,
    customer_user_id: randomUUID(),
    label: 'Legacy address',
    name: 'Legacy customer',
    phone: '09171234567',
    email: 'legacy-customer@example.test',
    address: '1 Old Street',
    city: 'Cebu City',
    province: 'Cebu',
    created_at: legacyCreatedAt,
    updated_at: legacyCreatedAt
  });
  await initializeDatabase();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.destroy();
  rmSync(sqlitePath, { force: true });
  rmSync(`${sqlitePath}-shm`, { force: true });
  rmSync(`${sqlitePath}-wal`, { force: true });
  rmSync(sellerDocumentsPath, { recursive: true, force: true });
  rmSync(productImagesPath, { recursive: true, force: true });
});

test('migrates legacy addresses and customer messages', async () => {
  const sellerMessage = await db('seller_messages').where({ id: legacySellerMessageId }).first();
  const supportMessage = await db('support_messages').where({ id: legacySupportMessageId }).first();
  const legacyAddress = await db('customer_addresses').where({ id: legacyAddressId }).first();
  assert.equal(sellerMessage.thread_id, legacySellerMessageId);
  assert.equal(sellerMessage.sender_role, 'customer');
  assert.equal(supportMessage.thread_id, legacySupportMessageId);
  assert.equal(supportMessage.sender_role, 'customer');
  assert.equal(legacyAddress.barangay, '');
  await db('seller_messages').where({ id: legacySellerMessageId }).delete();
  await db('support_messages').where({ id: legacySupportMessageId }).delete();
  await db('customer_addresses').where({ id: legacyAddressId }).delete();
});

async function request(pathname, { cookie, ...options } = {}) {
  const response = await fetch(`${baseUrl}/api${pathname}`, {
    ...options,
    headers: {
      ...(options.body && !(typeof FormData !== 'undefined' && options.body instanceof FormData)
        ? { 'content-type': 'application/json' }
        : {}),
      ...(cookie ? { cookie } : {}),
      ...options.headers
    },
    body: options.body
      ? typeof FormData !== 'undefined' && options.body instanceof FormData
        ? options.body
        : JSON.stringify(options.body)
      : undefined
  });
  const body = response.status === 204 ? null : await response.json();
  const setCookie = response.headers.get('set-cookie');
  return {
    response,
    body,
    cookie: setCookie ? setCookie.split(';')[0] : cookie
  };
}

test('customers can place demo orders without a payment provider', async () => {
  const guestOrders = await request('/orders');
  assert.equal(guestOrders.response.status, 401);

  const guestSupportMessage = await request('/support/messages', {
    method: 'POST',
    body: {
      subject: 'Help finding an order',
      message: 'I need help finding my order.'
    }
  });
  assert.equal(guestSupportMessage.response.status, 401);

  const tooShortPassword = await request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Short Password',
      email: 'short-password@example.test',
      phone: '09171234566',
      password: '12345',
      role: 'customer'
    }
  });
  assert.equal(tooShortPassword.response.status, 400);

  const registration = await request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Test Customer',
      email: 'test-customer@example.test',
      phone: '09171234567',
      password: '123456',
      role: 'customer'
    }
  });
  assert.equal(registration.response.status, 201);
  assert.equal(registration.body.user.role, 'customer');
  assert.ok(registration.cookie);
  assert.equal('password_hash' in registration.body.user, false);

  const currentUser = await request('/auth/me', { cookie: registration.cookie });
  assert.equal(currentUser.body.user.email, 'test-customer@example.test');

  const savedAddress = await request('/addresses', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      label: 'Home',
      name: 'Test Customer',
      phone: '09171234567',
      email: 'test-customer@example.test',
      address: '1 Test Street',
      barangay: 'Lahug',
      city: 'Cebu City',
      province: 'Cebu',
      isDefault: true
    }
  });
  assert.equal(savedAddress.response.status, 201);
  assert.equal(savedAddress.body.address.barangay, 'Lahug');
  const savedAddressList = await request('/addresses', { cookie: registration.cookie });
  assert.equal(savedAddressList.body.addresses[0].barangay, 'Lahug');

  const forbiddenAdminRequest = await request('/admin/orders', { cookie: registration.cookie });
  assert.equal(forbiddenAdminRequest.response.status, 403);
  const unauthenticatedSupportInbox = await request('/admin/support/messages');
  assert.equal(unauthenticatedSupportInbox.response.status, 401);
  const customerSupportInbox = await request('/admin/support/messages', { cookie: registration.cookie });
  assert.equal(customerSupportInbox.response.status, 403);

  const invalidSupportMessage = await request('/support/messages', {
    method: 'POST',
    cookie: registration.cookie,
    body: { subject: ' ', message: 'Please help.' }
  });
  assert.equal(invalidSupportMessage.response.status, 400);

  const customerSupportMessage = await request('/support/messages', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      subject: 'Question about my delivery',
      orderReference: 'EB-TEST-ORDER',
      message: 'I have a question about my delivery.'
    }
  });
  assert.equal(customerSupportMessage.response.status, 201);
  assert.equal(customerSupportMessage.body.message.senderName, 'Test Customer');
  assert.equal(customerSupportMessage.body.message.senderUserId, registration.body.user.id);
  assert.equal(customerSupportMessage.body.message.senderEmail, 'test-customer@example.test');
  assert.equal(customerSupportMessage.body.message.subject, 'Question about my delivery');
  assert.equal(customerSupportMessage.body.message.threadId, customerSupportMessage.body.message.id);
  const customerSupportMessages = await request('/customer/support/messages', { cookie: registration.cookie });
  assert.equal(customerSupportMessages.response.status, 200);
  assert.equal(customerSupportMessages.body.messages.length, 1);
  assert.equal(customerSupportMessages.body.messages[0].threadId, customerSupportMessage.body.message.threadId);

  const products = await request('/products');
  assert.equal(products.response.status, 200);
  assert.ok(products.body.products.length > 0);
  const product = products.body.products.find((item) => item.stock > 0);
  assert.ok(product);

  const provinces = await request('/locations');
  assert.equal(provinces.response.status, 200);
  assert.ok(provinces.body.provinces.includes('Cebu'));
  const municipalities = await request('/locations?province=Cebu');
  assert.equal(municipalities.response.status, 200);
  assert.ok(municipalities.body.municipalities.includes('Cebu City'));
  const barangays = await request('/locations?province=Cebu&municipality=Cebu%20City');
  assert.equal(barangays.response.status, 200);
  assert.ok(barangays.body.barangays.includes('Lahug (Pob.)'));
  const invalidProvinceOptions = await request('/locations?province=Not%20a%20province');
  assert.equal(invalidProvinceOptions.response.status, 400);

  const missingBarangay = await request('/addresses', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      label: 'Incomplete',
      name: 'Test Customer',
      phone: '09171234567',
      address: '1 Test Street',
      city: 'Cebu City',
      province: 'Cebu'
    }
  });
  assert.equal(missingBarangay.response.status, 400);

  const invalidBarangayAddress = await request('/addresses', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      label: 'Invalid locality',
      name: 'Test Customer',
      phone: '09171234567',
      address: '1 Test Street',
      barangay: 'Not a Cebu City barangay',
      city: 'Cebu City',
      province: 'Cebu'
    }
  });
  assert.equal(invalidBarangayAddress.response.status, 400);

  const unsupportedPaymentMethod = await request('/orders/checkout', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      items: [{ productId: product.id, quantity: 1 }],
      deliveryAddress: {
        name: 'Test Customer',
        phone: '09171234567',
        address: '1 Test Street',
        barangay: 'Lahug',
        city: 'Cebu City',
        province: 'Cebu'
      },
      paymentMethod: 'crypto'
    }
  });
  assert.equal(unsupportedPaymentMethod.response.status, 400);

  const invalidLocationCheckout = await request('/orders/checkout', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      items: [{ productId: product.id, quantity: 1 }],
      deliveryAddress: {
        name: 'Test Customer',
        phone: '09171234567',
        address: '1 Test Street',
        barangay: 'Not a Cebu City barangay',
        city: 'Cebu City',
        province: 'Cebu'
      }
    }
  });
  assert.equal(invalidLocationCheckout.response.status, 400);

  const checkout = await request('/orders/checkout', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      items: [{ productId: product.id, quantity: 1 }],
      deliveryAddress: {
        name: 'Test Customer',
        phone: '09171234567',
        address: '1 Test Street',
        barangay: 'Lahug',
        city: 'Cebu City',
        province: 'Cebu'
      },
      paymentMethod: 'gcash'
    }
  });
  assert.equal(checkout.response.status, 201);
  assert.equal(checkout.body.order.status, 'pending');
  assert.equal(checkout.body.order.paymentStatus, 'demo');
  assert.equal(checkout.body.order.paymentMethod, 'gcash');
  assert.equal(checkout.body.order.deliveryAddress.barangay, 'Lahug');
  assert.equal('checkoutUrl' in checkout.body, false);
  assert.equal(checkout.body.order.items.length, 1);

  const customerOrders = await request('/orders', { cookie: registration.cookie });
  assert.equal(customerOrders.body.orders[0].orderNumber, checkout.body.order.orderNumber);
  const updatedProduct = await db('products').where({ id: product.id }).first();
  assert.equal(updatedProduct.stock, product.stock - 1);

  const adminId = randomUUID();
  const now = new Date().toISOString();
  await db('users').insert({
    id: adminId,
    email: 'test-admin@example.test',
    name: 'Test Administrator',
    phone: '09170000000',
    password_hash: await bcrypt.hash('valid-admin-password', 4),
    role: 'admin',
    created_at: now,
    updated_at: now
  });
  const adminLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: 'admin', password: 'valid-admin-password' }
  });
  assert.equal(adminLogin.response.status, 200);
  const adminOrdersAfterCheckout = await request('/admin/orders', { cookie: adminLogin.cookie });
  assert.ok(adminOrdersAfterCheckout.body.orders.some((order) => order.id === checkout.body.order.id));
  assert.equal(adminOrdersAfterCheckout.body.orders.find((order) => order.id === checkout.body.order.id).customerUserId, registration.body.user.id);
  const adminSupportInbox = await request('/admin/support/messages', { cookie: adminLogin.cookie });
  assert.equal(adminSupportInbox.response.status, 200);
  assert.equal(adminSupportInbox.body.unreadCount, 1);
  assert.deepEqual(
    adminSupportInbox.body.messages.map((message) => message.message).sort(),
    ['I have a question about my delivery.']
  );
  const markedSupportMessageRead = await request(
    `/admin/support/messages/${customerSupportMessage.body.message.id}/read`,
    { method: 'PATCH', cookie: adminLogin.cookie }
  );
  assert.equal(markedSupportMessageRead.response.status, 200);
  assert.ok(markedSupportMessageRead.body.message.readAt);
  const updatedAdminSupportInbox = await request('/admin/support/messages', { cookie: adminLogin.cookie });
  assert.equal(updatedAdminSupportInbox.body.unreadCount, 0);
  const forbiddenCustomerResolution = await request(
    `/admin/support/messages/${customerSupportMessage.body.message.threadId}/status`,
    { method: 'PATCH', cookie: registration.cookie, body: { resolved: true } }
  );
  assert.equal(forbiddenCustomerResolution.response.status, 403);
  const invalidResolution = await request(
    `/admin/support/messages/${customerSupportMessage.body.message.threadId}/status`,
    { method: 'PATCH', cookie: adminLogin.cookie, body: { resolved: 'yes' } }
  );
  assert.equal(invalidResolution.response.status, 400);

  const adminSupportReply = await request(
    `/admin/support/messages/${customerSupportMessage.body.message.threadId}/replies`,
    { method: 'POST', cookie: adminLogin.cookie, body: { message: 'We are checking your delivery.' } }
  );
  assert.equal(adminSupportReply.response.status, 201);
  assert.equal(adminSupportReply.body.message.senderRole, 'admin');
  const customerSupportThreadAfterReply = await request('/customer/support/messages', { cookie: registration.cookie });
  assert.equal(customerSupportThreadAfterReply.body.messages.length, 2);
  assert.equal(customerSupportThreadAfterReply.body.messages[1].message, 'We are checking your delivery.');
  const customerSupportRead = await request(
    `/customer/support/messages/${customerSupportMessage.body.message.threadId}/read`,
    { method: 'PATCH', cookie: registration.cookie }
  );
  assert.equal(customerSupportRead.response.status, 200);
  assert.ok(customerSupportRead.body.message.readAt);
  const resolvedSupportTicket = await request(
    `/admin/support/messages/${customerSupportMessage.body.message.threadId}/status`,
    { method: 'PATCH', cookie: adminLogin.cookie, body: { resolved: true } }
  );
  assert.equal(resolvedSupportTicket.response.status, 200);
  assert.ok(resolvedSupportTicket.body.resolvedAt);
  const customerResolvedTickets = await request('/customer/support/messages', { cookie: registration.cookie });
  assert.ok(customerResolvedTickets.body.messages[0].resolvedAt);
  const reopenedSupportTicket = await request(
    `/admin/support/messages/${customerSupportMessage.body.message.threadId}/status`,
    { method: 'PATCH', cookie: adminLogin.cookie, body: { resolved: false } }
  );
  assert.equal(reopenedSupportTicket.response.status, 200);
  assert.equal(reopenedSupportTicket.body.resolvedAt, null);
  await request(
    `/admin/support/messages/${customerSupportMessage.body.message.threadId}/status`,
    { method: 'PATCH', cookie: adminLogin.cookie, body: { resolved: true } }
  );
  const customerSupportReply = await request(
    `/customer/support/messages/${customerSupportMessage.body.message.threadId}/replies`,
    { method: 'POST', cookie: registration.cookie, body: { message: 'Thank you for checking.' } }
  );
  assert.equal(customerSupportReply.response.status, 201);
  assert.equal(customerSupportReply.body.message.senderRole, 'customer');
  assert.equal(customerSupportReply.body.message.resolvedAt, null);
  const adminInboxAfterCustomerReply = await request('/admin/support/messages', { cookie: adminLogin.cookie });
  assert.ok(adminInboxAfterCustomerReply.body.messages.some((message) => message.message === 'Thank you for checking.'));

  const statusUpdate = await request(`/admin/orders/${checkout.body.order.id}/status`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { status: 'processing' }
  });
  assert.equal(statusUpdate.response.status, 200);
  assert.equal(statusUpdate.body.order.status, 'processing');
  const cancellation = await request(`/admin/orders/${checkout.body.order.id}/status`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { status: 'cancelled' }
  });
  assert.equal(cancellation.response.status, 200);
  const restoredProduct = await db('products').where({ id: product.id }).first();
  assert.equal(restoredProduct.stock, product.stock);
  const summary = await request('/admin/summary', { cookie: adminLogin.cookie });
  assert.equal(summary.body.revenue, 0);

  const invalidSellerRegistration = await request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Invalid Test Seller',
      email: 'invalid-test-seller@example.test',
      phone: '09171234569',
      password: 'valid-seller-password',
      role: 'seller',
      storeName: 'Invalid Seller Store',
      province: 'Not a Philippine province'
    }
  });
  assert.equal(invalidSellerRegistration.response.status, 400);

  const invalidDocuments = new FormData();
  for (const [field, value] of Object.entries({
    name: 'Invalid Document Seller',
    email: 'invalid-document-seller@example.test',
    phone: '09171234570',
    password: 'valid-seller-password',
    role: 'seller',
    storeName: 'Invalid Document Store',
    province: 'Leyte',
    city: 'Tacloban City',
    barangay: 'Barangay 103'
  })) invalidDocuments.append(field, value);
  invalidDocuments.append('businessPermit', new Blob(['not a PDF'], { type: 'application/pdf' }), 'permit.pdf');
  invalidDocuments.append('governmentId', new Blob(['not a PDF'], { type: 'application/pdf' }), 'id.pdf');
  const rejectedDocuments = await request('/auth/register', { method: 'POST', body: invalidDocuments });
  assert.equal(rejectedDocuments.response.status, 400);

  const sellerRegistrationBody = new FormData();
  for (const [field, value] of Object.entries({
    name: 'Test Seller',
    email: 'test-seller@example.test',
    phone: '09171234568',
    password: 'valid-seller-password',
    role: 'seller',
    storeName: 'Test Pasalubong Store',
    province: 'Leyte',
    city: 'Tacloban City',
    barangay: 'Barangay 103'
  })) sellerRegistrationBody.append(field, value);
  const permitContent = Buffer.from('%PDF-1.7\npermit test document');
  const idContent = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  sellerRegistrationBody.append('businessPermit', new Blob([permitContent], { type: 'application/pdf' }), 'permit.pdf');
  sellerRegistrationBody.append('governmentId', new Blob([idContent], { type: 'image/png' }), 'id.png');
  const sellerRegistration = await request('/auth/register', {
    method: 'POST',
    body: sellerRegistrationBody
  });
  assert.equal(sellerRegistration.response.status, 201);
  assert.equal(sellerRegistration.body.user.sellerStatus, 'pending');
  assert.equal(sellerRegistration.body.user.sellerProvince, 'Leyte');
  assert.equal(sellerRegistration.body.user.sellerRegion, 'Region VIII');
  assert.equal(sellerRegistration.body.user.sellerIsland, 'Visayas');
  assert.equal(sellerRegistration.body.user.sellerCity, 'Tacloban City');
  assert.equal(sellerRegistration.body.user.sellerBarangay, 'Barangay 103');
  assert.equal('documents' in sellerRegistration.body.user, false);

  const productInput = {
    name: 'Test Demo Delicacy',
    region: 'Region IV-A',
    island: 'Luzon',
    province: 'Cavite',
    city: 'Makati City',
    barangay: 'Poblacion',
    price: 250,
    stock: 8,
    description: 'A test listing'
  };
  const pendingProduct = await request('/seller/products', {
    method: 'POST',
    cookie: sellerRegistration.cookie,
    body: productInput
  });
  assert.equal(pendingProduct.response.status, 403);

  const approval = await request(`/admin/sellers/${sellerRegistration.body.user.id}/status`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { status: 'approved' }
  });
  assert.equal(approval.response.status, 200);

  const forbiddenSellerDocument = await request(`/admin/sellers/${sellerRegistration.body.user.id}/documents/businessPermit`, {
    cookie: sellerRegistration.cookie
  });
  assert.equal(forbiddenSellerDocument.response.status, 403);

  const adminSellerList = await request('/admin/sellers', { cookie: adminLogin.cookie });
  const listedSeller = adminSellerList.body.sellers.find((seller) => seller.id === sellerRegistration.body.user.id);
  assert.equal(listedSeller.name, 'Test Seller');
  assert.equal(listedSeller.email, 'test-seller@example.test');
  assert.equal(listedSeller.phone, '09171234568');
  assert.equal(listedSeller.store_name, 'Test Pasalubong Store');
  assert.equal(listedSeller.province, 'Leyte');
  assert.equal(listedSeller.city, 'Tacloban City');
  assert.equal(listedSeller.barangay, 'Barangay 103');
  assert.equal(listedSeller.region, 'Region VIII');
  assert.deepEqual(listedSeller.documents.sort(), ['businessPermit', 'governmentId']);
  const permitDownload = await fetch(
    `${baseUrl}/api/admin/sellers/${sellerRegistration.body.user.id}/documents/businessPermit`,
    { headers: { cookie: adminLogin.cookie } }
  );
  assert.equal(permitDownload.status, 200);
  assert.equal(permitDownload.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await permitDownload.arrayBuffer()), permitContent);
  const idDownload = await fetch(
    `${baseUrl}/api/admin/sellers/${sellerRegistration.body.user.id}/documents/governmentId`,
    { headers: { cookie: adminLogin.cookie } }
  );
  assert.equal(idDownload.status, 200);
  assert.equal(idDownload.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await idDownload.arrayBuffer()), idContent);

  const sellerCurrentUser = await request('/auth/me', { cookie: sellerRegistration.cookie });
  assert.equal(sellerCurrentUser.body.user.sellerProvince, 'Leyte');
  assert.equal(sellerCurrentUser.body.user.sellerRegion, 'Region VIII');
  assert.equal(sellerCurrentUser.body.user.sellerIsland, 'Visayas');

  const invalidSellerProductImage = new FormData();
  for (const [field, value] of Object.entries({
    name: productInput.name,
    price: String(productInput.price),
    stock: String(productInput.stock),
    description: productInput.description
  })) invalidSellerProductImage.append(field, value);
  invalidSellerProductImage.append('imageFile', new Blob(['not an image'], { type: 'image/png' }), 'invalid.png');
  const rejectedProductImage = await request('/seller/products', {
    method: 'POST',
    cookie: sellerRegistration.cookie,
    body: invalidSellerProductImage
  });
  assert.equal(rejectedProductImage.response.status, 400);

  const sellerProductFormData = new FormData();
  for (const [field, value] of Object.entries({
    name: productInput.name,
    price: String(productInput.price),
    stock: String(productInput.stock),
    description: productInput.description
  })) sellerProductFormData.append(field, value);
  sellerProductFormData.append('imageFile', new Blob([idContent], { type: 'image/png' }), 'product.png');
  const productCreation = await request('/seller/products', {
    method: 'POST',
    cookie: sellerRegistration.cookie,
    body: sellerProductFormData
  });
  assert.equal(productCreation.response.status, 201);
  assert.equal(productCreation.body.product.name, productInput.name);
  assert.equal(productCreation.body.product.seller_user_id, sellerRegistration.body.user.id);
  assert.equal(productCreation.body.product.region, 'Region VIII');
  assert.equal(productCreation.body.product.island, 'Visayas');
  assert.equal(productCreation.body.product.province, 'Leyte');
  assert.equal(productCreation.body.product.city, 'Tacloban City');
  assert.equal(productCreation.body.product.barangay, 'Barangay 103');
  assert.match(productCreation.body.product.image, /^\/api\/product-images\/[0-9a-f-]{36}\.png$/);
  const uploadedProductImage = await fetch(`${baseUrl}${productCreation.body.product.image}`);
  assert.equal(uploadedProductImage.status, 200);
  assert.equal(uploadedProductImage.headers.get('content-type'), 'image/png');
  assert.equal(uploadedProductImage.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await uploadedProductImage.arrayBuffer()), idContent);

  const publicSellerProducts = await request('/products');
  const publicSellerProduct = publicSellerProducts.body.products.find((product) => product.id === productCreation.body.product.id);
  assert.equal(publicSellerProduct.city, 'Tacloban City');
  assert.equal(publicSellerProduct.barangay, 'Barangay 103');

  const sellerProducts = await request('/seller/products', { cookie: sellerRegistration.cookie });
  const sellerCreatedProduct = sellerProducts.body.products.find((item) => item.id === productCreation.body.product.id);
  assert.ok(sellerCreatedProduct);
  assert.ok(sellerProducts.body.products.some((item) => item.region === 'Region VIII'));
  assert.equal(sellerCreatedProduct.region, 'Region VIII');
  assert.equal(sellerCreatedProduct.island, 'Visayas');
  assert.equal(sellerCreatedProduct.province, 'Leyte');
  const sellerOrders = await request('/seller/orders', { cookie: sellerRegistration.cookie });
  assert.deepEqual(sellerOrders.body.orders, []);

  const secondSellerId = randomUUID();
  const sellerCreatedAt = new Date().toISOString();
  await db('users').insert({
    id: secondSellerId,
    email: 'second-test-seller@example.test',
    name: 'Second Test Seller',
    phone: '09171234570',
    password_hash: await bcrypt.hash('second-seller-password', 4),
    role: 'seller',
    created_at: sellerCreatedAt,
    updated_at: sellerCreatedAt
  });
  await db('seller_profiles').insert({
    user_id: secondSellerId,
    store_name: 'Second Test Store',
    business_name: 'Second Test Store',
    province: 'Leyte',
    city: 'Tacloban City',
    barangay: 'Barangay 103',
    status: 'approved',
    created_at: sellerCreatedAt,
    updated_at: sellerCreatedAt
  });
  const originalSellerProduct = await db('products').where({ id: productCreation.body.product.id }).first();
  const secondProductId = randomUUID();
  await db('products').insert({
    ...originalSellerProduct,
    id: secondProductId,
    name: 'Second Seller Test Product',
    seller_user_id: secondSellerId,
    stock: 5,
    created_at: sellerCreatedAt,
    updated_at: sellerCreatedAt
  });
  const secondSellerLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: 'second-test-seller@example.test', password: 'second-seller-password' }
  });
  assert.equal(secondSellerLogin.response.status, 200);
  assert.equal(secondSellerLogin.body.user.role, 'seller');

  const mixedSellerCheckout = await request('/orders/checkout', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      items: [
        { productId: productCreation.body.product.id, quantity: 1 },
        { productId: secondProductId, quantity: 1 }
      ],
      deliveryAddress: {
        name: 'Test Customer',
        phone: '09171234567',
        address: '1 Test Street',
        barangay: 'Lahug',
        city: 'Cebu City',
        province: 'Cebu'
      }
    }
  });
  assert.equal(mixedSellerCheckout.response.status, 201);
  const sellerOrdersAfterCheckout = await request('/seller/orders', { cookie: sellerRegistration.cookie });
  assert.ok(sellerOrdersAfterCheckout.body.orders.some((order) => order.id === mixedSellerCheckout.body.order.id));
  const secondSellerOrdersAfterCheckout = await request('/seller/orders', { cookie: secondSellerLogin.cookie });
  assert.ok(secondSellerOrdersAfterCheckout.body.orders.some((order) => order.id === mixedSellerCheckout.body.order.id));
  const adminOrdersAfterMixedCheckout = await request('/admin/orders', { cookie: adminLogin.cookie });
  assert.ok(adminOrdersAfterMixedCheckout.body.orders.some((order) => order.id === mixedSellerCheckout.body.order.id));

  const customerCannotUpdateSellerOrder = await request(
    `/seller/orders/${mixedSellerCheckout.body.order.id}/status`,
    { method: 'PATCH', cookie: registration.cookie, body: { status: 'processing' } }
  );
  assert.equal(customerCannotUpdateSellerOrder.response.status, 403);
  const sellerCannotSkipOrderStage = await request(
    `/seller/orders/${mixedSellerCheckout.body.order.id}/status`,
    { method: 'PATCH', cookie: sellerRegistration.cookie, body: { status: 'shipped' } }
  );
  assert.equal(sellerCannotSkipOrderStage.response.status, 409);

  for (const status of ['processing', 'shipped', 'delivered']) {
    const statusUpdate = await request(`/seller/orders/${mixedSellerCheckout.body.order.id}/status`, {
      method: 'PATCH',
      cookie: sellerRegistration.cookie,
      body: { status }
    });
    assert.equal(statusUpdate.response.status, 200);
    assert.equal(statusUpdate.body.order.sellerStatus, status);
  }
  const sellerCannotChangeDeliveredOrder = await request(
    `/seller/orders/${mixedSellerCheckout.body.order.id}/status`,
    { method: 'PATCH', cookie: sellerRegistration.cookie, body: { status: 'processing' } }
  );
  assert.equal(sellerCannotChangeDeliveredOrder.response.status, 409);
  const secondSellerOrder = (await request('/seller/orders', { cookie: secondSellerLogin.cookie }))
    .body.orders.find((order) => order.id === mixedSellerCheckout.body.order.id);
  assert.equal(secondSellerOrder.status, 'pending');
  const customerOrderBeforeSecondSellerUpdate = (await request('/orders', { cookie: registration.cookie }))
    .body.orders.find((order) => order.id === mixedSellerCheckout.body.order.id);
  assert.equal(customerOrderBeforeSecondSellerUpdate.status, 'pending');

  for (const status of ['processing', 'shipped', 'delivered']) {
    const statusUpdate = await request(`/seller/orders/${mixedSellerCheckout.body.order.id}/status`, {
      method: 'PATCH',
      cookie: secondSellerLogin.cookie,
      body: { status }
    });
    assert.equal(statusUpdate.response.status, 200);
    assert.equal(statusUpdate.body.order.orderStatus, status);
  }
  const customerOrderAfterDelivery = (await request('/orders', { cookie: registration.cookie }))
    .body.orders.find((order) => order.id === mixedSellerCheckout.body.order.id);
  assert.equal(customerOrderAfterDelivery.status, 'delivered');

  const otherSellerOnlyCheckout = await request('/orders/checkout', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      items: [{ productId: secondProductId, quantity: 1 }],
      deliveryAddress: {
        name: 'Test Customer',
        phone: '09171234567',
        address: '1 Test Street',
        barangay: 'Lahug',
        city: 'Cebu City',
        province: 'Cebu'
      }
    }
  });
  assert.equal(otherSellerOnlyCheckout.response.status, 201);
  const sellerCannotUpdateAnotherSellersOrder = await request(
    `/seller/orders/${otherSellerOnlyCheckout.body.order.id}/status`,
    { method: 'PATCH', cookie: sellerRegistration.cookie, body: { status: 'processing' } }
  );
  assert.equal(sellerCannotUpdateAnotherSellersOrder.response.status, 404);

  const anonymousMessage = await request('/messages', {
    method: 'POST',
    body: { productId: productCreation.body.product.id, message: 'Is this available?' }
  });
  assert.equal(anonymousMessage.response.status, 401);

  const sellerCannotSendCustomerMessage = await request('/messages', {
    method: 'POST',
    cookie: sellerRegistration.cookie,
    body: { productId: productCreation.body.product.id, message: 'Is this available?' }
  });
  assert.equal(sellerCannotSendCustomerMessage.response.status, 403);

  const blankMessage = await request('/messages', {
    method: 'POST',
    cookie: registration.cookie,
    body: { productId: productCreation.body.product.id, message: '   ' }
  });
  assert.equal(blankMessage.response.status, 400);

  const messageSubmission = await request('/messages', {
    method: 'POST',
    cookie: registration.cookie,
    body: {
      productId: productCreation.body.product.id,
      message: 'Can you tell me when this product will be available?'
    }
  });
  assert.equal(messageSubmission.response.status, 201);
  assert.equal(messageSubmission.body.message.senderRole, 'customer');
  assert.equal(messageSubmission.body.message.threadId, messageSubmission.body.message.id);
  assert.equal(messageSubmission.body.message.senderEmail, 'test-customer@example.test');
  assert.equal(messageSubmission.body.message.productName, productInput.name);
  const customerSellerInbox = await request('/customer/messages', { cookie: registration.cookie });
  assert.equal(customerSellerInbox.response.status, 200);
  assert.equal(customerSellerInbox.body.messages[0].threadId, messageSubmission.body.message.threadId);

  const sellerInbox = await request('/seller/messages', { cookie: sellerRegistration.cookie });
  assert.equal(sellerInbox.response.status, 200);
  assert.equal(sellerInbox.body.unreadCount, 1);
  assert.equal(sellerInbox.body.messages[0].customerUserId, registration.body.user.id);
  assert.equal(sellerInbox.body.messages[0].message, 'Can you tell me when this product will be available?');

  const customerCannotReadSellerInbox = await request('/seller/messages', { cookie: registration.cookie });
  assert.equal(customerCannotReadSellerInbox.response.status, 403);

  const customerCannotReplyToUnknownSellerThread = await request('/customer/messages/not-a-thread/replies', {
    method: 'POST',
    cookie: registration.cookie,
    body: { message: 'Unauthorized reply' }
  });
  assert.equal(customerCannotReplyToUnknownSellerThread.response.status, 404);

  const messageRead = await request(`/seller/messages/${messageSubmission.body.message.id}/read`, {
    method: 'PATCH',
    cookie: sellerRegistration.cookie
  });
  assert.equal(messageRead.response.status, 200);
  assert.ok(messageRead.body.message.readAt);
  const readSellerInbox = await request('/seller/messages', { cookie: sellerRegistration.cookie });
  assert.equal(readSellerInbox.body.unreadCount, 0);
  const sellerReply = await request(
    `/seller/messages/${messageSubmission.body.message.threadId}/replies`,
    { method: 'POST', cookie: sellerRegistration.cookie, body: { message: 'We expect to restock soon.' } }
  );
  assert.equal(sellerReply.response.status, 201);
  assert.equal(sellerReply.body.message.senderRole, 'seller');
  const customerSellerThreadWithReply = await request('/customer/messages', { cookie: registration.cookie });
  assert.equal(customerSellerThreadWithReply.body.messages.length, 2);
  assert.equal(customerSellerThreadWithReply.body.messages[1].message, 'We expect to restock soon.');
  const customerSellerRead = await request(
    `/customer/messages/${messageSubmission.body.message.threadId}/read`,
    { method: 'PATCH', cookie: registration.cookie }
  );
  assert.equal(customerSellerRead.response.status, 200);
  assert.ok(customerSellerRead.body.message.readAt);
  const customerSellerReply = await request(
    `/customer/messages/${messageSubmission.body.message.threadId}/replies`,
    { method: 'POST', cookie: registration.cookie, body: { message: 'Thank you for the update.' } }
  );
  assert.equal(customerSellerReply.response.status, 201);
  assert.equal(customerSellerReply.body.message.senderRole, 'customer');
  const sellerThreadAfterCustomerReply = await request('/seller/messages', { cookie: sellerRegistration.cookie });
  assert.equal(sellerThreadAfterCustomerReply.body.messages.length, 3);
  assert.equal(sellerThreadAfterCustomerReply.body.unreadCount, 1);

  const sellerAdminConversation = await request('/seller/support/messages', {
    method: 'POST',
    cookie: sellerRegistration.cookie,
    body: { message: 'I need help updating my store information.' }
  });
  assert.equal(sellerAdminConversation.response.status, 201);
  assert.equal(sellerAdminConversation.body.message.senderRole, 'seller');
  const adminInboxWithSellerMessage = await request('/admin/support/messages', { cookie: adminLogin.cookie });
  assert.ok(adminInboxWithSellerMessage.body.messages.some((message) =>
    message.threadId === sellerAdminConversation.body.message.threadId && message.senderRole === 'seller'
  ));
  const adminReplyToSeller = await request(
    `/admin/support/messages/${sellerAdminConversation.body.message.threadId}/replies`,
    { method: 'POST', cookie: adminLogin.cookie, body: { message: 'I can help with that.' } }
  );
  assert.equal(adminReplyToSeller.response.status, 201);
  assert.equal(adminReplyToSeller.body.message.senderRole, 'admin');
  const sellerInboxWithAdminReply = await request('/seller/support/messages', { cookie: sellerRegistration.cookie });
  assert.equal(sellerInboxWithAdminReply.body.messages.length, 2);
  assert.equal(sellerInboxWithAdminReply.body.unreadCount, 1);
  const sellerAdminRead = await request(
    `/seller/support/messages/${sellerAdminConversation.body.message.threadId}/read`,
    { method: 'PATCH', cookie: sellerRegistration.cookie }
  );
  assert.equal(sellerAdminRead.response.status, 200);
  const sellerAdminReply = await request(
    `/seller/support/messages/${sellerAdminConversation.body.message.threadId}/replies`,
    { method: 'POST', cookie: sellerRegistration.cookie, body: { message: 'Thank you.' } }
  );
  assert.equal(sellerAdminReply.response.status, 201);
  const adminInboxAfterSellerReply = await request('/admin/support/messages', { cookie: adminLogin.cookie });
  assert.ok(adminInboxAfterSellerReply.body.messages.some((message) => message.message === 'Thank you.'));

  const linkedRegionalProduct = await productsWithLocation(db)
    .where({ 'regions.code': 'Region VIII', 'products.status': 'active', 'products.seller_user_id': sellerRegistration.body.user.id })
    .first();
  assert.ok(linkedRegionalProduct);
  await db('products').where({ id: linkedRegionalProduct.id }).update({ seller_user_id: null });
  const regionalCatalogInquiry = await request('/messages', {
    method: 'POST',
    cookie: registration.cookie,
    body: { productId: linkedRegionalProduct.id, message: 'Can you tell me more about this item?' }
  });
  assert.equal(regionalCatalogInquiry.response.status, 201);
  assert.equal(regionalCatalogInquiry.body.message.senderRole, 'customer');
  const reassignedRegionalProduct = await db('products').where({ id: linkedRegionalProduct.id }).first();
  assert.equal(reassignedRegionalProduct.seller_user_id, sellerRegistration.body.user.id);

  const sellerEdit = {
    name: 'Corrected Test Seller',
    email: 'corrected-test-seller@example.test',
    phone: '09171234567',
    storeName: 'Corrected Pasalubong Store',
    province: 'Bohol',
    city: 'Tagbilaran City',
    barangay: 'Poblacion II'
  };
  const forbiddenSellerEdit = await request(`/admin/sellers/${sellerRegistration.body.user.id}`, {
    method: 'PATCH',
    cookie: sellerRegistration.cookie,
    body: sellerEdit
  });
  assert.equal(forbiddenSellerEdit.response.status, 403);

  const invalidSellerEdit = await request(`/admin/sellers/${sellerRegistration.body.user.id}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { ...sellerEdit, email: 'not-an-email' }
  });
  assert.equal(invalidSellerEdit.response.status, 400);
  const duplicateEmailEdit = await request(`/admin/sellers/${sellerRegistration.body.user.id}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { ...sellerEdit, email: 'test-customer@example.test' }
  });
  assert.equal(duplicateEmailEdit.response.status, 409);

  const sellerUpdate = await request(`/admin/sellers/${sellerRegistration.body.user.id}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: sellerEdit
  });
  assert.equal(sellerUpdate.response.status, 200);
  assert.equal(sellerUpdate.body.seller.name, sellerEdit.name);
  assert.equal(sellerUpdate.body.seller.email, sellerEdit.email);
  assert.equal(sellerUpdate.body.seller.phone, sellerEdit.phone);
  assert.equal(sellerUpdate.body.seller.store_name, sellerEdit.storeName);
  assert.equal(sellerUpdate.body.seller.province, 'Bohol');
  assert.equal(sellerUpdate.body.seller.city, 'Tagbilaran City');
  assert.equal(sellerUpdate.body.seller.barangay, 'Poblacion II');
  assert.equal(sellerUpdate.body.seller.region, 'Region VII');
  assert.equal(sellerUpdate.body.seller.status, 'approved');
  assert.deepEqual(sellerUpdate.body.seller.documents.sort(), ['businessPermit', 'governmentId']);

  const unauthenticatedPasswordReset = await request(`/admin/sellers/${sellerRegistration.body.user.id}/password`, {
    method: 'PATCH',
    body: { password: 'updated-seller-password' }
  });
  assert.equal(unauthenticatedPasswordReset.response.status, 401);
  const sellerPasswordResetForbidden = await request(`/admin/sellers/${sellerRegistration.body.user.id}/password`, {
    method: 'PATCH',
    cookie: sellerRegistration.cookie,
    body: { password: 'updated-seller-password' }
  });
  assert.equal(sellerPasswordResetForbidden.response.status, 403);
  const invalidSellerPasswordReset = await request(`/admin/sellers/${sellerRegistration.body.user.id}/password`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { password: '12345' }
  });
  assert.equal(invalidSellerPasswordReset.response.status, 400);
  const oversizedSellerPasswordReset = await request(`/admin/sellers/${sellerRegistration.body.user.id}/password`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { password: 'a'.repeat(73) }
  });
  assert.equal(oversizedSellerPasswordReset.response.status, 400);
  const sellerPasswordReset = await request(`/admin/sellers/${sellerRegistration.body.user.id}/password`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { password: 'updated-seller-password' }
  });
  assert.equal(sellerPasswordReset.response.status, 204);
  const previousSellerPassword = await request('/auth/login', {
    method: 'POST',
    body: { email: sellerEdit.email, password: 'valid-seller-password' }
  });
  assert.equal(previousSellerPassword.response.status, 401);
  const updatedSellerPassword = await request('/auth/login', {
    method: 'POST',
    body: { email: sellerEdit.email, password: 'updated-seller-password' }
  });
  assert.equal(updatedSellerPassword.response.status, 200);

  const correctedSellerProducts = await request('/seller/products', { cookie: sellerRegistration.cookie });
  assert.equal(correctedSellerProducts.body.products[0].maker, sellerEdit.storeName);
  assert.equal(correctedSellerProducts.body.products[0].province, 'Bohol');
  assert.equal(correctedSellerProducts.body.products[0].region, 'Region VII');
  assert.equal(correctedSellerProducts.body.products[0].city, 'Tagbilaran City');
  assert.equal(correctedSellerProducts.body.products[0].barangay, 'Poblacion II');
  const correctedPublicProducts = await request('/products');
  const correctedPublicProduct = correctedPublicProducts.body.products.find((product) => product.id === productCreation.body.product.id);
  assert.equal(correctedPublicProduct.city, 'Tagbilaran City');
  assert.equal(correctedPublicProduct.barangay, 'Poblacion II');
  const correctedCurrentUser = await request('/auth/me', { cookie: sellerRegistration.cookie });
  assert.equal(correctedCurrentUser.body.user.name, sellerEdit.name);
  assert.equal(correctedCurrentUser.body.user.email, sellerEdit.email);
  assert.equal(correctedCurrentUser.body.user.sellerProvince, 'Bohol');
  assert.equal(correctedCurrentUser.body.user.sellerRegion, 'Region VII');
  assert.equal(correctedCurrentUser.body.user.sellerCity, 'Tagbilaran City');
  assert.equal(correctedCurrentUser.body.user.sellerBarangay, 'Poblacion II');

  const crossRoleNotificationIds = [registration.body.user.id, sellerRegistration.body.user.id, adminId].map(() => randomUUID());
  const crossRoleNotifications = [
    { user_id: registration.body.user.id, recipient_role: 'seller' },
    { user_id: sellerRegistration.body.user.id, recipient_role: 'admin' },
    { user_id: adminId, recipient_role: 'customer' }
  ].map((notification, index) => ({
    id: crossRoleNotificationIds[index],
    ...notification,
    type: 'test.role-isolation',
    title: 'Cross-role test notification',
    message: 'This notification belongs to a different role.',
    target: 'shop',
    created_at: new Date().toISOString(),
    read_at: null
  }));
  await db('notifications').insert(crossRoleNotifications);

  const anonymousNotificationFeed = await request('/notifications');
  assert.equal(anonymousNotificationFeed.response.status, 401);
  const customerNotificationFeed = await request('/notifications', { cookie: registration.cookie });
  assert.equal(customerNotificationFeed.response.status, 200);
  assert.ok(customerNotificationFeed.body.notifications.some((item) => item.type === 'order.created'));
  assert.ok(customerNotificationFeed.body.notifications.some((item) => item.type === 'message.product'));
  assert.ok(customerNotificationFeed.body.notifications.every((item) => item.type !== 'test.role-isolation'));
  const customerNotification = customerNotificationFeed.body.notifications.find((item) => !item.isRead);
  assert.ok(customerNotification);
  const markedNotification = await request(`/notifications/${customerNotification.id}/read`, {
    method: 'PATCH',
    cookie: registration.cookie
  });
  assert.equal(markedNotification.response.status, 200);

  const sellerNotificationFeed = await request('/notifications', { cookie: sellerRegistration.cookie });
  assert.ok(sellerNotificationFeed.body.notifications.some((item) => item.type === 'order.created'));
  assert.ok(sellerNotificationFeed.body.notifications.every((item) => item.type !== 'test.role-isolation'));

  const adminNotificationFeed = await request('/notifications', { cookie: adminLogin.cookie });
  assert.ok(adminNotificationFeed.body.notifications.some((item) => item.type === 'message.support'));
  assert.ok(adminNotificationFeed.body.notifications.every((item) => item.type !== 'test.role-isolation'));
  const markAllAdminNotificationsRead = await request('/notifications/read-all', {
    method: 'PATCH',
    cookie: adminLogin.cookie
  });
  assert.equal(markAllAdminNotificationsRead.response.status, 200);
  const crossRoleAdminNotification = await db('notifications').where({ id: crossRoleNotificationIds[2] }).first();
  assert.equal(crossRoleAdminNotification.read_at, null);
  const adminFeedAfterRead = await request('/notifications', { cookie: adminLogin.cookie });
  assert.equal(adminFeedAfterRead.body.unreadCount, 0);
  const customerCannotReadAdminNotification = await request(
    `/notifications/${adminNotificationFeed.body.notifications[0].id}/read`,
    { method: 'PATCH', cookie: registration.cookie }
  );
  assert.equal(customerCannotReadAdminNotification.response.status, 404);

  const logout = await request('/auth/logout', {
    method: 'POST',
    cookie: registration.cookie
  });
  assert.equal(logout.response.status, 204);
  const afterLogout = await request('/auth/me', { cookie: registration.cookie });
  assert.equal(afterLogout.body.user, null);

  const unauthenticatedCustomers = await request('/admin/customers');
  assert.equal(unauthenticatedCustomers.response.status, 401);
  const sellerCustomers = await request('/admin/customers', { cookie: sellerRegistration.cookie });
  assert.equal(sellerCustomers.response.status, 403);
  const adminCustomers = await request('/admin/customers', { cookie: adminLogin.cookie });
  assert.ok(adminCustomers.body.customers.some((customer) => customer.id === registration.body.user.id));

  const invalidCustomerUpdate = await request(`/admin/customers/${registration.body.user.id}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { name: 'A', email: 'invalid', phone: '123' }
  });
  assert.equal(invalidCustomerUpdate.response.status, 400);
  const duplicateCustomerEmail = await request(`/admin/customers/${registration.body.user.id}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { name: 'Updated Test Customer', email: 'test-admin@example.test', phone: '09171234567' }
  });
  assert.equal(duplicateCustomerEmail.response.status, 409);

  const customerUpdate = await request(`/admin/customers/${registration.body.user.id}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { name: 'Updated Test Customer', email: 'updated-test-customer@example.test', phone: '09171234567' }
  });
  assert.equal(customerUpdate.response.status, 200);
  assert.equal(customerUpdate.body.customer.name, 'Updated Test Customer');
  assert.equal(customerUpdate.body.customer.email, 'updated-test-customer@example.test');
  assert.equal(customerUpdate.body.customer.phone, '09171234567');

  const invalidCustomerPassword = await request(`/admin/customers/${registration.body.user.id}/password`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { password: '12345' }
  });
  assert.equal(invalidCustomerPassword.response.status, 400);
  const customerPasswordReset = await request(`/admin/customers/${registration.body.user.id}/password`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { password: 'updated-customer-password' }
  });
  assert.equal(customerPasswordReset.response.status, 204);
  const customerSessionAfterPasswordReset = await request('/auth/me', { cookie: registration.cookie });
  assert.equal(customerSessionAfterPasswordReset.body.user, null);
  const previousCustomerPassword = await request('/auth/login', {
    method: 'POST',
    body: { email: 'updated-test-customer@example.test', password: '123456' }
  });
  assert.equal(previousCustomerPassword.response.status, 401);
  const updatedCustomerPassword = await request('/auth/login', {
    method: 'POST',
    body: { email: 'updated-test-customer@example.test', password: 'updated-customer-password' }
  });
  assert.equal(updatedCustomerPassword.response.status, 200);
  const orderBeforeCustomerDelete = await request('/orders/checkout', {
    method: 'POST',
    cookie: updatedCustomerPassword.cookie,
    body: {
      items: [{ productId: product.id, quantity: 1 }],
      deliveryAddress: {
        name: 'Updated Test Customer',
        phone: '09171234567',
        address: '1 Test Street',
        barangay: 'Lahug',
        city: 'Cebu City',
        province: 'Cebu'
      },
      paymentMethod: 'cod'
    }
  });
  assert.equal(orderBeforeCustomerDelete.response.status, 201);

  const unauthenticatedCustomerDelete = await request(`/admin/customers/${registration.body.user.id}`, {
    method: 'DELETE'
  });
  assert.equal(unauthenticatedCustomerDelete.response.status, 401);
  const forbiddenCustomerDelete = await request(`/admin/customers/${registration.body.user.id}`, {
    method: 'DELETE',
    cookie: sellerRegistration.cookie
  });
  assert.equal(forbiddenCustomerDelete.response.status, 403);
  const customerDelete = await request(`/admin/customers/${registration.body.user.id}`, {
    method: 'DELETE',
    cookie: adminLogin.cookie
  });
  assert.equal(customerDelete.response.status, 200);

  const anonymizedCustomer = await db('users').where({ id: registration.body.user.id }).first();
  assert.equal(anonymizedCustomer.role, 'deleted');
  assert.equal(anonymizedCustomer.name, 'Deleted Customer');
  assert.equal(anonymizedCustomer.phone, '');
  assert.match(anonymizedCustomer.email, /@deleted\.invalid$/);
  assert.equal((await db('customer_addresses').where({ customer_user_id: registration.body.user.id })).length, 0);
  assert.equal((await db('notifications').where({ user_id: registration.body.user.id })).length, 0);
  assert.equal(await db('password_reset_codes').where({ user_id: registration.body.user.id }).first(), undefined);
  const retainedOrder = await db('orders').where({ customer_user_id: registration.body.user.id }).first();
  assert.ok(retainedOrder);
  const anonymizedDeliveryAddress = JSON.parse(retainedOrder.delivery_address);
  assert.equal(anonymizedDeliveryAddress.name, 'Deleted Customer');
  assert.equal(anonymizedDeliveryAddress.address, '');
  assert.equal(anonymizedDeliveryAddress.phone, '');
  assert.equal(await db('support_messages')
    .where({ sender_user_id: registration.body.user.id, sender_role: 'customer', sender_name: 'Deleted Customer' })
    .first() !== undefined, true);
  assert.equal(await db('seller_messages')
    .where({ customer_user_id: registration.body.user.id, sender_role: 'customer', sender_name: 'Deleted Customer' })
    .first() !== undefined, true);
  const customersAfterDelete = await request('/admin/customers', { cookie: adminLogin.cookie });
  assert.ok(!customersAfterDelete.body.customers.some((customer) => customer.id === registration.body.user.id));
  const retainedOrderStatusUpdate = await request(`/admin/orders/${orderBeforeCustomerDelete.body.order.id}/status`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
    body: { status: 'processing' }
  });
  assert.equal(retainedOrderStatusUpdate.response.status, 200);
  assert.equal((await db('notifications').where({ user_id: registration.body.user.id })).length, 0);
  const invalidatedCustomerSession = await request('/auth/me', { cookie: updatedCustomerPassword.cookie });
  assert.equal(invalidatedCustomerSession.body.user, null);
});

test('customers verify a private, expiring email code before changing their password', async () => {
  const email = 'password-reset@example.test';
  const registration = await request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Password Reset',
      email,
      phone: '09171234568',
      password: 'initial-password',
      role: 'customer'
    }
  });
  assert.equal(registration.response.status, 201);

  const unknownAccountRequest = await request('/auth/password-reset/request', {
    method: 'POST',
    body: { email: 'unknown-reset@example.test' }
  });
  const knownAccountRequest = await request('/auth/password-reset/request', {
    method: 'POST',
    body: { email }
  });
  assert.equal(unknownAccountRequest.response.status, 202);
  assert.equal(knownAccountRequest.response.status, 202);
  assert.deepEqual(unknownAccountRequest.body, knownAccountRequest.body);
  assert.equal(typeof knownAccountRequest.body.emailDeliveryAvailable, 'boolean');
  if (!knownAccountRequest.body.emailDeliveryAvailable) {
    assert.match(knownAccountRequest.body.message, /SMTP is not configured/i);
  }

  const user = await db('users').where({ email }).first();
  const reset = await db('password_reset_codes').where({ user_id: user.id }).first();
  assert.match(reset.code_hash, /^[a-f0-9]{64}$/);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const invalidCode = await request('/auth/password-reset/verify', {
      method: 'POST',
      body: { email, code: '000000' }
    });
    assert.equal(invalidCode.response.status, 400);
  }
  const resetAfterInvalidAttempts = await db('password_reset_codes').where({ user_id: user.id }).first();
  assert.equal(resetAfterInvalidAttempts.attempts, 3);
  await db('password_reset_codes').where({ user_id: user.id }).update({ attempts: 5 });
  const blockedCodeAttempt = await request('/auth/password-reset/verify', {
    method: 'POST',
    body: { email, code: '000000' }
  });
  assert.equal(blockedCodeAttempt.response.status, 400);
  assert.equal((await db('password_reset_codes').where({ user_id: user.id }).first()).attempts, 5);

  const knownCode = '246810';
  await db('password_reset_codes').where({ user_id: user.id }).update({
    code_hash: hashPasswordResetCode(user.id, knownCode, process.env.SESSION_SECRET),
    created_at: new Date(Date.now() - 61_000).toISOString(),
    attempts: 0
  });
  const verifiedCode = await request('/auth/password-reset/verify', {
    method: 'POST',
    body: { email, code: knownCode }
  });
  assert.equal(verifiedCode.response.status, 200);
  assert.match(verifiedCode.body.resetToken, /^[A-Za-z0-9_-]{43}$/);
  const verifiedReset = await db('password_reset_codes').where({ user_id: user.id }).first();
  assert.equal(verifiedReset.verified_token_hash, hashPasswordResetToken(user.id, verifiedCode.body.resetToken, process.env.SESSION_SECRET));
  const reusedCode = await request('/auth/password-reset/verify', {
    method: 'POST',
    body: { email, code: knownCode }
  });
  assert.equal(reusedCode.response.status, 400);

  const completedReset = await request('/auth/password-reset/confirm', {
    method: 'POST',
    body: { email, resetToken: verifiedCode.body.resetToken, password: 'new-password-123' }
  });
  assert.equal(completedReset.response.status, 200);
  assert.equal(await db('password_reset_codes').where({ user_id: user.id }).first(), undefined);
  assert.equal((await request('/auth/me', { cookie: registration.cookie })).body.user, null);

  const oldPasswordLogin = await request('/auth/login', {
    method: 'POST',
    body: { email, password: 'initial-password' }
  });
  assert.equal(oldPasswordLogin.response.status, 401);
  const newPasswordLogin = await request('/auth/login', {
    method: 'POST',
    body: { email, password: 'new-password-123' }
  });
  assert.equal(newPasswordLogin.response.status, 200);

  const secondCodeRequest = await request('/auth/password-reset/request', {
    method: 'POST',
    body: { email }
  });
  assert.equal(secondCodeRequest.response.status, 202);
  await db('password_reset_codes').where({ user_id: user.id }).update({
    code_hash: hashPasswordResetCode(user.id, knownCode, process.env.SESSION_SECRET),
    attempts: 0,
    expires_at: new Date(Date.now() - 1).toISOString(),
    created_at: new Date(Date.now() - 61_000).toISOString()
  });
  const expiredOtp = await request('/auth/password-reset/verify', {
    method: 'POST',
    body: { email, code: knownCode }
  });
  assert.equal(expiredOtp.response.status, 400);

  const replacementCodeRequest = await request('/auth/password-reset/request', {
    method: 'POST',
    body: { email }
  });
  assert.equal(replacementCodeRequest.response.status, 202);
  await db('password_reset_codes').where({ user_id: user.id }).update({
    code_hash: hashPasswordResetCode(user.id, knownCode, process.env.SESSION_SECRET),
    attempts: 0,
    created_at: new Date(Date.now() - 61_000).toISOString()
  });
  const replacementVerification = await request('/auth/password-reset/verify', {
    method: 'POST',
    body: { email, code: knownCode }
  });
  assert.equal(replacementVerification.response.status, 200);
  await db('password_reset_codes').where({ user_id: user.id }).update({
    verified_token_expires_at: new Date(Date.now() - 1).toISOString()
  });
  const expiredToken = await request('/auth/password-reset/confirm', {
    method: 'POST',
    body: { email, resetToken: replacementVerification.body.resetToken, password: 'another-new-password' }
  });
  assert.equal(expiredToken.response.status, 400);
  const restartAfterVerification = await request('/auth/password-reset/request', {
    method: 'POST',
    body: { email }
  });
  assert.equal(restartAfterVerification.response.status, 202);
  const restartedReset = await db('password_reset_codes').where({ user_id: user.id }).first();
  assert.equal(restartedReset.verified_token_hash, null);
});
