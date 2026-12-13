import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export function generatePasswordResetCode() {
  return String(randomInt(0, 1000000)).padStart(6, '0');
}

export function hashPasswordResetCode(userId, code, secret) {
  return createHmac('sha256', secret)
    .update(`${userId}:${code}`)
    .digest('hex');
}

export function passwordResetCodeMatches(userId, code, codeHash, secret) {
  const expectedHash = Buffer.from(hashPasswordResetCode(userId, code, secret), 'hex');
  const storedHash = Buffer.from(codeHash, 'hex');
  return storedHash.length === expectedHash.length && timingSafeEqual(storedHash, expectedHash);
}

export function generatePasswordResetToken() {
  return randomBytes(32).toString('base64url');
}

export function hashPasswordResetToken(userId, token, secret) {
  return createHmac('sha256', secret)
    .update(`${userId}:${token}`)
    .digest('hex');
}

export function passwordResetTokenMatches(userId, token, tokenHash, secret) {
  const expectedHash = Buffer.from(hashPasswordResetToken(userId, token, secret), 'hex');
  const storedHash = Buffer.from(tokenHash || '', 'hex');
  return storedHash.length === expectedHash.length && timingSafeEqual(storedHash, expectedHash);
}
