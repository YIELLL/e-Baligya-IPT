import test from 'node:test';
import assert from 'node:assert/strict';
import { estimatedArrival, isFinalOrderStatus, isSamePlaceName, placeSearchNames, toCsvCell } from '../src/orderUtils.js';

test('delivered and cancelled orders are final', () => {
  assert.equal(isFinalOrderStatus('Delivered'), true);
  assert.equal(isFinalOrderStatus('Cancelled'), true);
  assert.equal(isFinalOrderStatus('Pending'), false);
  assert.equal(isFinalOrderStatus('Shipped'), false);
});

test('CSV cells are quoted and embedded quotes are doubled', () => {
  assert.equal(toCsvCell('Juan "JD" Cruz'), '"Juan ""JD"" Cruz"');
  assert.equal(toCsvCell(null), '""');
});

test('CSV cells cannot be read as spreadsheet formulas', () => {
  assert.equal(toCsvCell('=HYPERLINK("http://example.test")'), '"\'=HYPERLINK(""http://example.test"")"');
  assert.equal(toCsvCell('+1+2'), '"\'+1+2"');
  assert.equal(toCsvCell('-2+3'), '"\'-2+3"');
  assert.equal(toCsvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(toCsvCell(-120), '"-120"');
});

test('the arrival estimate is three to five days after the order date', () => {
  const now = new Date(2026, 11, 5, 12);
  assert.equal(estimatedArrival(new Date(2026, 11, 5, 9).toISOString(), 'Pending', now), 'Dec 8 – 10');
  assert.equal(estimatedArrival(new Date(2026, 11, 28, 9).toISOString(), 'Shipped', new Date(2026, 11, 29)), 'Dec 31 – Jan 2');
});

test('no arrival estimate for finished, overdue or undated orders', () => {
  const now = new Date(2026, 11, 5, 12);
  const today = new Date(2026, 11, 5, 9).toISOString();
  assert.equal(estimatedArrival(today, 'Delivered', now), null);
  assert.equal(estimatedArrival(today, 'Cancelled', now), null);
  assert.equal(estimatedArrival(new Date(2026, 10, 10).toISOString(), 'Pending', now), null);
  assert.equal(estimatedArrival('', 'Pending', now), null);
  assert.equal(estimatedArrival(undefined, 'Pending', now), null);
});

test('a city matches its geocoder listing with or without the City suffix', () => {
  assert.equal(isSamePlaceName('Batangas', 'Batangas City'), true);
  assert.equal(isSamePlaceName('Davao City', 'davao city'), true);
  assert.equal(isSamePlaceName('Batangas II', 'Batangas City'), false);
  assert.equal(isSamePlaceName('', 'Batangas City'), false);
});

test('a "City" name is also searched without the suffix', () => {
  assert.deepEqual(placeSearchNames('Malolos City'), ['Malolos City', 'Malolos']);
  assert.deepEqual(placeSearchNames('Guiguinto'), ['Guiguinto']);
});
