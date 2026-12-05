const REVIEWS_PER_PRODUCT = 3;
const COMMENTS = [
  'Arrived well packed and tasted fresh.',
  '',
  'Just like the ones from home.',
  'Good pasalubong. My family finished it quickly.',
  '',
  'Tasty and not too sweet.',
  'I would order this again before my next trip.'
];

// FNV-1a, so that every copy of the sample data gets the same scores.
const hash = (text) => [...text].reduce(
  (value, character) => Math.imul(value ^ character.charCodeAt(0), 16777619) >>> 0,
  2166136261
);

// Reseeding on a later day can move a sample order to another customer or product.
const removeStaleSampleReviews = (trx) => trx('reviews')
  .where('id', 'like', 'demo-review-%')
  .where('updated_at', trx.ref('created_at'))
  .whereNotExists(trx('orders')
    .join('order_items', 'order_items.order_id', 'orders.id')
    .where('orders.id', trx.ref('reviews.order_id'))
    .where('orders.customer_user_id', trx.ref('reviews.customer_user_id'))
    .where('order_items.product_id', trx.ref('reviews.product_id'))
    .where('orders.status', 'delivered'))
  .delete();

export async function addSampleReviews(trx) {
  await removeStaleSampleReviews(trx);

  const purchases = await trx('orders')
    .join('order_items', 'order_items.order_id', 'orders.id')
    .join('products', 'order_items.product_id', 'products.id')
    .where('orders.id', 'like', 'demo-order-%')
    .where('orders.status', 'delivered')
    .orderBy('orders.created_at')
    .orderBy('orders.id')
    .select({
      productId: 'order_items.product_id',
      customerId: 'orders.customer_user_id',
      orderId: 'orders.id',
      orderedAt: 'orders.created_at'
    });
  const existing = await trx('reviews').select('id', 'product_id', 'customer_user_id');
  const ids = new Set(existing.map((review) => review.id));
  const reviewed = new Set(existing.map((review) => `${review.product_id}/${review.customer_user_id}`));

  const added = [];
  for (const { productId, customerId, orderId, orderedAt } of purchases) {
    const pair = `${productId}/${customerId}`;
    if (reviewed.has(pair)) continue;
    const id = Array.from({ length: REVIEWS_PER_PRODUCT }, (_, index) => `demo-review-${productId}-${index + 1}`)
      .find((candidate) => !ids.has(candidate));
    if (!id) continue;

    const seed = hash(id);
    const score = (shift) => 3 + ((seed >>> shift) % 3);
    const writtenAt = new Date(Math.min(Date.parse(orderedAt) + 86400000, Date.now())).toISOString();
    added.push({
      id,
      product_id: productId,
      customer_user_id: customerId,
      order_id: orderId,
      taste: score(3),
      packaging: score(11),
      freshness: score(19),
      comment: COMMENTS[(seed >>> 7) % COMMENTS.length],
      created_at: writtenAt,
      updated_at: writtenAt
    });
    ids.add(id);
    reviewed.add(pair);
  }
  if (added.length) await trx.batchInsert('reviews', added, 50);
  return added.length;
}
