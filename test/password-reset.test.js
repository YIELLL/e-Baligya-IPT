import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  generatePasswordResetCode,
  generatePasswordResetToken,
  hashPasswordResetCode,
  passwordResetCodeMatches,
  hashPasswordResetToken,
  passwordResetTokenMatches
} from '../server/password-reset.js';

test('password reset codes are six digits and hashes only match the same user and code', () => {
  const code = generatePasswordResetCode();
  assert.match(code, /^\d{6}$/);

  const hash = hashPasswordResetCode('user-1', '123456', 'test-secret');
  assert.equal(hash.length, 64);
  assert.equal(passwordResetCodeMatches('user-1', '123456', hash, 'test-secret'), true);
  assert.equal(passwordResetCodeMatches('user-2', '123456', hash, 'test-secret'), false);
  assert.equal(passwordResetCodeMatches('user-1', '654321', hash, 'test-secret'), false);
  assert.equal(passwordResetCodeMatches('user-1', '123456', 'invalid', 'test-secret'), false);
});

test('password reset tokens are random, hashed, and scoped to their user', () => {
  const token = generatePasswordResetToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);

  const hash = hashPasswordResetToken('user-1', token, 'test-secret');
  assert.equal(hash.length, 64);
  assert.equal(passwordResetTokenMatches('user-1', token, hash, 'test-secret'), true);
  assert.equal(passwordResetTokenMatches('user-2', token, hash, 'test-secret'), false);
  assert.equal(passwordResetTokenMatches('user-1', `${token}x`, hash, 'test-secret'), false);
});
