import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import express from 'express';
import multer from 'multer';
import session from 'express-session';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { db } from './database.js';
import { findAddressLocationMismatch } from './address-check.js';
import { assignUnownedRegionalProducts } from './regional-products.js';
import { findProvince, isOfficialLocation, listBarangayNames, listCityNames, listProvinceNames, listRegionTree } from './locations.js';
import { productsWithLocation } from './product-queries.js';
import { customerReviews, productReviews, saveReview, withScores } from './reviews.js';
import { emailNotificationsEnabled, sendEmailNotification } from './email-notifications.js';
import {
  generatePasswordResetToken,
  generatePasswordResetCode,
  hashPasswordResetCode,
  hashPasswordResetToken,
  passwordResetCodeMatches,
  passwordResetTokenMatches
} from './password-reset.js';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(serverDirectory, '..');
const sellerDocumentsDirectory = path.resolve(projectDirectory, process.env.SELLER_DOCUMENTS_DIR || '../e-baligya-private-data/seller-documents');
const productImagesDirectory = path.resolve(projectDirectory, process.env.PRODUCT_IMAGES_DIR || '../e-baligya-private-data/product-images');
const profileImagesDirectory = path.resolve(projectDirectory, process.env.PROFILE_IMAGES_DIR || '../e-baligya-private-data/profile-images');
const isProduction = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET || (!isProduction ? randomUUID() : '');
const appOrigin = process.env.APP_ORIGIN || 'http://localhost:5173';
const allowedOrderStatuses = new Set(['pending', 'processing', 'shipped', 'delivered', 'cancelled']);
const sellerOrderStatusRanks = { pending: 0, processing: 1, shipped: 2, delivered: 3 };
const formatCurrency = (amount) => new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP'
}).format(amount);
const sellerDocumentFields = [
  { field: 'businessPermit', type: 'businessPermit' },
  { field: 'governmentId', type: 'governmentId' }
];
const sellerDocumentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2, fields: 12, parts: 14 }
}).fields(sellerDocumentFields.map(({ field }) => ({ name: field, maxCount: 1 })));
const sellerProductImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 12, parts: 14 }
}).single('imageFile');
const profileImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 6, parts: 7 }
}).single('profilePhoto');

async function notifyOrderStatus(orderId, status, sellerStatus = '') {
  const order = await db('orders').where({ id: orderId }).first();
  if (!order) return;
  const [customer, items] = await Promise.all([
    db('users').where({ id: order.customer_user_id }).select('name', 'email', 'role').first(),
    db('order_items').where({ order_id: order.id })
  ]);
  if (customer?.role !== 'customer') return;
  let deliveryAddress = {};
  try {
    deliveryAddress = JSON.parse(order.delivery_address || '{}');
  } catch (error) {
    console.error(`Unable to read delivery address for order ${order.order_number}:`, error);
  }
  const recipient = deliveryAddress.email || customer?.email;
  const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
  const sellerUpdate = sellerStatus
    ? `\nSeller fulfillment update: ${sellerStatus.charAt(0).toUpperCase() + sellerStatus.slice(1)}`
    : '';
  await createUserNotification(order.customer_user_id, 'customer', {
    type: 'order.status',
    title: `Order ${statusLabel}`,
    message: `Order ${order.order_number} is now ${statusLabel}${sellerStatus ? `; a seller marked their items ${sellerStatus}` : ''}.`,
    target: 'orders'
  });
  if (!recipient) return;
  await sendEmailNotification({
    to: recipient,
    subject: `Order ${order.order_number} update: ${statusLabel}`,
    text: [
      `Hello ${deliveryAddress.name || customer?.name || 'Customer'},`,
      '',
      `Your order ${order.order_number} is now ${statusLabel}.${sellerUpdate}`,
      `Order total: ${formatCurrency(order.total)}`,
      `Items: ${items.map((item) => `${item.name} x ${item.quantity}`).join(', ')}`,
      '',
      'You can review your order in your E-Baligya account.'
    ].join('\n')
  });
}

async function notifyMessageRecipient(to, subject, senderName, message, context) {
  if (!to) return;
  await sendEmailNotification({
    to,
    subject,
    text: [
      `Hello,`,
      '',
      `${senderName} sent you a message${context ? ` about ${context}` : ''}:`,
      '',
      message,
      '',
      'Sign in to E-Baligya to view the conversation and reply.'
    ].join('\n')
  });
}

async function createUserNotification(userId, recipientRole, { type, title, message, target }) {
  if (!userId) return;
  try {
    const user = await db('users').where({ id: userId }).select('role').first();
    if (!user || user.role !== recipientRole) {
      console.error(`Not creating ${recipientRole} notification for user ${userId} with role ${user?.role || 'unknown'}.`);
      return;
    }
    await db('notifications').insert({
      id: randomUUID(),
      user_id: userId,
      recipient_role: recipientRole,
      type,
      title: title.slice(0, 120),
      message: message.slice(0, 500),
      target,
      created_at: new Date().toISOString(),
      read_at: null
    });
  } catch (error) {
    console.error('Failed to save an in-app notification:', error);
  }
}

async function createNotificationsForUsers(userIds, recipientRole, notification) {
  await Promise.all([...new Set(userIds)].map((userId) => createUserNotification(userId, recipientRole, notification)));
}

async function createAdminNotifications(notification) {
  const adminIds = await db('users').where({ role: 'admin' }).pluck('id');
  await createNotificationsForUsers(adminIds, 'admin', notification);
}

function parseSellerRegistrationDocuments(req, res, next) {
  sellerDocumentUpload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Each seller document must be 5 MB or smaller.'
        : 'Upload one business permit and one government-issued ID.';
      return res.status(400).json({ error: message });
    }
    next(error);
  });
}

function parseSellerProductImage(req, res, next) {
  sellerProductImageUpload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Product images must be 5 MB or smaller.'
        : 'Upload one product image as JPG, PNG, or WebP.';
      return res.status(400).json({ error: message });
    }
    next(error);
  });
}

function parseProfileImage(req, res, next) {
  profileImageUpload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      return res.status(400).json({
        error: error.code === 'LIMIT_FILE_SIZE'
          ? 'Profile photos must be 5 MB or smaller.'
          : 'Upload one JPG, PNG, or WebP profile photo.'
      });
    }
    next(error);
  });
}

function detectProductImageFormat(buffer, mimeType) {
  const formats = [
    {
      extension: '.jpg',
      mimeType: 'image/jpeg',
      matches: buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
    },
    {
      extension: '.png',
      mimeType: 'image/png',
      matches: buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    },
    {
      extension: '.webp',
      mimeType: 'image/webp',
      matches: buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
    }
  ];
  return formats.find((format) => format.mimeType === mimeType && format.matches) || null;
}

function detectDocumentFormat(buffer) {
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { extension: '.pdf', mimeType: 'application/pdf' };
  }
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    return { extension: '.jpg', mimeType: 'image/jpeg' };
  }
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { extension: '.png', mimeType: 'image/png' };
  }
  return null;
}

if (!sessionSecret) {
  throw new Error('SESSION_SECRET must be set in production.');
}

class DatabaseSessionStore extends session.Store {
  get(id, callback) {
    db('sessions').where({ sid: id }).first()
      .then(async (record) => {
        if (!record) return callback(null, null);
        if (Date.parse(record.expires_at) <= Date.now()) {
          await db('sessions').where({ sid: id }).delete();
          return callback(null, null);
        }
        callback(null, JSON.parse(record.sess));
      })
      .catch(callback);
  }

  set(id, data, callback = () => {}) {
    const expiresAt = data.cookie?.expires
      ? new Date(data.cookie.expires).toISOString()
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db('sessions').insert({ sid: id, sess: JSON.stringify(data), expires_at: expiresAt })
      .onConflict('sid')
      .merge(['sess', 'expires_at'])
      .then(() => callback())
      .catch(callback);
  }

  touch(id, data, callback = () => {}) {
    this.set(id, data, callback);
  }

  destroy(id, callback = () => {}) {
    db('sessions').where({ sid: id }).delete()
      .then(() => callback())
      .catch(callback);
  }
}

const sessionMiddleware = session({
  name: 'ebaligya.sid',
  secret: sessionSecret,
  store: new DatabaseSessionStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', isProduction ? 1 : false);
app.use(helmet({ contentSecurityPolicy: false }));

app.use(express.json({ limit: '32kb' }));
app.use('/api', (req, res, next) => {
  const origin = req.get('origin');
  if (origin && origin !== appOrigin) return res.status(403).json({ error: 'Request origin is not allowed.' });
  next();
});
app.use('/api', sessionMiddleware);
// The admin and seller consoles poll every few seconds, often from a shared address.
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 2000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests. Try again in a few minutes.' }
}));

function publicUser(user) {
  const nameParts = String(user.name || '').trim().split(/\s+/);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    firstName: user.first_name || nameParts[0] || '',
    lastName: user.last_name || nameParts.slice(1).join(' ') || '',
    phone: user.phone,
    profileImage: user.profile_image ? `/api/profile-images/${user.profile_image}` : '',
    role: user.role,
    sellerStatus: user.seller_status || null,
    sellerProvince: user.seller_province || null,
    sellerRegion: user.seller_region || null,
    sellerIsland: user.seller_island || null,
    sellerCity: user.seller_city || null,
    sellerBarangay: user.seller_barangay || null,
    addresses: (user.addresses || []).map((address) => ({
      id: address.id,
      label: address.label,
      name: address.name,
      phone: address.phone,
      email: address.email,
      address: address.address,
      barangay: address.barangay || '',
      city: address.city,
      province: address.province,
      isDefault: Boolean(address.is_default)
    }))
  };
}

async function loadCurrentUser(req) {
  if (!req.session.userId) return null;
  const user = await db('users').where({ id: req.session.userId }).first();
  if (!user) {
    req.session.destroy(() => {});
    return null;
  }
  if (user.role === 'seller') {
    const seller = await db('seller_profiles').where({ user_id: user.id }).first();
    user.seller_status = seller?.status || 'pending';
    const location = await findProvince(db, seller?.province);
    user.seller_province = seller?.province || '';
    user.seller_region = location?.region || '';
    user.seller_island = location?.island || '';
    user.seller_city = seller?.city || '';
    user.seller_barangay = seller?.barangay || '';
  }
  if (user.role === 'customer') {
    user.addresses = await db('customer_addresses').where({ customer_user_id: user.id }).orderBy('created_at');
  }
  return user;
}

async function requireUser(req, res, next) {
  try {
    const user = await loadCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in is required.' });
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

async function deliveryAddressError(address) {
  const incomplete = 'Enter a complete delivery address.';
  if (!address || typeof address !== 'object') return incomplete;
  const requiredFieldsAreValid = ['name', 'phone', 'address', 'barangay', 'city', 'province'].every((field) =>
    typeof address[field] === 'string' && address[field].trim().length > 0 && address[field].length <= 240
  ) && address.barangay.length <= 100;
  if (!requiredFieldsAreValid || !(await isOfficialLocation(db, address))) return incomplete;
  const [provinces, cities] = await Promise.all([
    listProvinceNames(db),
    db('cities').select({ name: 'name', province: 'province_name' })
  ]);
  return findAddressLocationMismatch(address, { provinces, cities });
}

async function savedAddressError(address) {
  const error = await deliveryAddressError(address);
  if (error) return error;
  return address.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.email)
    ? 'Enter a valid email address for this delivery contact.'
    : '';
}

function isValidPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return /^09\d{9}$/.test(digits) || /^639\d{9}$/.test(digits);
}

function orderResponse(order, items = []) {
  return {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status,
    paymentStatus: order.payment_status,
    paymentMethod: order.payment_method,
    deliveryAddress: JSON.parse(order.delivery_address),
    subtotal: order.subtotal,
    shippingFee: order.shipping_fee,
    total: order.total,
    createdAt: order.created_at,
    items: items.map((item) => ({
      productId: item.product_id,
      sellerUserId: item.seller_user_id,
      name: item.name,
      maker: item.maker,
      unitPrice: item.unit_price,
      quantity: item.quantity
    }))
  };
}

