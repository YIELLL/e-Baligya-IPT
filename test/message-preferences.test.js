import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPinnedThreadIds, savePinnedThreadIds } from '../src/messagePreferences.js';

const createStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value))
  };
};

test('pinned message threads are stored under the requested account key', () => {
  const storage = createStorage();
  const pinnedIds = ['thread-a', 'thread-b'];

  savePinnedThreadIds('seller-1', pinnedIds, storage);

  assert.deepEqual(readPinnedThreadIds('seller-1', storage), pinnedIds);
  assert.deepEqual(readPinnedThreadIds('seller-2', storage), []);
});

test('invalid saved pin data does not break inbox loading', () => {
  const storage = createStorage({ 'seller-1': '{invalid' });

  assert.deepEqual(readPinnedThreadIds('seller-1', storage), []);
});
