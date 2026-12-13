import test from 'node:test';
import assert from 'node:assert/strict';
import { completeGmailAddress, getGmailSuffixSuggestion, validateDeliveryAddress } from '../src/addressUtils.js';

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

test('login email completion adds Gmail only when no domain was entered', () => {
  assert.equal(completeGmailAddress(' Juan '), 'juan@gmail.com');
  assert.equal(completeGmailAddress('autosingle123@'), 'autosingle123@gmail.com');
  assert.equal(completeGmailAddress('autosingle123@gmai'), 'autosingle123@gmail.com');
  assert.equal(completeGmailAddress('JUAN@EXAMPLE.COM'), 'juan@example.com');
  assert.equal(completeGmailAddress(''), '');
});

test('Gmail suffix hint advances as the customer types its extension', () => {
  assert.equal(getGmailSuffixSuggestion('autosingle123'), '@gmail.com');
  assert.equal(getGmailSuffixSuggestion('autosingle123@'), 'gmail.com');
  assert.equal(getGmailSuffixSuggestion('autosingle123@g'), 'mail.com');
  assert.equal(getGmailSuffixSuggestion('autosingle123@gmail.com'), '');
  assert.equal(getGmailSuffixSuggestion('autosingle123@yahoo.com'), '');
});