function sellerMessageResponse(message) {
  return {
    id: message.id,
    threadId: message.thread_id,
    customerUserId: message.customer_user_id,
    senderRole: message.sender_role,
    productId: message.product_id,
    productName: message.product_name,
    senderName: message.sender_name,
    senderEmail: message.sender_email,
    message: message.message,
    readAt: message.read_at,
    createdAt: message.created_at
  };
}

function supportMessageResponse(message) {
  return {
    id: message.id,
    threadId: message.thread_id,
    senderRole: message.sender_role,
    senderUserId: message.sender_user_id,
    senderName: message.sender_name,
    senderEmail: message.sender_email,
    subject: message.subject || (message.sender_role === 'seller' ? 'Seller support request' : 'Customer support request'),
    orderReference: message.order_reference,
    message: message.message,
    resolvedAt: message.resolved_at || null,
    readAt: message.read_at,
    createdAt: message.created_at
  };
}

function aggregateSellerOrderStatus(statuses, fallbackStatus) {
  if (statuses.some((status) => status === 'cancelled')) return 'cancelled';
  const fulfillmentStatuses = statuses.filter((status) => status in sellerOrderStatusRanks);
  if (fulfillmentStatuses.length === 0) return fallbackStatus;
  return fulfillmentStatuses.reduce((slowest, status) =>
    sellerOrderStatusRanks[status] < sellerOrderStatusRanks[slowest] ? status : slowest
  );
}

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/locations', async (req, res) => {
  const provinceName = String(req.query.province || '').trim();
  const municipalityName = String(req.query.municipality || '').trim();
  if (!provinceName) {
    if (municipalityName) return res.status(400).json({ error: 'Select a valid province first.' });
    return res.json({ provinces: await listProvinceNames(db) });
  }

  const municipalities = await listCityNames(db, provinceName);
  if (!municipalities) return res.status(400).json({ error: 'Select a valid province.' });
  if (!municipalityName) return res.json({ municipalities });

  const barangays = await listBarangayNames(db, provinceName, municipalityName);
  if (!barangays) return res.status(400).json({ error: 'Select a valid city or municipality.' });
  res.json({ barangays });
});

app.get('/api/regions', async (req, res) => res.json(await listRegionTree(db)));

app.get('/api/store-config', (req, res) => {
  res.json({
    shippingFee: Number.parseInt(process.env.DEFAULT_SHIPPING_FEE || '120', 10)
  });
});

app.get('/api/products', async (req, res) => {
  const products = await productsWithLocation(db)
    .where({ 'products.status': 'active' })
    .orderBy('regions.code')
    .orderBy('products.name');
  res.json({ products: (await withScores(db, products)).map((product) => ({
    id: product.id,
    name: product.name,
    maker: product.maker,
    region: product.region,
    island: product.island,
    province: product.province,
    city: product.city,
    barangay: product.barangay,
    price: product.price,
    stock: product.stock,
    badge: product.badge,
    description: product.description,
    image: product.image,
    rating: product.rating,
    reviewCount: product.reviewCount
  })) });
});

app.get('/api/products/:productId/reviews', async (req, res) => {
  if (!(await db('products').where({ id: req.params.productId }).first('id'))) {
    return res.status(404).json({ error: 'Product not found.' });
  }
  res.json(await productReviews(db, req.params.productId));
});

app.put('/api/products/:productId/review', requireUser, requireRole('customer'), async (req, res) => {
  res.json({ review: await saveReview(db, req.user.id, req.params.productId, req.body) });
});

app.get('/api/reviews/mine', requireUser, requireRole('customer'), async (req, res) => {
  res.json({ reviews: await customerReviews(db, req.user.id) });
});

app.post('/api/messages', requireUser, requireRole('customer'), async (req, res) => {
  const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!productId || productId.length > 80) return res.status(400).json({ error: 'Choose a valid product.' });
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }

  const product = await productsWithLocation(db)
    .where({ 'products.id': productId, 'products.status': 'active' })
    .first();
  if (!product) return res.status(404).json({ error: 'The product is unavailable.' });
  let sellerUserId = product.seller_user_id;
  if (!sellerUserId) {
    const regionalSeller = await db('seller_profiles')
      .join('users', 'seller_profiles.user_id', 'users.id')
      .join('provinces', 'seller_profiles.province', 'provinces.name')
      .where({ 'seller_profiles.status': 'approved', 'provinces.region_code': product.region })
      .select('seller_profiles.user_id', 'seller_profiles.store_name')
      .first();
    if (regionalSeller) {
      sellerUserId = regionalSeller.user_id;
      const claimed = await db('products')
        .where({ id: product.id })
        .whereNull('seller_user_id')
        .update({ seller_user_id: sellerUserId, maker: regionalSeller.store_name });
      if (!claimed) {
        const refreshedProduct = await db('products').where({ id: product.id }).first();
        sellerUserId = refreshedProduct?.seller_user_id;
      }
    }
  }
  if (!sellerUserId) {
    return res.status(404).json({ error: 'The product seller is unavailable.' });
  }
  const sellerProfile = await db('seller_profiles').where({ user_id: sellerUserId }).first();
  if (!sellerProfile || sellerProfile.status !== 'approved') return res.status(404).json({ error: 'The product seller is unavailable.' });

  const messageId = randomUUID();
  const record = {
    id: messageId,
    thread_id: messageId,
    seller_user_id: sellerUserId,
    customer_user_id: req.user.id,
    product_id: product.id,
    product_name: product.name,
    sender_role: 'customer',
    sender_name: req.user.name,
    sender_email: req.user.email,
    message: messageText,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('seller_messages').insert(record);
  await createUserNotification(sellerUserId, 'seller', {
    type: 'message.product',
    title: 'New customer message',
    message: `${req.user.name} asked about ${product.name}.`,
    target: 'messages'
  });
  res.status(201).json({ message: sellerMessageResponse(record) });
});

app.get('/api/customer/messages', requireUser, requireRole('customer'), async (req, res) => {
  const messages = await db('seller_messages')
    .where({ customer_user_id: req.user.id })
    .orderBy('created_at', 'asc');
  res.json({
    messages: messages.map(sellerMessageResponse),
    unreadCount: messages.filter((message) => message.sender_role === 'seller' && !message.read_at).length
  });
});

