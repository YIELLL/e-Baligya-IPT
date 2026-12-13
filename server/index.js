import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, initializeDatabase } from './database.js';
import app from './app.js';
import { emailNotificationsEnabled } from './email-notifications.js';

const port = Number(process.env.PORT || 3001);
const isProduction = process.env.NODE_ENV === 'production';

async function seedInitialAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const existingAdminCount = Number((await db('users').where({ role: 'admin' }).count({ count: '*' }).first()).count);
  if (!email || !password) {
    if (existingAdminCount === 0) {
      throw new Error('No administrator exists. Set ADMIN_EMAIL and ADMIN_PASSWORD in the server environment.');
    }
    return;
  }
  const minimumPasswordLength = isProduction ? 12 : 8;
  if (password.length < minimumPasswordLength || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(`ADMIN_PASSWORD must be at least ${minimumPasswordLength} characters and no more than 72 UTF-8 bytes.`);
  }

  const existingUser = await db('users').where({ email }).first();
  if (existingUser) {
    if (existingUser.role !== 'admin') {
      throw new Error('ADMIN_EMAIL is already used by a non-admin account.');
    }
    return;
  }

  const now = new Date().toISOString();
  await db('users').insert({
    id: randomUUID(),
    email,
    name: 'Store Administrator',
    phone: '',
    password_hash: await bcrypt.hash(password, 12),
    role: 'admin',
    created_at: now,
    updated_at: now
  });
  console.log(`Created initial administrator account: ${email}`);
}

try {
  await initializeDatabase();
  await seedInitialAdmin();
  if (!emailNotificationsEnabled) {
    console.warn('Email notifications are disabled. Configure SMTP_HOST, SMTP_FROM, and SMTP credentials to enable them.');
  }
  // Express hands listen failures such as a busy port to this callback.
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(port, (error) => (error ? reject(error) : resolve(listener)));
  });
  console.log(`E-Baligya API ready at http://localhost:${port}`);
  const sessionCleanup = setInterval(() => {
    db('sessions').where('expires_at', '<=', new Date().toISOString()).delete()
      .catch((error) => console.error('Session cleanup failed:', error));
  }, 6 * 60 * 60 * 1000);
  sessionCleanup.unref();

  const shutdown = () => {
    server.close(async () => {
      clearInterval(sessionCleanup);
      await db.destroy();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  console.error('E-Baligya startup failed:', error);
  await db.destroy();
  process.exitCode = 1;
}
