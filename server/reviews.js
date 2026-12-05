import { randomUUID } from 'node:crypto';

const SCORE_FIELDS = ['taste', 'packaging', 'freshness'];
const COMMENT_LIMIT = 1000;

const oneDecimal = (total, count) => count ? Math.round((total * 10) / count) / 10 : 0;
const reviewTotal = (review) => SCORE_FIELDS.reduce((sum, field) => sum + review[field], 0);
const failure = (status, message) => Object.assign(new Error(message), { status, expose: true });

const reviewResponse = (record) => ({
  id: record.id,
  productId: record.product_id,
  taste: record.taste,
  packaging: record.packaging,
  freshness: record.freshness,
  comment: record.comment,
  createdAt: record.created_at,
  updatedAt: record.updated_at
});

export async function productScores(knex, productIds) {
  const query = knex('reviews')
    .select('product_id')
    .select(knex.raw('SUM(taste + packaging + freshness) AS total'))
    .count({ count: '*' })
    .groupBy('product_id');
  if (productIds) query.whereIn('product_id', productIds);
  return new Map((await query).map((row) => [row.product_id, {
    rating: oneDecimal(Number(row.total), Number(row.count) * SCORE_FIELDS.length),
    reviewCount: Number(row.count)
  }]));
}

export async function withScores(knex, products) {
  const scores = await productScores(knex, products.map((product) => product.id));
  return products.map((product) => ({ ...product, ...(scores.get(product.id) || { rating: 0, reviewCount: 0 }) }));
}

export async function productReviews(knex, productId) {
  const records = await knex('reviews')
    .join('users', 'reviews.customer_user_id', 'users.id')
    .where({ 'reviews.product_id': productId })
    .select('reviews.*', { first_name: 'users.first_name', full_name: 'users.name' })
    .orderBy('reviews.created_at', 'desc')
    .orderBy('reviews.id');
  const count = records.length;
  const average = (field) => oneDecimal(records.reduce((sum, record) => sum + record[field], 0), count);
  return {
    summary: {
      rating: oneDecimal(records.reduce((sum, record) => sum + reviewTotal(record), 0), count * SCORE_FIELDS.length),
      reviewCount: count,
      taste: average('taste'),
      packaging: average('packaging'),
      freshness: average('freshness')
    },
    reviews: records.map((record) => {
      const { productId: _, ...review } = reviewResponse(record);
      return { ...review, reviewer: record.first_name || String(record.full_name).trim().split(/\s+/)[0] };
    })
  };
}

export const customerReviews = async (knex, customerId) =>
  (await knex('reviews').where({ customer_user_id: customerId }))
    .map(({ product_id: productId, taste, packaging, freshness, comment }) =>
      ({ productId, taste, packaging, freshness, comment }));

export async function saveReview(knex, customerId, productId, input) {
  const values = input || {};
  if (!SCORE_FIELDS.every((field) => Number.isInteger(values[field]) && values[field] >= 1 && values[field] <= 5)) {
    throw failure(400, 'Rate taste, packaging, and freshness from 1 to 5.');
  }
  const comment = values.comment ?? '';
  if (typeof comment !== 'string' || comment.trim().length > COMMENT_LIMIT) {
    throw failure(400, 'Comments can be up to 1,000 characters.');
  }
  if (!(await knex('products').where({ id: productId }).first('id'))) throw failure(404, 'Product not found.');
  const delivered = await knex('order_items')
    .join('orders', 'order_items.order_id', 'orders.id')
    .where({ 'orders.customer_user_id': customerId, 'orders.status': 'delivered', 'order_items.product_id': productId })
    .orderBy('orders.created_at', 'desc')
    .first({ orderId: 'orders.id' });
  if (!delivered) throw failure(403, 'You can review a product after an order that includes it is delivered.');

  const now = new Date().toISOString();
  const record = {
    id: randomUUID(),
    product_id: productId,
    customer_user_id: customerId,
    order_id: delivered.orderId,
    taste: values.taste,
    packaging: values.packaging,
    freshness: values.freshness,
    comment: comment.trim(),
    created_at: now,
    updated_at: now
  };
  await knex('reviews')
    .insert(record)
    .onConflict(['product_id', 'customer_user_id'])
    .merge(['order_id', ...SCORE_FIELDS, 'comment', 'updated_at']);
  return reviewResponse(await knex('reviews').where({ product_id: productId, customer_user_id: customerId }).first());
}