app.post('/api/customer/messages/:threadId/replies', requireUser, requireRole('customer'), async (req, res) => {
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  const originalMessage = await db('seller_messages')
    .where({ thread_id: req.params.threadId, customer_user_id: req.user.id })
    .first();
  if (!originalMessage) return res.status(404).json({ error: 'Seller conversation not found.' });

  const reply = {
    id: randomUUID(),
    thread_id: originalMessage.thread_id,
    seller_user_id: originalMessage.seller_user_id,
    customer_user_id: req.user.id,
    product_id: originalMessage.product_id,
    product_name: originalMessage.product_name,
    sender_role: 'customer',
    sender_name: req.user.name,
    sender_email: req.user.email,
    message: messageText,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('seller_messages').insert(reply);
  await createUserNotification(originalMessage.seller_user_id, 'seller', {
    type: 'message.product',
    title: 'New customer reply',
    message: `${req.user.name} replied about ${originalMessage.product_name}.`,
    target: 'messages'
  });
  res.status(201).json({ message: sellerMessageResponse(reply) });
});

app.patch('/api/customer/messages/:threadId/read', requireUser, requireRole('customer'), async (req, res) => {
  const threadMessages = await db('seller_messages')
    .where({ thread_id: req.params.threadId, customer_user_id: req.user.id })
    .orderBy('created_at', 'asc');
  if (!threadMessages.length) return res.status(404).json({ error: 'Seller conversation not found.' });
  const unreadReplies = threadMessages.filter((message) => message.sender_role === 'seller' && !message.read_at);
  if (!unreadReplies.length) return res.json({ threadId: req.params.threadId, readAt: null });
  const readAt = new Date().toISOString();
  await db('seller_messages')
    .where({ thread_id: req.params.threadId, customer_user_id: req.user.id, sender_role: 'seller' })
    .whereNull('read_at')
    .update({ read_at: readAt });
  res.json({ message: sellerMessageResponse({ ...unreadReplies[0], read_at: readAt }) });
});

app.post('/api/support/messages', requireUser, requireRole('customer'), async (req, res) => {
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const orderReference = typeof req.body?.orderReference === 'string' ? req.body.orderReference.trim() : '';
  if (!subject || subject.length > 180) {
    return res.status(400).json({ error: 'Ticket title must be between 1 and 180 characters.' });
  }
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  if (orderReference.length > 100) {
    return res.status(400).json({ error: 'Order reference must be 100 characters or fewer.' });
  }

  const sender = req.user;
  const messageId = randomUUID();
  const record = {
    id: messageId,
    thread_id: messageId,
    sender_user_id: sender?.id || null,
    sender_role: 'customer',
    sender_name: sender?.name || 'Customer',
    sender_email: sender.email,
    subject,
    order_reference: orderReference || null,
    message: messageText,
    resolved_at: null,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('support_messages').insert(record);
  await createAdminNotifications({
    type: 'message.support',
    title: 'New customer support ticket',
    message: `${record.sender_name}: ${subject}`,
    target: 'support'
  });
  await notifyMessageRecipient(
    process.env.ADMIN_EMAIL,
    `New customer support ticket: ${subject}`,
    record.sender_name,
    messageText,
    orderReference ? `order ${orderReference}` : ''
  );
  res.status(201).json({ message: supportMessageResponse(record) });
});

app.get('/api/customer/support/messages', requireUser, requireRole('customer'), async (req, res) => {
  const threadIds = await db('support_messages')
    .where({ sender_user_id: req.user.id, sender_role: 'customer' })
    .distinct('thread_id')
    .pluck('thread_id');
  const messages = threadIds.length
    ? await db('support_messages').whereIn('thread_id', threadIds).orderBy('created_at', 'asc')
    : [];
  res.json({
    messages: messages.map(supportMessageResponse),
    unreadCount: messages.filter((message) => message.sender_role === 'admin' && !message.read_at).length
  });
});

app.post('/api/customer/support/messages/:threadId/replies', requireUser, requireRole('customer'), async (req, res) => {
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  const originalMessage = await db('support_messages')
    .where({
      thread_id: req.params.threadId,
      sender_user_id: req.user.id,
      sender_role: 'customer'
    })
    .first();
  if (!originalMessage) return res.status(404).json({ error: 'Support conversation not found.' });

  const reply = {
    id: randomUUID(),
    thread_id: originalMessage.thread_id,
    sender_user_id: req.user.id,
    sender_role: 'customer',
    sender_name: req.user.name,
    sender_email: req.user.email,
    subject: originalMessage.subject,
    order_reference: originalMessage.order_reference,
    message: messageText,
    resolved_at: null,
    read_at: null,
    created_at: new Date().toISOString()
  };
  if (originalMessage.resolved_at) {
    await db('support_messages').where({ thread_id: originalMessage.thread_id }).update({ resolved_at: null });
  }
  await db('support_messages').insert(reply);
  await createAdminNotifications({
    type: 'message.support',
    title: 'Customer replied to support',
    message: `${req.user.name}: ${messageText}`,
    target: 'support'
  });
  res.status(201).json({ message: supportMessageResponse(reply) });
});

app.patch('/api/customer/support/messages/:threadId/read', requireUser, requireRole('customer'), async (req, res) => {
  const originalMessage = await db('support_messages')
    .where({
      thread_id: req.params.threadId,
      sender_user_id: req.user.id,
      sender_role: 'customer'
    })
    .first();
  if (!originalMessage) return res.status(404).json({ error: 'Support conversation not found.' });

  const unreadReplies = await db('support_messages')
    .where({ thread_id: req.params.threadId, sender_role: 'admin' })
    .whereNull('read_at')
    .orderBy('created_at', 'asc');
  if (!unreadReplies.length) return res.json({ threadId: req.params.threadId, readAt: null });
  const readAt = new Date().toISOString();
  await db('support_messages')
    .where({ thread_id: req.params.threadId, sender_role: 'admin' })
    .whereNull('read_at')
    .update({ read_at: readAt });
  res.json({ message: supportMessageResponse({ ...unreadReplies[0], read_at: readAt }) });
});

app.get('/api/seller/support/messages', requireUser, requireRole('seller'), async (req, res) => {
  const threadIds = await db('support_messages')
    .where({ sender_user_id: req.user.id, sender_role: 'seller' })
    .distinct('thread_id')
    .pluck('thread_id');
  const messages = threadIds.length
    ? await db('support_messages').whereIn('thread_id', threadIds).orderBy('created_at', 'asc')
    : [];
  res.json({
    messages: messages.map(supportMessageResponse),
    unreadCount: messages.filter((message) => message.sender_role === 'admin' && !message.read_at).length
  });
});

app.post('/api/seller/support/messages', requireUser, requireRole('seller'), async (req, res) => {
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  const messageId = randomUUID();
  const record = {
    id: messageId,
    thread_id: messageId,
    sender_user_id: req.user.id,
    sender_role: 'seller',
    sender_name: req.user.name,
    sender_email: req.user.email,
    subject: 'Seller support request',
    order_reference: null,
    message: messageText,
    resolved_at: null,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('support_messages').insert(record);
  await createAdminNotifications({
    type: 'message.support',
    title: 'New seller message',
    message: `${req.user.name}: ${messageText}`,
    target: 'support'
  });
  await notifyMessageRecipient(
    process.env.ADMIN_EMAIL,
    'New seller message for the administrator',
    req.user.name,
    messageText,
    'seller support'
  );
  res.status(201).json({ message: supportMessageResponse(record) });
});

app.post('/api/seller/support/messages/:threadId/replies', requireUser, requireRole('seller'), async (req, res) => {
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  const originalMessage = await db('support_messages')
    .where({ thread_id: req.params.threadId, sender_user_id: req.user.id, sender_role: 'seller' })
    .first();
  if (!originalMessage) return res.status(404).json({ error: 'Administrator conversation not found.' });
  const reply = {
    id: randomUUID(),
    thread_id: originalMessage.thread_id,
    sender_user_id: req.user.id,
    sender_role: 'seller',
    sender_name: req.user.name,
    sender_email: req.user.email,
    subject: originalMessage.subject,
    order_reference: originalMessage.order_reference,
    message: messageText,
    resolved_at: originalMessage.resolved_at || null,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('support_messages').insert(reply);
  await createAdminNotifications({
    type: 'message.support',
    title: 'Seller replied to support',
    message: `${req.user.name}: ${messageText}`,
    target: 'support'
  });
  res.status(201).json({ message: supportMessageResponse(reply) });
});

app.patch('/api/seller/support/messages/:threadId/read', requireUser, requireRole('seller'), async (req, res) => {
  const sellerMessage = await db('support_messages')
    .where({ thread_id: req.params.threadId, sender_user_id: req.user.id, sender_role: 'seller' })
    .first();
  if (!sellerMessage) return res.status(404).json({ error: 'Administrator conversation not found.' });
  const readAt = new Date().toISOString();
  await db('support_messages')
    .where({ thread_id: req.params.threadId, sender_role: 'admin' })
    .whereNull('read_at')
    .update({ read_at: readAt });
  res.json({ threadId: req.params.threadId, readAt });
});

app.get('/api/auth/me', async (req, res, next) => {
  try {
    const user = await loadCurrentUser(req);
    res.json({ user: user ? publicUser(user) : null });
  } catch (error) {
    next(error);
  }
});

app.get('/api/notifications', requireUser, async (req, res) => {
  const [notifications, unread] = await Promise.all([
    db('notifications')
      .where({ user_id: req.user.id, recipient_role: req.user.role })
      .orderBy('created_at', 'desc')
      .limit(50),
    db('notifications')
      .where({ user_id: req.user.id, recipient_role: req.user.role })
      .whereNull('read_at')
      .count({ count: '*' })
      .first()
  ]);
  res.json({
    notifications: notifications.map((notification) => ({
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      target: notification.target,
      createdAt: notification.created_at,
      readAt: notification.read_at,
      isRead: Boolean(notification.read_at)
    })),
    unreadCount: Number(unread.count)
  });
});

app.patch('/api/notifications/read-all', requireUser, async (req, res) => {
  const readAt = new Date().toISOString();
  await db('notifications')
    .where({ user_id: req.user.id, recipient_role: req.user.role })
    .whereNull('read_at')
    .update({ read_at: readAt });
  res.json({ readAt });
});

app.patch('/api/notifications/:notificationId/read', requireUser, async (req, res) => {
  const readAt = new Date().toISOString();
  const updated = await db('notifications')
    .where({ id: req.params.notificationId, user_id: req.user.id, recipient_role: req.user.role })
    .whereNull('read_at')
    .update({ read_at: readAt });
  if (!updated) {
    const notification = await db('notifications')
      .where({ id: req.params.notificationId, user_id: req.user.id, recipient_role: req.user.role })
      .first('id', 'read_at');
    if (!notification) return res.status(404).json({ error: 'Notification not found.' });
    return res.json({ notificationId: notification.id, readAt: notification.read_at });
  }
  res.json({ notificationId: req.params.notificationId, readAt });
});

const authLimitOptions = {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again later.' }
};
const registerLimiter = rateLimit(authLimitOptions);
const loginLimiter = rateLimit({ ...authLimitOptions, skipSuccessfulRequests: true });

app.post('/api/auth/register', registerLimiter, parseSellerRegistrationDocuments, async (req, res) => {
  const { email, password, name, firstName: suppliedFirstName, lastName: suppliedLastName, phone = '', role = 'customer', storeName = '', province = '', city = '', barangay = '' } = req.body || {};
  const sellerProvince = typeof province === 'string' ? province.trim() : '';
  const sellerCity = typeof city === 'string' ? city.trim() : '';
  const sellerBarangay = typeof barangay === 'string' ? barangay.trim() : '';
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ error: 'Password must be at least 6 characters and no more than 72 UTF-8 bytes.' });
  }
  const firstName = typeof suppliedFirstName === 'string'
    ? suppliedFirstName.trim()
    : String(name || '').trim().split(/\s+/)[0] || '';
  const lastName = typeof suppliedLastName === 'string'
    ? suppliedLastName.trim()
    : String(name || '').trim().split(/\s+/).slice(1).join(' ');
  const combinedName = `${firstName} ${lastName}`.trim();
  if (firstName.length < 1 || firstName.length > 80 || lastName.length < 1 || lastName.length > 80) {
    return res.status(400).json({ error: 'Enter your first name and last name.' });
  }
  if (combinedName.length > 160) {
    return res.status(400).json({ error: 'The combined name is too long.' });
  }
  if (typeof phone !== 'string' || !isValidPhone(phone)) {
    return res.status(400).json({ error: 'Enter a valid Philippine mobile number.' });
  }
  if (!['customer', 'seller'].includes(role)) return res.status(400).json({ error: 'Invalid account type.' });
  const sellerLocation = role === 'seller' && sellerProvince.length <= 100
    ? await findProvince(db, sellerProvince)
    : null;
  const sellerLocationIsOfficial = Boolean(sellerLocation)
    && await isOfficialLocation(db, { province: sellerProvince, city: sellerCity, barangay: sellerBarangay });
  if (role === 'seller' && (
    typeof storeName !== 'string' || storeName.trim().length < 2 || storeName.length > 160
    || !sellerLocationIsOfficial
  )) {
    return res.status(400).json({ error: 'Seller accounts need a store name, valid province, city or municipality, and barangay.' });
  }
  const uploadedFiles = req.files || {};
  const uploadedSellerDocuments = [];
  if (role === 'seller') {
    for (const { field, type } of sellerDocumentFields) {
      const file = uploadedFiles[field]?.[0];
      if (!file) return res.status(400).json({ error: 'Upload both your business permit and a government-issued ID.' });
      const format = detectDocumentFormat(file.buffer);
      if (!format) return res.status(400).json({ error: 'Documents must be PDF, JPG, or PNG files.' });
      uploadedSellerDocuments.push({ type, file, ...format });
    }
  } else if (Object.values(uploadedFiles).some((files) => files.length > 0)) {
    return res.status(400).json({ error: 'Verification documents can only be uploaded for seller registration.' });
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  const documentRecords = uploadedSellerDocuments.map(({ type, extension, mimeType }) => ({
    id: randomUUID(),
    seller_user_id: id,
    document_type: type,
    storage_name: `${randomUUID()}${extension}`,
    mime_type: mimeType,
    created_at: now
  }));
  const writtenDocumentNames = [];
  try {
    if (documentRecords.length) {
      await mkdir(sellerDocumentsDirectory, { recursive: true, mode: 0o700 });
      for (let index = 0; index < documentRecords.length; index += 1) {
        const document = documentRecords[index];
        await writeFile(
          path.join(sellerDocumentsDirectory, document.storage_name),
          uploadedSellerDocuments[index].file.buffer,
          { flag: 'wx', mode: 0o600 }
        );
        writtenDocumentNames.push(document.storage_name);
      }
    }
    await db.transaction(async (trx) => {
      await trx('users').insert({
        id,
        email: normalizedEmail,
        name: combinedName,
        first_name: firstName,
        last_name: lastName,
        phone: String(phone).trim().slice(0, 40),
        password_hash: await bcrypt.hash(password, 12),
        role,
        created_at: now,
        updated_at: now
      });
      if (role === 'seller') {
        await trx('seller_profiles').insert({
          user_id: id,
          store_name: storeName.trim(),
          business_name: '',
          province: sellerProvince,
          city: sellerCity,
          barangay: sellerBarangay,
          status: 'pending',
          created_at: now,
          updated_at: now
        });
        await trx('seller_documents').insert(documentRecords);
      }
    });
  } catch (error) {
    await Promise.all(writtenDocumentNames.map(async (storageName) => {
      try {
        await unlink(path.join(sellerDocumentsDirectory, storageName));
      } catch (cleanupError) {
        console.error('Seller document cleanup failed:', cleanupError);
      }
    }));
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === '23505') {
      return res.status(409).json({ error: 'An account already uses this email.' });
    }
    throw error;
  }

  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
  req.session.userId = id;
  const user = await db('users').where({ id }).first();
  if (role === 'seller') {
    user.seller_status = 'pending';
    user.seller_province = sellerProvince;
    user.seller_region = sellerLocation.region;
    user.seller_island = sellerLocation.island;
    user.seller_city = sellerCity;
    user.seller_barangay = sellerBarangay;
  }
  res.status(201).json({ user: publicUser(user) });
});

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  const identifier = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = identifier === 'admin'
    ? await db('users').where({ role: 'admin' }).first()
    : await db('users').where({ email: identifier }).first();
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
  req.session.userId = user.id;
  const freshUser = await loadCurrentUser(req);
  res.json({ user: publicUser(freshUser) });
});

const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many reset requests. Try again later.' }
});
const passwordResetConfirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many reset attempts. Try again later.' }
});
const passwordResetRequestMessage = emailNotificationsEnabled
  ? 'If an account matches that email, a reset code will be sent. Check your inbox and spam folder.'
  : 'Password reset email cannot be sent because SMTP is not configured. Ask the marketplace administrator to configure email delivery.';
const invalidPasswordResetMessage = 'The reset code or reset session is invalid or expired.';

