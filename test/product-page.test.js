import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampQuantity, productHash, productIdFromHash, purchasableQuantity } from '../src/productPage.js';

test('a product address carries its id', () => {
  assert.equal(productHash('ncr-1'), '#product/ncr-1');
  assert.equal(productIdFromHash(productHash('a b/c')), 'a b/c');
});

test('other and malformed addresses name no product', () => {
  for (const hash of ['', '#admin', '#product/', '#product/%E0%A4%A']) {
    assert.equal(productIdFromHash(hash), '', hash);
  }
});

test('the basket counts against the stock', () => {
  assert.equal(purchasableQuantity(5, 0), 5);
  assert.equal(purchasableQuantity(5, 5), 0);
  assert.equal(purchasableQuantity(2, 4), 0);
  assert.equal(purchasableQuantity(0, 0), 0);
});

test('a typed quantity stays between 1 and what can be bought', () => {
  assert.equal(clampQuantity('3', 5), 3);
  assert.equal(clampQuantity('9', 5), 5);
  assert.equal(clampQuantity('', 5), 1);
  assert.equal(clampQuantity('-2', 5), 1);
  assert.equal(clampQuantity('2.7', 5), 2);
  assert.equal(clampQuantity('3', 0), 0);
});
