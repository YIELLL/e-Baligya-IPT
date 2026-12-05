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

function createDatabaseFixture() {
  const directory = mkdtempSync(path.join(tmpdir(), 'e-baligya-seed-'));
  const sqlitePath = path.join(directory, 'db.sqlite');
  const seed = (...args) => run(process.execPath, ['server/seed-records.js', ...args], {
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
  const value = (sql) => query((database) => database.prepare(sql).pluck().get());
  const remove = () => rmSync(directory, { recursive: true, force: true });
  return { seed, query, value, remove };
}

const unofficialSellers = `
  select count(*) from seller_profiles s where not exists (
    select 1 from cities c join barangays b on b.city_id = c.id
    where c.province_name = s.province and c.name = s.city and b.name = s.barangay
  )`;
const unmatchedReviews = `
  select count(*) from reviews r where not exists (
    select 1 from orders o join order_items i on i.order_id = o.id
    where o.id = r.order_id and o.customer_user_id = r.customer_user_id
      and o.status = 'delivered' and i.product_id = r.product_id and r.created_at > o.created_at
  )`;
const reviewCount = 'select count(*) from reviews';

test('seeding with --if-missing fills an empty database once and then leaves it alone', async () => {
  const { seed, query, value, remove } = createDatabaseFixture();
  try {
    await seed('--if-missing');
    const counts = query((database) => database
      .prepare('select role, count(*) as total from users group by role order by role')
      .all());
    assert.deepEqual(counts, [{ role: 'customer', total: 5 }, { role: 'seller', total: 17 }]);
    assert.equal(value(unofficialSellers), 0);

    query((database) => database
      .prepare("update users set password_hash = 'changed-after-seeding' where email = 'ncr@gmail.com'")
      .run());
    await seed('--if-missing');

    assert.equal(value("select password_hash from users where email = 'ncr@gmail.com'"), 'changed-after-seeding');
  } finally {
    remove();
  }
});

test('sample reviews come from delivered sample orders and never replace an edited one', async () => {
  const { seed, query, value, remove } = createDatabaseFixture();
  try {
    await seed('--if-missing');
    const seeded = value(reviewCount);
    assert.ok(seeded > 0);
    assert.equal(value(unmatchedReviews), 0);
    assert.ok(value('select max(total) from (select count(*) as total from reviews group by product_id)') <= 3);
    assert.ok(value("select count(*) from reviews where comment = ''") > 0);
    assert.ok(value("select count(*) from reviews where comment != ''") > 0);
    assert.equal(value('select count(*) from reviews where min(taste, packaging, freshness) < 3 or max(taste, packaging, freshness) > 5'), 0);

    query((database) => database.exec(
      "delete from reviews; update users set password_hash = 'changed-after-seeding' where email = 'ncr@gmail.com'"
    ));
    await seed('--if-missing');
    assert.equal(value(reviewCount), seeded);
    assert.equal(value("select password_hash from users where email = 'ncr@gmail.com'"), 'changed-after-seeding');

    const [edited, stale] = query((database) => database.prepare('select id from reviews order by id limit 2').pluck().all());
    query((database) => {
      database.prepare("update reviews set comment = 'Edited by hand', updated_at = '2099-01-01T00:00:00.000Z' where id = ?").run(edited);
      // Reseeding on a later day moves sample orders to other customers, leaving a review behind.
      database.prepare(`update reviews set order_id = (
        select id from orders where customer_user_id != reviews.customer_user_id limit 1
      ) where id = ?`).run(stale);
    });
    await seed();
    assert.equal(query((database) => database.prepare('select comment from reviews where id = ?').pluck().get(edited)), 'Edited by hand');
    assert.equal(value(unmatchedReviews), 0);
    assert.equal(value(reviewCount), seeded);
  } finally {
    remove();
  }
});
