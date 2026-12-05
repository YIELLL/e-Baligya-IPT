import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import Database from 'better-sqlite3';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);

test('seeding with --if-missing fills an empty database once and then leaves it alone', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'e-baligya-seed-'));
  const sqlitePath = path.join(directory, 'db.sqlite');
  const seedIfMissing = () => run(process.execPath, ['server/seed-records.js', '--if-missing'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'test', DB_CLIENT: 'better-sqlite3', SQLITE_PATH: sqlitePath },
    timeout: 60000
  });
  const query = (work) => {
    const database = new Database(sqlitePath);
    try {
      return work(database);
    } finally {
      database.close();
    }
  };

  try {
    await seedIfMissing();
    const counts = query((database) => database
      .prepare('select role, count(*) as total from users group by role order by role')
      .all());
    assert.deepEqual(counts, [{ role: 'customer', total: 5 }, { role: 'seller', total: 17 }]);

    query((database) => database
      .prepare("update users set password_hash = 'changed-after-seeding' where email = 'ncr@gmail.com'")
      .run());
    await seedIfMissing();

    const seller = query((database) => database
      .prepare("select password_hash from users where email = 'ncr@gmail.com'")
      .get());
    assert.equal(seller.password_hash, 'changed-after-seeding');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
