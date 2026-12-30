import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { Pool } from 'pg';

const options = { migrationsFolder: fileURLToPath(new URL('../sql', import.meta.url)) };

// The startup lock covers the journal check and Drizzle's entire transaction.
export async function migrateDatabase(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(719422041)');
    const files = readMigrationFiles(options);
    if (files.some((m, i) => i > 0 && m.folderMillis <= files[i - 1].folderMillis))
      throw new Error('Migration versions must increase.');
    const { rows } = await client.query(
      "SELECT to_regclass('drizzle.__drizzle_migrations') AS journal",
    );
    if (rows[0].journal) {
      const applied = await client.query(
        'SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY id',
      );
      if (
        applied.rows.some(
          (row, i) =>
            files[i]?.hash !== row.hash || files[i].folderMillis !== Number(row.created_at),
        )
      )
        throw new Error(
          'Migration history does not match the database. Restore the original migrations.',
        );
    }
    await migrate(drizzle(client), options);
  } finally {
    client.release(true);
  }
}