app.post('/api/auth/password-reset/request', passwordResetRequestLimiter, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254) {
    const user = await db('users').where({ email }).first('id', 'email', 'name');
    if (user) {
      const currentTime = Date.now();
      const existingReset = await db('password_reset_codes').where({ user_id: user.id }).first();
      const withinResendCooldown = existingReset
        && !existingReset.verified_token_hash
        && Date.parse(existingReset.expires_at) > currentTime
        && currentTime - Date.parse(existingReset.created_at) < 60_000;
      if (!withinResendCooldown) {
        const code = generatePasswordResetCode();
        const createdAt = new Date(currentTime).toISOString();
        const expiresAt = new Date(currentTime + 10 * 60 * 1000).toISOString();
        await db('password_reset_codes')
          .insert({
            user_id: user.id,
            code_hash: hashPasswordResetCode(user.id, code, sessionSecret),
            created_at: createdAt,
            expires_at: expiresAt,
            attempts: 0,
            verified_token_hash: null,
            verified_token_expires_at: null
          })
          .onConflict('user_id')
          .merge(['code_hash', 'created_at', 'expires_at', 'attempts', 'verified_token_hash', 'verified_token_expires_at']);
        await sendEmailNotification({
          to: user.email,
          subject: 'Your E-Baligya password reset code',
          text: [
            `Hello ${user.name},`,
            '',
            `Your password reset code is ${code}.`,
            'This code expires in 10 minutes and can be used only once.',
            'If you did not request a password reset, you can ignore this email.'
          ].join('\n')
        });
      }
    }
  }
  res.status(202).json({
    message: passwordResetRequestMessage,
    emailDeliveryAvailable: emailNotificationsEnabled
  });
});

app.post('/api/auth/password-reset/verify', passwordResetConfirmLimiter, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: invalidPasswordResetMessage });
  }

  const user = await db('users').where({ email }).first('id', 'email', 'name');
  const rawToken = generatePasswordResetToken();
  const tokenExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const verification = user ? await db.transaction(async (trx) => {
    let resetQuery = trx('password_reset_codes').where({ user_id: user.id });
    if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
      resetQuery = resetQuery.forUpdate();
    }
    const reset = await resetQuery.first();
    if (
      !reset
      || Date.parse(reset.expires_at) <= Date.now()
      || reset.attempts >= 5
      || reset.verified_token_hash
    ) return false;
    if (!passwordResetCodeMatches(user.id, code, reset.code_hash, sessionSecret)) {
      await trx('password_reset_codes').where({ user_id: user.id }).increment('attempts', 1);
      return false;
    }
    await trx('password_reset_codes').where({ user_id: user.id }).update({
      verified_token_hash: hashPasswordResetToken(user.id, rawToken, sessionSecret),
      verified_token_expires_at: tokenExpiresAt
    });
    return true;
  }) : null;
  if (!verification) return res.status(400).json({ error: invalidPasswordResetMessage });

  res.json({ resetToken: rawToken, message: 'Your email has been verified. You can now choose a new password.' });
});

app.post('/api/auth/password-reset/confirm', passwordResetConfirmLimiter, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !/^[A-Za-z0-9_-]{43}$/.test(resetToken)) {
    return res.status(400).json({ error: invalidPasswordResetMessage });
  }
  if (password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ error: 'Password must be at least 6 characters and no more than 72 UTF-8 bytes.' });
  }

  const user = await db('users').where({ email }).first('id', 'email', 'name');
  if (!user) return res.status(400).json({ error: invalidPasswordResetMessage });
  const passwordHash = await bcrypt.hash(password, 12);
  const resetCompleted = await db.transaction(async (trx) => {
    let resetQuery = trx('password_reset_codes').where({ user_id: user.id });
    if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
      resetQuery = resetQuery.forUpdate();
    }
    const reset = await resetQuery.first();
    if (
      !reset
      || Date.parse(reset.expires_at) <= Date.now()
      || reset.attempts >= 5
      || !reset.verified_token_hash
      || !reset.verified_token_expires_at
      || Date.parse(reset.verified_token_expires_at) <= Date.now()
      || !passwordResetTokenMatches(user.id, resetToken, reset.verified_token_hash, sessionSecret)
    ) {
      return false;
    }

    await trx('users').where({ id: user.id }).update({
      password_hash: passwordHash,
      updated_at: new Date().toISOString()
    });
    await trx('password_reset_codes').where({ user_id: user.id }).delete();

    const sessions = await trx('sessions').select('sid', 'sess');
    const userSessionIds = sessions
      .filter((record) => JSON.parse(record.sess).userId === user.id)
      .map((record) => record.sid);
    if (userSessionIds.length) await trx('sessions').whereIn('sid', userSessionIds).delete();
    return true;
  });
  if (!resetCompleted) return res.status(400).json({ error: invalidPasswordResetMessage });

  await sendEmailNotification({
    to: user.email,
    subject: 'Your E-Baligya password was changed',
    text: [
      `Hello ${user.name},`,
      '',
      'Your E-Baligya password was changed successfully.',
      'If you did not make this change, contact the marketplace administrator immediately.'
    ].join('\n')
  });
  res.json({ message: 'Your password has been updated. You can now sign in.' });
});

app.post('/api/auth/logout', requireUser, async (req, res) => {
  await new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
  res.clearCookie('ebaligya.sid', { httpOnly: true, sameSite: 'lax', secure: isProduction });
  res.status(204).end();
});

