import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeRegionSearchText } from '../src/searchUtils.js';

test('region search normalizes Roman and Arabic region numbers', () => {
  assert.equal(normalizeRegionSearchText('Region VIII'), 'region 8');
  assert.equal(normalizeRegionSearchText('REGION 8'), 'region 8');
  assert.equal(normalizeRegionSearchText('Region IV-A'), 'region 4a');
  assert.equal(normalizeRegionSearchText('Region 4-A'), 'region 4a');
  assert.equal(normalizeRegionSearchText('Region XIII').includes(normalizeRegionSearchText('Region 13')), true);
});
