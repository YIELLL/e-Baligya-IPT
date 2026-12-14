import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCartStorageKey, mergeCarts, readCart, saveCart } from '../src/cartStorage.js';

const createStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key)
  };
};

test('cart storage keeps baskets isolated by account', () => {
  const storage = createStorage();
  const aliceCart = [{ id: 'product-a', quantity: 2 }];
  const bobCart = [{ id: 'product-b', quantity: 1 }];

  saveCart('alice', aliceCart, storage);
  saveCart('bob', bobCart, storage);

  assert.notEqual(getCartStorageKey('alice'), getCartStorageKey('bob'));
  assert.deepEqual(readCart('alice', { localStorage: storage }), aliceCart);
  assert.deepEqual(readCart('bob', { localStorage: storage }), bobCart);
});

test('guest cart migrates from the legacy session key when no guest basket exists', () => {
  const localStorage = createStorage();
  const sessionStorage = createStorage({
    'ebaligya-cart': JSON.stringify([{ id: 'legacy-product', quantity: 1 }])
  });

  assert.deepEqual(readCart('', { localStorage, sessionStorage }), [
    { id: 'legacy-product', quantity: 1 }
  ]);
});

test('merging guest and account baskets combines matching products', () => {
  assert.deepEqual(mergeCarts(
    [{ id: 'product-a', quantity: 2 }, { id: 'product-b', quantity: 1 }],
    [{ id: 'product-a', quantity: 1 }, { id: 'product-c', quantity: 3 }]
  ), [
    { id: 'product-a', quantity: 3 },
    { id: 'product-b', quantity: 1 },
    { id: 'product-c', quantity: 3 }
  ]);
});