app.patch('/api/auth/profile', requireUser, parseProfileImage, async (req, res) => {
  const { firstName, lastName, phone, email } = req.body || {};
  const normalizedFirstName = typeof firstName === 'string' ? firstName.trim() : '';
  const normalizedLastName = typeof lastName === 'string' ? lastName.trim() : '';
  if (normalizedFirstName.length < 1 || normalizedFirstName.length > 80 || normalizedLastName.length < 1 || normalizedLastName.length > 80) {
    return res.status(400).json({ error: 'Enter a valid first name and last name.' });
  }
  const combinedName = `${normalizedFirstName} ${normalizedLastName}`.trim();
  if (combinedName.length > 160) {
    return res.status(400).json({ error: 'The combined name is too long.' });
  }
  if (typeof phone !== 'string' || phone.trim().length > 40 || (phone.trim() && !isValidPhone(phone))) {
    return res.status(400).json({ error: 'Enter a valid phone number.' });
  }
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  const existing = await db('users')
    .where({ email: normalizedEmail })
    .whereNot({ id: req.user.id })
    .first();
  if (existing) {
    return res.status(409).json({ error: 'That email address is already in use.' });
  }
  const imageFormat = req.file ? detectProductImageFormat(req.file.buffer, req.file.mimetype) : null;
  if (req.file && !imageFormat) {
    return res.status(400).json({ error: 'Choose a valid JPG, PNG, or WebP profile photo.' });
  }
  const previousImage = req.user.profile_image || '';
  const nextImage = imageFormat ? `${randomUUID()}${imageFormat.extension}` : previousImage;
  const imagePath = imageFormat ? path.join(profileImagesDirectory, nextImage) : '';
  try {
    if (imageFormat) {
      await mkdir(profileImagesDirectory, { recursive: true });
      await writeFile(imagePath, req.file.buffer, { flag: 'wx' });
    }
    await db('users').where({ id: req.user.id }).update({
      name: combinedName,
      first_name: normalizedFirstName,
      last_name: normalizedLastName,
      phone: phone.trim(),
      email: normalizedEmail,
      profile_image: nextImage,
      updated_at: new Date().toISOString()
    });
  } catch (error) {
    if (imagePath) {
      try {
        await unlink(imagePath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') console.error('Failed to remove profile image after update failed:', cleanupError);
      }
    }
    throw error;
  }
  if (imageFormat && previousImage) {
    try {
      await unlink(path.join(profileImagesDirectory, previousImage));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Failed to remove previous profile image:', error);
    }
  }
  res.json({ user: publicUser({ ...req.user, name: combinedName, first_name: normalizedFirstName, last_name: normalizedLastName, phone: phone.trim(), email: normalizedEmail, profile_image: nextImage }) });
});

app.get('/api/addresses', requireUser, requireRole('customer'), async (req, res) => {
  const addresses = await db('customer_addresses').where({ customer_user_id: req.user.id }).orderBy('created_at');
  res.json({ addresses: publicUser({ ...req.user, addresses }).addresses });
});

app.post('/api/addresses', requireUser, requireRole('customer'), async (req, res) => {
  const address = req.body || {};
  const addressError = await savedAddressError(address);
  if (addressError) return res.status(400).json({ error: addressError });
  const existing = await db('customer_addresses').where({ customer_user_id: req.user.id }).count({ count: '*' }).first();
  const id = randomUUID();
  const now = new Date().toISOString();
  const record = {
    id,
    customer_user_id: req.user.id,
    label: String(address.label || 'Address').trim().slice(0, 80),
    name: address.name.trim(),
    phone: address.phone.trim(),
    email: String(address.email || req.user.email).trim(),
    address: address.address.trim(),
    barangay: address.barangay.trim(),
    city: address.city.trim(),
    province: address.province.trim(),
    is_default: Boolean(address.isDefault) || Number(existing.count) === 0,
    created_at: now,
    updated_at: now
  };
  await db.transaction(async (trx) => {
    if (record.is_default) await trx('customer_addresses').where({ customer_user_id: req.user.id }).update({ is_default: false });
    await trx('customer_addresses').insert(record);
  });
  res.status(201).json({ address: publicUser({ ...req.user, addresses: [record] }).addresses[0] });
});

app.patch('/api/addresses/:addressId', requireUser, requireRole('customer'), async (req, res) => {
  const address = req.body || {};
  const addressError = await savedAddressError(address);
  if (addressError) return res.status(400).json({ error: addressError });
  const existing = await db('customer_addresses').where({
    id: req.params.addressId,
    customer_user_id: req.user.id
  }).first();
  if (!existing) return res.status(404).json({ error: 'Address not found.' });
  const changes = {
    label: String(address.label || 'Address').trim().slice(0, 80),
    name: address.name.trim(),
    phone: address.phone.trim(),
    email: String(address.email || req.user.email).trim(),
    address: address.address.trim(),
    barangay: address.barangay.trim(),
    city: address.city.trim(),
    province: address.province.trim(),
    is_default: Boolean(address.isDefault) || existing.is_default,
    updated_at: new Date().toISOString()
  };
  await db.transaction(async (trx) => {
    if (changes.is_default) await trx('customer_addresses').where({ customer_user_id: req.user.id }).update({ is_default: false });
    await trx('customer_addresses').where({ id: existing.id, customer_user_id: req.user.id }).update(changes);
  });
  res.json({ address: { id: existing.id, ...changes, isDefault: Boolean(changes.is_default) } });
});

app.delete('/api/addresses/:addressId', requireUser, requireRole('customer'), async (req, res) => {
  const address = await db('customer_addresses').where({
    id: req.params.addressId,
    customer_user_id: req.user.id
  }).first();
  if (!address) return res.status(404).json({ error: 'Address not found.' });
  await db.transaction(async (trx) => {
    await trx('customer_addresses').where({ id: address.id }).delete();
    if (address.is_default) {
      const nextAddress = await trx('customer_addresses').where({ customer_user_id: req.user.id }).orderBy('created_at').first();
      if (nextAddress) await trx('customer_addresses').where({ id: nextAddress.id }).update({ is_default: true });
    }
  });
  res.status(204).end();
});

app.get('/api/product-images/:fileName', async (req, res, next) => {
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/.exec(req.params.fileName);
  if (!match) return res.status(404).json({ error: 'Product image not found.' });
  const mimeType = ({ jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[match[2]];
  try {
    const image = await readFile(path.join(productImagesDirectory, req.params.fileName));
    res.set({
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': mimeType,
      'X-Content-Type-Options': 'nosniff'
    });
    res.send(image);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ error: 'Product image not found.' });
    next(error);
  }
});

app.get('/api/profile-images/:fileName', async (req, res, next) => {
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/.exec(req.params.fileName);
  if (!match) return res.status(404).json({ error: 'Profile image not found.' });
  const mimeType = ({ jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[match[2]];
  try {
    const image = await readFile(path.join(profileImagesDirectory, req.params.fileName));
    res.set({
      'Cache-Control': 'private, max-age=3600',
      'Content-Type': mimeType,
      'X-Content-Type-Options': 'nosniff'
    });
    res.send(image);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ error: 'Profile image not found.' });
    next(error);
  }
});

app.get('/api/orders', requireUser, requireRole('customer'), async (req, res) => {
  const orders = await db('orders').where({ customer_user_id: req.user.id }).orderBy('created_at', 'desc');
  const result = [];
  for (const order of orders) {
    result.push(orderResponse(order, await db('order_items').where({ order_id: order.id })));
  }
  res.json({ orders: result });
});

app.get('/api/orders/:orderNumber', requireUser, requireRole('customer'), async (req, res) => {
  const order = await db('orders').where({
    order_number: req.params.orderNumber,
    customer_user_id: req.user.id
  }).first();
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  res.json({ order: orderResponse(order, await db('order_items').where({ order_id: order.id })) });
});

app.post('/api/orders/checkout', requireUser, requireRole('customer'), async (req, res) => {
  const { items, deliveryAddress } = req.body || {};
  const requestedPaymentMethod = req.body?.paymentMethod;
  const paymentMethod = typeof requestedPaymentMethod === 'string' ? requestedPaymentMethod : 'cod';
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) {
    return res.status(400).json({ error: 'Choose between 1 and 30 products.' });
  }
  if (!['cod', 'gcash', 'card'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'Choose Cash on Delivery, GCash, or Card.' });
  }
  const addressError = await deliveryAddressError(deliveryAddress);
  if (addressError) return res.status(400).json({ error: addressError });

  const normalizedItems = new Map();
  for (const item of items) {
    if (typeof item?.productId !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 30) {
      return res.status(400).json({ error: 'A product or quantity is invalid.' });
    }
    normalizedItems.set(item.productId, (normalizedItems.get(item.productId) || 0) + item.quantity);
  }
  if ([...normalizedItems.values()].some((quantity) => quantity > 30)) {
    return res.status(400).json({ error: 'Product quantity exceeds the order limit.' });
  }

  const orderId = randomUUID();
  const orderNumber = `EB-${new Date().getFullYear()}-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
  const now = new Date().toISOString();
  const shippingFee = Number.parseInt(process.env.DEFAULT_SHIPPING_FEE || '120', 10);
  let orderItems;
  let subtotal = 0;
  try {
    await db.transaction(async (trx) => {
      orderItems = [];
      for (const [productId, quantity] of normalizedItems) {
        let query = trx('products').where({ id: productId, status: 'active' });
        if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') query = query.forUpdate();
        const product = await query.first();
        if (!product) throw Object.assign(new Error('A selected product is no longer available.'), { status: 409 });
        if (product.stock < quantity) throw Object.assign(new Error(`Only ${product.stock} ${product.name} are in stock.`), { status: 409 });
        const updated = await trx('products').where({ id: productId }).where('stock', '>=', quantity).decrement('stock', quantity);
        if (!updated) throw Object.assign(new Error(`Stock changed for ${product.name}. Please review your basket.`), { status: 409 });
        subtotal += product.price * quantity;
        orderItems.push({
          id: randomUUID(),
          order_id: orderId,
          product_id: product.id,
          seller_user_id: product.seller_user_id,
          name: product.name,
          maker: product.maker,
          unit_price: product.price,
          quantity
        });
      }

      await trx('orders').insert({
        id: orderId,
        order_number: orderNumber,
        customer_user_id: req.user.id,
        status: 'pending',
        payment_status: 'demo',
        payment_method: paymentMethod,
        delivery_address: JSON.stringify({
          name: deliveryAddress.name.trim(),
          phone: deliveryAddress.phone.trim(),
          email: String(deliveryAddress.email || '').trim(),
          address: deliveryAddress.address.trim(),
          barangay: deliveryAddress.barangay.trim(),
          city: deliveryAddress.city.trim(),
          province: deliveryAddress.province.trim(),
          deliveryNotes: typeof deliveryAddress.deliveryNotes === 'string'
            ? deliveryAddress.deliveryNotes.trim().slice(0, 500)
            : ''
        }),
        subtotal,
        shipping_fee: shippingFee,
        total: subtotal + shippingFee,
        created_at: now,
        updated_at: now
      });
      await trx('order_items').insert(orderItems);
      const sellerIds = [...new Set(orderItems.map((item) => item.seller_user_id).filter(Boolean))];
      if (sellerIds.length) {
        await trx('seller_order_statuses').insert(sellerIds.map((sellerUserId) => ({
          order_id: orderId,
          seller_user_id: sellerUserId,
          status: 'pending',
          updated_at: now
        })));
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  const order = await db('orders').where({ id: orderId }).first();
  const responseOrder = orderResponse(order, orderItems);
  const customerEmail = responseOrder.deliveryAddress.email || req.user.email;
  const sellerIds = orderItems.map((item) => item.seller_user_id).filter(Boolean);
  await Promise.all([
    createUserNotification(req.user.id, 'customer', {
      type: 'order.created',
      title: 'Order placed successfully',
      message: `Order ${orderNumber} is awaiting processing.`,
      target: 'orders'
    }),
    createAdminNotifications({
      type: 'order.created',
      title: 'New order received',
      message: `${req.user.name} placed order ${orderNumber}.`,
      target: 'orders'
    }),
    createNotificationsForUsers(sellerIds, 'seller', {
      type: 'order.created',
      title: 'New order includes your products',
      message: `Order ${orderNumber} includes products from your store.`,
      target: 'orders'
    }),
    sendEmailNotification({
      to: customerEmail,
      subject: `We received your order ${orderNumber}`,
      text: [
        `Hello ${responseOrder.deliveryAddress.name || req.user.name},`,
        '',
        `Your order ${orderNumber} was placed successfully and is awaiting processing.`,
        `Items: ${orderItems.map((item) => `${item.name} x ${item.quantity}`).join(', ')}`,
        `Subtotal: ${formatCurrency(order.subtotal)}`,
        `Shipping: ${formatCurrency(order.shipping_fee)}`,
        `Total: ${formatCurrency(order.total)}`,
        '',
        'You can review your order in your E-Baligya account.'
      ].join('\n')
    }),
    sendEmailNotification({
      to: process.env.ADMIN_EMAIL,
      subject: `New order received: ${orderNumber}`,
      text: [
        `A new order was placed by ${req.user.name} (${req.user.email}).`,
        `Order: ${orderNumber}`,
        `Items: ${orderItems.map((item) => `${item.name} x ${item.quantity}`).join(', ')}`,
        `Total: ${formatCurrency(order.total)}`
      ].join('\n')
    })
  ]);
  return res.status(201).json({ order: responseOrder });
});

app.post('/api/seller/products', requireUser, requireRole('seller'), parseSellerProductImage, async (req, res) => {
  const seller = await db('seller_profiles').where({ user_id: req.user.id }).first();
  if (!seller || seller.status !== 'approved') {
    return res.status(403).json({ error: 'Your seller account must be approved before adding products.' });
  }
  const {
    name,
    price: rawPrice,
    stock: rawStock,
    description = ''
  } = req.body || {};
  const price = Number(rawPrice);
  const stock = Number(rawStock);
  const sellerLocation = await findProvince(db, seller.province);
  if (!sellerLocation) {
    return res.status(400).json({ error: 'Your seller account has an unsupported province. Contact the administrator.' });
  }
  if (!seller.city || !seller.barangay) {
    return res.status(400).json({ error: 'Your seller location needs a city or municipality and barangay. Contact the administrator to update your profile.' });
  }
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Product name is required.' });
  }
  if (!Number.isInteger(price) || price < 1 || price > 10000000 || !Number.isInteger(stock) || stock < 0 || stock > 1000000) {
    return res.status(400).json({ error: 'Enter a valid price and stock quantity.' });
  }
  const imageFormat = req.file ? detectProductImageFormat(req.file.buffer, req.file.mimetype) : null;
  if (req.file && !imageFormat) {
    return res.status(400).json({ error: 'Choose a valid JPG, PNG, or WebP image.' });
  }
  const imageFileName = imageFormat ? `${randomUUID()}${imageFormat.extension}` : '';
  const imagePath = imageFileName ? path.join(productImagesDirectory, imageFileName) : '';
  const product = {
    id: `seller-${randomUUID()}`,
    name: name.trim().slice(0, 180),
    maker: seller.store_name,
    province: seller.province,
    city: seller.city,
    barangay: seller.barangay,
    price,
    stock,
    badge: '',
    description: String(description).trim().slice(0, 2000),
    image: imageFileName ? `/api/product-images/${imageFileName}` : '',
    status: 'active',
    seller_user_id: req.user.id,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  try {
    if (req.file) {
      await mkdir(productImagesDirectory, { recursive: true });
      await writeFile(imagePath, req.file.buffer, { flag: 'wx' });
    }
    await db('products').insert(product);
  } catch (error) {
    if (imagePath) {
      try {
        await unlink(imagePath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') {
          console.error('Failed to remove product image after product creation failed:', cleanupError);
        }
      }
    }
    throw error;
  }
  res.status(201).json({ product: { ...product, region: sellerLocation.region, island: sellerLocation.island } });
});

app.get('/api/seller/products', requireUser, requireRole('seller'), async (req, res) => {
  const products = await productsWithLocation(db)
    .where({ 'products.seller_user_id': req.user.id })
    .orderBy('products.created_at', 'desc');
  res.json({ products: await withScores(db, products) });
});

app.patch('/api/seller/products/:productId', requireUser, requireRole('seller'), parseSellerProductImage, async (req, res) => {
  const seller = await db('seller_profiles').where({ user_id: req.user.id }).first();
  if (!seller || seller.status !== 'approved') {
    return res.status(403).json({ error: 'Your seller account must be approved before editing products.' });
  }
  const product = await db('products').where({
    id: req.params.productId,
    seller_user_id: req.user.id
  }).first();
  if (!product) return res.status(404).json({ error: 'Product not found.' });

  const changes = {};
  if (req.body?.name !== undefined) {
    if (typeof req.body.name !== 'string' || req.body.name.trim().length < 2 || req.body.name.trim().length > 180) {
      return res.status(400).json({ error: 'Product name must be between 2 and 180 characters.' });
    }
    changes.name = req.body.name.trim();
  }
  if (req.body?.price !== undefined) {
    const price = Number(req.body.price);
    if (!Number.isInteger(price) || price < 1 || price > 10000000) {
      return res.status(400).json({ error: 'Enter a valid product price.' });
    }
    changes.price = price;
  }
  if (req.body?.stock !== undefined) {
    const stock = Number(req.body.stock);
    if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) {
      return res.status(400).json({ error: 'Stock must be a non-negative whole number.' });
    }
    changes.stock = stock;
  }
  if (req.body?.description !== undefined) {
    if (typeof req.body.description !== 'string') {
      return res.status(400).json({ error: 'Product description must be text.' });
    }
    changes.description = req.body.description.trim().slice(0, 2000);
  }
  const imageFormat = req.file ? detectProductImageFormat(req.file.buffer, req.file.mimetype) : null;
  if (req.file && !imageFormat) {
    return res.status(400).json({ error: 'Choose a valid JPG, PNG, or WebP image.' });
  }
  if (!Object.keys(changes).length && !req.file) {
    return res.status(400).json({ error: 'No product changes were provided.' });
  }

  const newImageName = imageFormat ? `${randomUUID()}${imageFormat.extension}` : '';
  const newImagePath = newImageName ? path.join(productImagesDirectory, newImageName) : '';
  if (newImageName) changes.image = `/api/product-images/${newImageName}`;
  changes.updated_at = new Date().toISOString();
  try {
    if (newImagePath) {
      await mkdir(productImagesDirectory, { recursive: true });
      await writeFile(newImagePath, req.file.buffer, { flag: 'wx' });
    }
    const updatedCount = await db('products').where({
      id: product.id,
      seller_user_id: req.user.id
    }).update(changes);
    if (!updatedCount) {
      if (newImagePath) {
        try {
          await unlink(newImagePath);
        } catch (cleanupError) {
          if (cleanupError.code !== 'ENOENT') {
            console.error('Failed to remove product image after product update was rejected:', cleanupError);
          }
        }
      }
      return res.status(404).json({ error: 'Product not found.' });
    }
  } catch (error) {
    if (newImagePath) {
      try {
        await unlink(newImagePath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') {
          console.error('Failed to remove product image after product update failed:', cleanupError);
        }
      }
    }
    throw error;
  }

  let warning;
  if (newImageName && product.image) {
    const oldImage = /^\/api\/product-images\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/.exec(product.image);
    if (oldImage) {
      try {
        await unlink(path.join(productImagesDirectory, oldImage[1]));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.error(`Could not remove replaced product image for ${product.id}:`, error);
          warning = 'Product was updated, but its previous image could not be removed.';
        }
      }
    }
  }

  const [updatedProduct] = await withScores(db, [await productsWithLocation(db)
    .where({ 'products.id': product.id })
    .first()]);
  res.json({ product: updatedProduct, warning });
});

app.delete('/api/seller/products/:productId', requireUser, requireRole('seller'), async (req, res) => {
  const seller = await db('seller_profiles').where({ user_id: req.user.id }).first();
  if (!seller || seller.status !== 'approved') {
    return res.status(403).json({ error: 'Your seller account must be approved before deleting products.' });
  }
  const product = await db.transaction(async (trx) => {
    let query = trx('products').where({
      id: req.params.productId,
      seller_user_id: req.user.id
    });
    if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') query = query.forUpdate();
    const ownedProduct = await query.first();
    if (!ownedProduct) return null;
    await trx('products').where({ id: ownedProduct.id }).delete();
    return ownedProduct;
  });
  if (!product) return res.status(404).json({ error: 'Product not found.' });

  let warning;
  const image = /^\/api\/product-images\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/.exec(product.image || '');
  if (image) {
    try {
      await unlink(path.join(productImagesDirectory, image[1]));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(`Could not remove product image for deleted product ${product.id}:`, error);
        warning = 'Product was deleted, but its image could not be removed.';
      }
    }
  }
  res.json({ productId: product.id, warning });
});

app.get('/api/seller/orders', requireUser, requireRole('seller'), async (req, res) => {
  const sellerItems = await db('order_items').where({ seller_user_id: req.user.id });
  const orderIds = [...new Set(sellerItems.map((item) => item.order_id))];
  const orders = orderIds.length ? await db('orders').whereIn('id', orderIds).orderBy('created_at', 'desc') : [];
  const sellerStatuses = orderIds.length
    ? await db('seller_order_statuses').where({ seller_user_id: req.user.id }).whereIn('order_id', orderIds)
    : [];
  const statusByOrderId = new Map(sellerStatuses.map((status) => [status.order_id, status.status]));
  const result = [];
  for (const order of orders) {
    result.push({
      ...orderResponse(order, sellerItems.filter((item) => item.order_id === order.id)),
      status: statusByOrderId.get(order.id) || order.status
    });
  }
  res.json({ orders: result });
});

app.patch('/api/seller/orders/:orderId/status', requireUser, requireRole('seller'), async (req, res) => {
  const { status } = req.body || {};
  if (!['processing', 'shipped', 'delivered'].includes(status)) {
    return res.status(400).json({ error: 'Choose a valid next fulfillment status.' });
  }

  let updatedOrder;
  try {
    await db.transaction(async (trx) => {
      let orderQuery = trx('orders').where({ id: req.params.orderId });
      if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') orderQuery = orderQuery.forUpdate();
      const order = await orderQuery.first();
      if (!order) throw Object.assign(new Error('Order not found.'), { status: 404 });
      if (order.status === 'cancelled') {
        throw Object.assign(new Error('Cancelled orders cannot be updated.'), { status: 409 });
      }
      if (!['paid', 'demo'].includes(order.payment_status)) {
        throw Object.assign(new Error('Only confirmed orders can be processed.'), { status: 409 });
      }

      const sellerItem = await trx('order_items')
        .where({ order_id: order.id, seller_user_id: req.user.id })
        .first();
      if (!sellerItem) throw Object.assign(new Error('Order not found.'), { status: 404 });

      let sellerStatusQuery = trx('seller_order_statuses')
        .where({ order_id: order.id, seller_user_id: req.user.id });
      if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
        sellerStatusQuery = sellerStatusQuery.forUpdate();
      }
      let sellerStatus = await sellerStatusQuery.first();
      if (!sellerStatus) {
        sellerStatus = {
          order_id: order.id,
          seller_user_id: req.user.id,
          status: order.status,
          updated_at: order.updated_at
        };
        await trx('seller_order_statuses').insert(sellerStatus);
      }

      const nextStatus = {
        pending: 'processing',
        processing: 'shipped',
        shipped: 'delivered'
      }[sellerStatus.status];
      if (!nextStatus) {
        throw Object.assign(new Error('Delivered orders cannot be updated further.'), { status: 409 });
      }
      if (status !== nextStatus) {
        throw Object.assign(new Error(`Move this order to ${nextStatus} next.`), { status: 409 });
      }

      const updatedAt = new Date().toISOString();
      await trx('seller_order_statuses')
        .where({ order_id: order.id, seller_user_id: req.user.id })
        .update({ status, updated_at: updatedAt });
      const allSellerStatuses = await trx('seller_order_statuses')
        .where({ order_id: order.id })
        .pluck('status');
      const orderStatus = aggregateSellerOrderStatus(allSellerStatuses, order.status);
      await trx('orders').where({ id: order.id }).update({ status: orderStatus, updated_at: updatedAt });
      updatedOrder = {
        id: order.id,
        orderNumber: order.order_number,
        sellerStatus: status,
        orderStatus
      };
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  await notifyOrderStatus(updatedOrder.id, updatedOrder.orderStatus, status);
  res.json({ order: updatedOrder });
});

app.get('/api/seller/messages', requireUser, requireRole('seller'), async (req, res) => {
  const messages = await db('seller_messages')
    .where({ seller_user_id: req.user.id })
    .orderBy('created_at', 'asc');
  res.json({
    messages: messages.map(sellerMessageResponse),
    unreadCount: messages.filter((message) => message.sender_role === 'customer' && !message.read_at).length
  });
});

app.post('/api/seller/messages/:threadId/replies', requireUser, requireRole('seller'), async (req, res) => {
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  const originalMessage = await db('seller_messages')
    .where({ thread_id: req.params.threadId, seller_user_id: req.user.id })
    .first();
  if (!originalMessage) return res.status(404).json({ error: 'Seller conversation not found.' });

  const reply = {
    id: randomUUID(),
    thread_id: originalMessage.thread_id,
    seller_user_id: req.user.id,
    customer_user_id: originalMessage.customer_user_id,
    product_id: originalMessage.product_id,
    product_name: originalMessage.product_name,
    sender_role: 'seller',
    sender_name: req.user.name,
    sender_email: req.user.email,
    message: messageText,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('seller_messages').insert(reply);
  await createUserNotification(originalMessage.customer_user_id, 'customer', {
    type: 'message.product',
    title: 'New seller reply',
    message: `${req.user.name} replied about ${originalMessage.product_name}.`,
    target: 'messages'
  });
  res.status(201).json({ message: sellerMessageResponse(reply) });
});

app.patch('/api/seller/messages/:threadId/read', requireUser, requireRole('seller'), async (req, res) => {
  const threadMessages = await db('seller_messages')
    .where({ thread_id: req.params.threadId, seller_user_id: req.user.id })
    .orderBy('created_at', 'asc');
  if (!threadMessages.length) return res.status(404).json({ error: 'Seller conversation not found.' });
  const readAt = new Date().toISOString();
  await db('seller_messages')
    .where({ thread_id: req.params.threadId, seller_user_id: req.user.id, sender_role: 'customer' })
    .whereNull('read_at')
    .update({ read_at: readAt });
  const firstCustomerMessage = threadMessages.find((message) => message.sender_role === 'customer');
  res.json({
    message: sellerMessageResponse({
      ...(firstCustomerMessage || threadMessages[0]),
      read_at: firstCustomerMessage ? readAt : threadMessages[0].read_at
    })
  });
});

app.get('/api/admin/support/messages', requireUser, requireRole('admin'), async (req, res) => {
  const [messages, unread] = await Promise.all([
    db('support_messages').orderBy('created_at', 'asc'),
    db('support_messages').whereIn('sender_role', ['customer', 'seller']).whereNull('read_at').count({ count: '*' }).first()
  ]);
  res.json({
    messages: messages.map(supportMessageResponse),
    unreadCount: Number(unread.count)
  });
});

app.post('/api/admin/support/messages/:threadId/replies', requireUser, requireRole('admin'), async (req, res) => {
  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText || messageText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }
  const originalMessage = await db('support_messages')
    .where({ thread_id: req.params.threadId, sender_role: 'customer' })
    .orWhere({ thread_id: req.params.threadId, sender_role: 'seller' })
    .orderBy('created_at', 'asc')
    .first();
  if (!originalMessage) return res.status(404).json({ error: 'Support conversation not found.' });
  if (!originalMessage.sender_user_id) {
    return res.status(409).json({ error: 'In-app replies are available only for signed-in customers.' });
  }

  const reply = {
    id: randomUUID(),
    thread_id: originalMessage.thread_id,
    sender_user_id: req.user.id,
    sender_role: 'admin',
    sender_name: req.user.name,
    sender_email: req.user.email,
    subject: originalMessage.subject,
    order_reference: originalMessage.order_reference,
    message: messageText,
    resolved_at: originalMessage.resolved_at || null,
    read_at: null,
    created_at: new Date().toISOString()
  };
  await db('support_messages').insert(reply);
  await createUserNotification(originalMessage.sender_user_id, originalMessage.sender_role, {
    type: 'message.support',
    title: 'New administrator reply',
    message: messageText,
    target: originalMessage.sender_role === 'seller' ? 'admin' : 'messages'
  });
  await notifyMessageRecipient(
    originalMessage.sender_email,
    originalMessage.sender_role === 'seller' ? 'Administrator replied to your seller message' : 'Administrator replied to your support request',
    req.user.name,
    messageText,
    originalMessage.order_reference ? `order ${originalMessage.order_reference}` : ''
  );
  res.status(201).json({ message: supportMessageResponse(reply) });
});

app.patch('/api/admin/support/messages/:threadId/status', requireUser, requireRole('admin'), async (req, res) => {
  if (typeof req.body?.resolved !== 'boolean') {
    return res.status(400).json({ error: 'Ticket resolution status must be true or false.' });
  }
  const requesterMessage = await db('support_messages')
    .where({ thread_id: req.params.threadId })
    .whereIn('sender_role', ['customer', 'seller'])
    .orderBy('created_at', 'asc')
    .first();
  if (!requesterMessage) return res.status(404).json({ error: 'Support ticket not found.' });

  const resolvedAt = req.body.resolved ? new Date().toISOString() : null;
  await db('support_messages')
    .where({ thread_id: req.params.threadId })
    .update({ resolved_at: resolvedAt });
  await createUserNotification(requesterMessage.sender_user_id, requesterMessage.sender_role, {
    type: 'message.support.status',
    title: req.body.resolved ? 'Support ticket resolved' : 'Support ticket reopened',
    message: `${requesterMessage.subject || 'Your support request'} has been marked ${req.body.resolved ? 'resolved' : 'open'}.`,
    target: requesterMessage.sender_role === 'seller' ? 'admin' : 'messages'
  });
  res.json({ threadId: req.params.threadId, resolvedAt });
});

app.patch('/api/admin/support/messages/:threadId/read', requireUser, requireRole('admin'), async (req, res) => {
  const threadMessages = await db('support_messages')
    .where({ thread_id: req.params.threadId })
    .orderBy('created_at', 'asc');
  if (!threadMessages.length) return res.status(404).json({ error: 'Support conversation not found.' });
  const readAt = new Date().toISOString();
  await db('support_messages')
    .where({ thread_id: req.params.threadId })
    .whereIn('sender_role', ['customer', 'seller'])
    .whereNull('read_at')
    .update({ read_at: readAt });
  const firstRequesterMessage = threadMessages.find((message) => ['customer', 'seller'].includes(message.sender_role));
  res.json({
    message: supportMessageResponse({
      ...(firstRequesterMessage || threadMessages[0]),
      read_at: firstRequesterMessage ? readAt : threadMessages[0].read_at
    })
  });
});

app.get('/api/admin/summary', requireUser, requireRole('admin'), async (req, res) => {
  const [orders, users, sellers, products, revenue] = await Promise.all([
    db('orders').count({ count: '*' }).first(),
    db('users').where({ role: 'customer' }).count({ count: '*' }).first(),
    db('seller_profiles').count({ count: '*' }).first(),
    db('products').count({ count: '*' }).first(),
    db('orders').where({ payment_status: 'paid' }).sum({ total: 'total' }).first()
  ]);
  res.json({
    orders: Number(orders.count),
    customers: Number(users.count),
    sellers: Number(sellers.count),
    products: Number(products.count),
    revenue: Number(revenue.total || 0)
  });
});

app.get('/api/admin/orders', requireUser, requireRole('admin'), async (req, res) => {
  const orders = await db('orders').orderBy('created_at', 'desc').limit(500);
  const result = [];
  for (const order of orders) {
    const [items, customer] = await Promise.all([
      db('order_items').where({ order_id: order.id }),
      db('users').where({ id: order.customer_user_id }).select('name', 'email').first()
    ]);
    result.push({
      ...orderResponse(order, items),
      customerUserId: order.customer_user_id,
      customerName: customer?.name || '',
      customerEmail: customer?.email || ''
    });
  }
  res.json({ orders: result });
});

app.patch('/api/admin/orders/:orderId/status', requireUser, requireRole('admin'), async (req, res) => {
  const { status } = req.body || {};
  if (!allowedOrderStatuses.has(status)) return res.status(400).json({ error: 'Invalid order status.' });
  let updatedOrder;
  let previousStatus;
  try {
    await db.transaction(async (trx) => {
      let orderQuery = trx('orders').where({ id: req.params.orderId });
      if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') orderQuery = orderQuery.forUpdate();
      const order = await orderQuery.first();
      if (!order) throw Object.assign(new Error('Order not found.'), { status: 404 });
      previousStatus = order.status;
      if (!['paid', 'demo'].includes(order.payment_status) && ['processing', 'shipped', 'delivered'].includes(status)) {
        throw Object.assign(new Error('Only demo orders can be processed in this school-project checkout.'), { status: 409 });
      }
      if (order.payment_status === 'paid' && status === 'cancelled') {
        throw Object.assign(new Error('Paid legacy orders cannot be cancelled without a refund.'), { status: 409 });
      }
      if (order.status === 'cancelled' && status !== 'cancelled') {
        throw Object.assign(new Error('Cancelled orders cannot be reopened.'), { status: 409 });
      }
      if (order.status === 'delivered' && status !== 'delivered') {
        throw Object.assign(new Error('Delivered orders cannot be changed.'), { status: 409 });
      }
      if (status === 'cancelled' && order.status !== 'cancelled') {
        const items = await trx('order_items').where({ order_id: order.id });
        for (const item of items) {
          await trx('products').where({ id: item.product_id }).increment('stock', item.quantity);
        }
      }
      const updatedAt = new Date().toISOString();
      await trx('orders').where({ id: order.id }).update({ status, updated_at: updatedAt });
      await trx('seller_order_statuses').where({ order_id: order.id }).update({
        status,
        updated_at: updatedAt
      });
      updatedOrder = { id: order.id, orderNumber: order.order_number, status };
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  if (previousStatus !== status) await notifyOrderStatus(updatedOrder.id, status);
  res.json({ order: updatedOrder });
});

app.get('/api/admin/sellers', requireUser, requireRole('admin'), async (req, res) => {
  const sellers = await db('seller_profiles')
    .join('users', 'seller_profiles.user_id', 'users.id')
    .leftJoin('provinces', 'seller_profiles.province', 'provinces.name')
    .leftJoin('regions', 'provinces.region_code', 'regions.code')
    .select(
      'users.id',
      'users.email',
      'users.name',
      'users.phone',
      'seller_profiles.store_name',
      'seller_profiles.business_name',
      'seller_profiles.province',
      'seller_profiles.city',
      'seller_profiles.barangay',
      'seller_profiles.status',
      { region: 'regions.code', island: 'regions.island' }
    )
    .orderBy('seller_profiles.created_at', 'desc');
  const documents = sellers.length
    ? await db('seller_documents').whereIn('seller_user_id', sellers.map((seller) => seller.id))
      .select('seller_user_id', 'document_type')
    : [];
  const documentTypesBySeller = new Map();
  for (const document of documents) {
    const types = documentTypesBySeller.get(document.seller_user_id) || [];
    types.push(document.document_type);
    documentTypesBySeller.set(document.seller_user_id, types);
  }
  res.json({
    sellers: sellers.map((seller) => ({
      ...seller,
      region: seller.region || '',
      island: seller.island || '',
      documents: documentTypesBySeller.get(seller.id) || []
    }))
  });
});

app.get('/api/admin/sellers/:sellerId/documents/:documentType', requireUser, requireRole('admin'), async (req, res, next) => {
  try {
    const allowedTypes = new Set(sellerDocumentFields.map(({ type }) => type));
    if (!allowedTypes.has(req.params.documentType)) return res.status(404).json({ error: 'Seller document not found.' });
    const document = await db('seller_documents')
      .where({ seller_user_id: req.params.sellerId, document_type: req.params.documentType })
      .first();
    if (!document) return res.status(404).json({ error: 'Seller document not found.' });
    if (!/^[\da-f-]{36}\.(pdf|jpg|png)$/.test(document.storage_name)) {
      throw new Error('Stored seller document name is invalid.');
    }
    let content;
    try {
      content = await readFile(path.join(sellerDocumentsDirectory, document.storage_name));
    } catch (error) {
      if (error.code === 'ENOENT') return res.status(404).json({ error: 'Seller document file is unavailable.' });
      throw error;
    }
    const extension = path.extname(document.storage_name);
    const label = req.params.documentType === 'businessPermit' ? 'business-permit' : 'government-id';
    res.set({
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${label}${extension}"`,
      'Content-Type': document.mime_type,
      'X-Content-Type-Options': 'nosniff'
    });
    res.send(content);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/admin/sellers/:sellerId/password', requireUser, requireRole('admin'), async (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ error: 'Password must be at least 6 characters and no more than 72 bytes.' });
  }

  const seller = await db('users')
    .join('seller_profiles', 'users.id', 'seller_profiles.user_id')
    .where({ 'users.id': req.params.sellerId, 'users.role': 'seller' })
    .select('users.id')
    .first();
  if (!seller) return res.status(404).json({ error: 'Seller account not found.' });

  const passwordHash = await bcrypt.hash(password, 12);
  await db('users').where({ id: seller.id }).update({
    password_hash: passwordHash,
    updated_at: new Date().toISOString()
  });
  res.status(204).end();
});

