import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function startApi(env) {
  return new Promise((resolve) => {
    execFile(process.execPath, ['server/index.js'], { cwd: root, env, timeout: 15000 }, (error, stdout, stderr) => {
      resolve({ exitCode: error ? error.code : 0, timedOut: Boolean(error?.killed), stdout, stderr });
    });
  });
}

test('the API fails to start when its port is already taken', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'e-baligya-startup-'));
  const occupant = createServer().listen(0);
  await once(occupant, 'listening');

  try {
    const result = await startApi({
      ...process.env,
      PORT: String(occupant.address().port),
      DB_CLIENT: 'better-sqlite3',
      SQLITE_PATH: path.join(directory, 'db.sqlite'),
      SELLER_DOCUMENTS_DIR: path.join(directory, 'documents'),
      PRODUCT_IMAGES_DIR: path.join(directory, 'images'),
      SESSION_SECRET: 'test-session-secret-that-is-long-enough',
      ADMIN_EMAIL: 'startup-admin@example.test',
      ADMIN_PASSWORD: 'startup-password'
    });

    assert.equal(result.timedOut, false);
    assert.equal(result.exitCode, 1);
    assert.doesNotMatch(result.stdout, /API ready/);
    assert.match(result.stderr, /EADDRINUSE/);
  } finally {
    occupant.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
