import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDeliveryAddress } from '../src/addressUtils.js';

const check = (overrides = {}) => validateDeliveryAddress({
  name: 'Juan Dela Cruz',
  phone: '0917 123 4567',
  email: 'juan@example.test',
  address: '1 Main St',
  barangay: 'Poblacion',
  city: 'Malolos City',
  province: 'Bulacan',
  ...overrides
});

test('missing details and bad contact information are reported', () => {
  assert.match(check({ address: '' }), /^Complete the recipient name/);
  assert.match(check({ phone: '12345' }), /Philippine mobile number/);
  assert.match(check({ email: 'juan@' }), /valid email address/);
  assert.equal(check(), '');
});

test('place names in the street address are left for the server to check', () => {
  assert.equal(check({ address: '22 Ayala Ave Makati' }), '');
  assert.equal(check({ address: '22 Ayala Ave, Makati' }), '');
});