app.patch('/api/admin/sellers/:sellerId', requireUser, requireRole('admin'), async (req, res) => {
  const { name, email, phone, storeName, province, city, barangay } = req.body || {};
  const normalizedName = typeof name === 'string' ? name.trim() : '';
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const normalizedPhone = typeof phone === 'string' ? phone.trim() : '';
  const normalizedStoreName = typeof storeName === 'string' ? storeName.trim() : '';
  const normalizedProvince = typeof province === 'string' ? province.trim() : '';
  const normalizedCity = typeof city === 'string' ? city.trim() : '';
  const normalizedBarangay = typeof barangay === 'string' ? barangay.trim() : '';

  if (normalizedName.length < 2 || normalizedName.length > 160) {
    return res.status(400).json({ error: 'Seller name must be between 2 and 160 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    return res.status(400).json({ error: 'Enter a valid seller email address.' });
  }
  if (!isValidPhone(normalizedPhone) || normalizedPhone.length > 40) {
    return res.status(400).json({ error: 'Enter a valid Philippine mobile number.' });
  }
  if (normalizedStoreName.length < 2 || normalizedStoreName.length > 160) {
    return res.status(400).json({ error: 'Store name must be between 2 and 160 characters.' });
  }

  let updatedSeller;
  try {
    await db.transaction(async (trx) => {
      const profile = await trx('seller_profiles').where({ user_id: req.params.sellerId }).first();
      if (!profile) throw Object.assign(new Error('Seller account not found.'), { status: 404 });

      // A saved location that predates the official list may be kept, but not introduced.
      const location = { province: normalizedProvince, city: normalizedCity, barangay: normalizedBarangay };
      const moved = Object.entries(location).some(([field, value]) => value !== profile[field]);
      if (moved && !(await isOfficialLocation(trx, location))) {
        throw Object.assign(new Error('Choose a valid business province, city or municipality, and barangay.'), { status: 400 });
      }
      const sellerLocation = await findProvince(trx, normalizedProvince);

      const updatedAt = new Date().toISOString();
      const account = await trx('users').where({ id: req.params.sellerId }).first();
      const [firstName, ...lastNameParts] = normalizedName.split(/\s+/);
      await trx('users').where({ id: req.params.sellerId }).update({
        name: normalizedName,
        // Keeps a seller's own first/last split unless the name itself changed.
        ...(account.name === normalizedName ? {} : {
          first_name: firstName.slice(0, 80),
          last_name: lastNameParts.join(' ').slice(0, 80)
        }),
        email: normalizedEmail,
        phone: normalizedPhone,
        updated_at: updatedAt
      });
      await trx('seller_profiles').where({ user_id: req.params.sellerId }).update({
        store_name: normalizedStoreName,
        province: normalizedProvince,
        city: normalizedCity,
        barangay: normalizedBarangay,
        updated_at: updatedAt
      });
      await trx('products').where({ seller_user_id: req.params.sellerId }).update({
        maker: normalizedStoreName,
        ...(moved ? location : {}),
        updated_at: updatedAt
      });

      const user = await trx('users').where({ id: req.params.sellerId }).first();
      const sellerProfile = await trx('seller_profiles').where({ user_id: req.params.sellerId }).first();
      const documents = await trx('seller_documents')
        .where({ seller_user_id: req.params.sellerId })
        .select('document_type');
      updatedSeller = {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        store_name: sellerProfile.store_name,
        business_name: sellerProfile.business_name,
        province: sellerProfile.province,
        city: sellerProfile.city,
        barangay: sellerProfile.barangay,
        region: sellerLocation?.region || '',
        island: sellerLocation?.island || '',
        status: sellerProfile.status,
        documents: documents.map((document) => document.document_type)
      };
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === '23505') {
      return res.status(409).json({ error: 'Another account already uses this email address.' });
    }
    throw error;
  }
  res.json({ seller: updatedSeller });
});

app.patch('/api/admin/sellers/:sellerId/status', requireUser, requireRole('admin'), async (req, res) => {
  const { status } = req.body || {};
  if (!['approved', 'rejected', 'pending'].includes(status)) return res.status(400).json({ error: 'Invalid seller status.' });
  const updatedAt = new Date().toISOString();
  let previousStatus;
  try {
    await db.transaction(async (trx) => {
      const sellerProfile = await trx('seller_profiles').where({ user_id: req.params.sellerId }).first();
      if (!sellerProfile) throw Object.assign(new Error('Seller account not found.'), { status: 404 });
      previousStatus = sellerProfile.status;
      await trx('seller_profiles').where({ user_id: req.params.sellerId }).update({
        status,
        updated_at: updatedAt
      });
      if (status === 'approved') {
        const location = await findProvince(trx, sellerProfile.province);
        if (location) await assignUnownedRegionalProducts(trx, location.region, req.params.sellerId, sellerProfile.store_name);
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  if (previousStatus !== status) {
    const seller = await db('users').where({ id: req.params.sellerId }).select('email', 'name').first();
    const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
    await createUserNotification(req.params.sellerId, 'seller', {
      type: 'seller.status',
      title: `Seller application ${statusLabel.toLowerCase()}`,
      message: status === 'approved'
        ? 'Your seller account is approved. You can now manage your store and orders.'
        : `An administrator updated your application to ${statusLabel}.`,
      target: 'overview'
    });
    if (seller?.email) {
      await sendEmailNotification({
        to: seller.email,
        subject: `Your E-Baligya seller application is ${status}`,
        text: [
          `Hello ${seller.name},`,
          '',
          `An administrator has updated your seller application to ${statusLabel}.`,
          status === 'approved'
            ? 'Your seller account is approved. Sign in to manage your store and orders.'
            : 'Sign in to E-Baligya or contact the marketplace administrator for more information.'
        ].join('\n')
      });
    }
  }
  res.json({ sellerId: req.params.sellerId, status });
});

app.delete('/api/admin/sellers/:sellerId', requireUser, requireRole('admin'), async (req, res) => {
  const sellerId = req.params.sellerId;
  const removedSellerData = await db.transaction(async (trx) => {
    let sellerQuery = trx('seller_profiles')
      .join('users', 'seller_profiles.user_id', 'users.id')
      .where({ 'seller_profiles.user_id': sellerId, 'users.role': 'seller' })
      .select('users.id', 'users.profile_image');
    if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
      sellerQuery = sellerQuery.forUpdate();
    }
    const seller = await sellerQuery.first();
    if (!seller) return null;

    const documents = await trx('seller_documents')
      .where({ seller_user_id: sellerId })
      .select('storage_name');
    const updatedAt = new Date().toISOString();
    await trx('products').where({ seller_user_id: sellerId }).update({
      seller_user_id: null,
      status: 'suspended',
      updated_at: updatedAt
    });
    await trx('seller_messages').where({ seller_user_id: sellerId }).update({ seller_user_id: null });

    const sessions = await trx('sessions').select('sid', 'sess');
    const sellerSessionIds = sessions
      .filter((record) => JSON.parse(record.sess).userId === sellerId)
      .map((record) => record.sid);
    if (sellerSessionIds.length) await trx('sessions').whereIn('sid', sellerSessionIds).delete();

    await trx('seller_documents').where({ seller_user_id: sellerId }).delete();
    await trx('seller_profiles').where({ user_id: sellerId }).delete();
    await trx('users').where({ id: sellerId }).delete();
    return { documents, profileImage: seller.profile_image };
  });
  if (!removedSellerData) return res.status(404).json({ error: 'Seller account not found.' });

  const cleanupFailures = [];
  for (const { storage_name: storageName } of removedSellerData.documents) {
    if (!/^[\da-f-]{36}\.(pdf|jpg|png)$/.test(storageName)) {
      cleanupFailures.push(storageName);
      console.error(`Skipped cleanup of invalid seller document name for deleted account ${sellerId}.`);
      continue;
    }
    try {
      await unlink(path.join(sellerDocumentsDirectory, storageName));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        cleanupFailures.push(storageName);
        console.error(`Could not remove seller document for deleted account ${sellerId}:`, error);
      }
    }
  }
  if (removedSellerData.profileImage) {
    if (!/^[\da-f-]{36}\.(jpg|png|webp)$/.test(removedSellerData.profileImage)) {
      cleanupFailures.push(removedSellerData.profileImage);
      console.error(`Skipped cleanup of invalid profile image name for deleted seller ${sellerId}.`);
    } else {
      try {
        await unlink(path.join(profileImagesDirectory, removedSellerData.profileImage));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          cleanupFailures.push(removedSellerData.profileImage);
          console.error(`Could not remove profile image for deleted seller ${sellerId}:`, error);
        }
      }
    }
  }
  res.json({
    sellerId,
    warning: cleanupFailures.length
      ? 'Seller account was removed, but some stored documents could not be deleted.'
      : undefined
  });
});

app.get('/api/admin/products', requireUser, requireRole('admin'), async (req, res) => {
  const products = await productsWithLocation(db).orderBy('products.created_at', 'desc');
  res.json({ products });
});

app.patch('/api/admin/products/:productId', requireUser, requireRole('admin'), async (req, res) => {
  const changes = {};
  if (req.body?.stock !== undefined) {
    if (!Number.isInteger(req.body.stock) || req.body.stock < 0 || req.body.stock > 1000000) {
      return res.status(400).json({ error: 'Stock must be a non-negative whole number.' });
    }
    changes.stock = req.body.stock;
  }
  if (req.body?.price !== undefined) {
    if (!Number.isInteger(req.body.price) || req.body.price < 1 || req.body.price > 10000000) {
      return res.status(400).json({ error: 'Enter a valid product price.' });
    }
    changes.price = req.body.price;
  }
  if (req.body?.status !== undefined) {
    if (!['active', 'pending', 'suspended'].includes(req.body.status)) {
      return res.status(400).json({ error: 'Invalid product status.' });
    }
    changes.status = req.body.status;
  }
  if (!Object.keys(changes).length) return res.status(400).json({ error: 'No product changes were provided.' });
  changes.updated_at = new Date().toISOString();
  const updated = await db('products').where({ id: req.params.productId }).update(changes);
  if (!updated) return res.status(404).json({ error: 'Product not found.' });
  res.json({ productId: req.params.productId, ...changes });
});

app.get('/api/admin/customers', requireUser, requireRole('admin'), async (req, res) => {
  const customers = await db('users').where({ role: 'customer' })
    .select('id', 'email', 'name', 'phone', 'created_at')
    .orderBy('created_at', 'desc');
  res.json({ customers });
});

app.patch('/api/admin/customers/:customerId', requireUser, requireRole('admin'), async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  if (name.length < 2 || name.length > 160) {
    return res.status(400).json({ error: 'Customer name must be between 2 and 160 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid customer email address.' });
  }
  if (!isValidPhone(phone) || phone.length > 40) {
    return res.status(400).json({ error: 'Enter a valid Philippine mobile number.' });
  }

  try {
    const updatedCustomer = await db.transaction(async (trx) => {
      let customerQuery = trx('users').where({ id: req.params.customerId, role: 'customer' });
      if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
        customerQuery = customerQuery.forUpdate();
      }
      const customer = await customerQuery.first();
      if (!customer) throw Object.assign(new Error('Customer account not found.'), { status: 404 });

      const [firstName, ...lastNameParts] = name.split(/\s+/);
      await trx('users').where({ id: customer.id }).update({
        name,
        first_name: firstName.slice(0, 80),
        last_name: lastNameParts.join(' ').slice(0, 80),
        email,
        phone,
        updated_at: new Date().toISOString()
      });
      return trx('users').where({ id: customer.id })
        .select('id', 'email', 'name', 'phone', 'created_at')
        .first();
    });
    res.json({ customer: updatedCustomer });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === '23505') {
      return res.status(409).json({ error: 'Another account already uses this email address.' });
    }
    throw error;
  }
});

app.patch('/api/admin/customers/:customerId/password', requireUser, requireRole('admin'), async (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ error: 'Password must be at least 6 characters and no more than 72 bytes.' });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const updatedAt = new Date().toISOString();
  try {
    await db.transaction(async (trx) => {
      let customerQuery = trx('users').where({ id: req.params.customerId, role: 'customer' });
      if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
        customerQuery = customerQuery.forUpdate();
      }
      const customer = await customerQuery.select('id').first();
      if (!customer) throw Object.assign(new Error('Customer account not found.'), { status: 404 });

      await trx('users').where({ id: customer.id }).update({ password_hash: passwordHash, updated_at: updatedAt });
      await trx('password_reset_codes').where({ user_id: customer.id }).delete();
      const sessions = await trx('sessions').select('sid', 'sess');
      const customerSessionIds = sessions
        .filter((record) => JSON.parse(record.sess).userId === customer.id)
        .map((record) => record.sid);
      if (customerSessionIds.length) await trx('sessions').whereIn('sid', customerSessionIds).delete();
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  res.status(204).end();
});

app.delete('/api/admin/customers/:customerId', requireUser, requireRole('admin'), async (req, res) => {
  const customerId = req.params.customerId;
  const deletedEmail = `deleted-${customerId}@deleted.invalid`;
  const deletedPassword = await bcrypt.hash(randomUUID(), 12);
  let profileImage = '';

  try {
    await db.transaction(async (trx) => {
      let customerQuery = trx('users').where({ id: customerId, role: 'customer' });
      if (process.env.DB_CLIENT === 'pg' || process.env.NODE_ENV === 'production') {
        customerQuery = customerQuery.forUpdate();
      }
      const customer = await customerQuery.select('id', 'profile_image').first();
      if (!customer) throw Object.assign(new Error('Customer account not found.'), { status: 404 });
      profileImage = customer.profile_image || '';

      const orders = await trx('orders').where({ customer_user_id: customerId }).select('id', 'delivery_address');
      for (const order of orders) {
        const address = JSON.parse(order.delivery_address || '{}');
        await trx('orders').where({ id: order.id }).update({
          delivery_address: JSON.stringify({
            ...address,
            name: 'Deleted Customer',
            phone: '',
            email: '',
            address: '',
            barangay: '',
            city: '',
            province: '',
            deliveryNotes: ''
          })
        });
      }

      await trx('seller_messages')
        .where({ customer_user_id: customerId, sender_role: 'customer' })
        .update({ sender_name: 'Deleted Customer', sender_email: 'deleted@deleted.invalid' });
      await trx('support_messages')
        .where({ sender_user_id: customerId, sender_role: 'customer' })
        .update({ sender_name: 'Deleted Customer', sender_email: 'deleted@deleted.invalid' });
      await trx('customer_addresses').where({ customer_user_id: customerId }).delete();
      await trx('notifications').where({ user_id: customerId }).delete();
      await trx('password_reset_codes').where({ user_id: customerId }).delete();

      const sessions = await trx('sessions').select('sid', 'sess');
      const customerSessionIds = sessions
        .filter((record) => JSON.parse(record.sess).userId === customerId)
        .map((record) => record.sid);
      if (customerSessionIds.length) await trx('sessions').whereIn('sid', customerSessionIds).delete();

      await trx('users').where({ id: customerId }).update({
        email: deletedEmail,
        name: 'Deleted Customer',
        first_name: '',
        last_name: '',
        phone: '',
        profile_image: '',
        password_hash: deletedPassword,
        role: 'deleted',
        updated_at: new Date().toISOString()
      });
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
  }

  let warning;
  if (profileImage) {
    if (!/^[\da-f-]{36}\.(jpg|png|webp)$/.test(profileImage)) {
      warning = 'The customer account was anonymized, but its profile photo could not be removed.';
      console.error(`Skipped cleanup of invalid profile image name for deleted customer ${customerId}.`);
    } else {
      try {
        await unlink(path.join(profileImagesDirectory, profileImage));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          warning = 'The customer account was anonymized, but its profile photo could not be removed.';
          console.error(`Could not remove profile image for deleted customer ${customerId}:`, error);
        }
      }
    }
  }
  res.json({ customerId, warning });
});

if (isProduction) {
  app.use(express.static(path.join(projectDirectory, 'dist'), { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(projectDirectory, 'dist', 'index.html')));
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  // Body parser errors describe a problem with the request itself.
  if (error.expose && error.status < 500) {
    const message = error.type === 'entity.parse.failed' ? 'The request body is not valid JSON.' : error.message;
    return res.status(error.status).json({ error: message });
  }
  console.error('Unhandled API error:', error);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

export default app;
