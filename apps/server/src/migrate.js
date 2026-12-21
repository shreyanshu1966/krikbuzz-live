import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import argon2 from 'argon2';
import { createPool } from '@krikbuzz/store';

const migrationsDir = new URL('../migrations/', import.meta.url);
const LOCK_ID = 7001; // Any fixed number: it stops two migrations running at once.

// Runs each .sql file once, in name order, and records it in schema_migrations.
export async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));
    const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();

    for (const name of files) {
      if (done.has(name)) continue;
      const sql = await readFile(new URL(name, migrationsDir), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      console.log(`Applied ${name}`);
    }
  } finally {
    // Closing the connection, rather than reusing it, also frees the lock.
    client.release(true);
  }
}

// The only way to become an admin. Sign-up always creates a fan.
export async function ensureAdmin(pool, email, password) {
  const passwordHash = await argon2.hash(password);
  await pool.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Admin', $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = $2, role = 'admin'`,
    [email.trim().toLowerCase(), passwordHash],
  );
}

// True when this file is run directly, false when a test imports it.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pool = createPool(process.env.DATABASE_URL);
  await migrate(pool);
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) await ensureAdmin(pool, ADMIN_EMAIL, ADMIN_PASSWORD);
  await pool.end();
  console.log('Database is ready');
}
