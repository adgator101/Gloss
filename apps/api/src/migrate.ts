import { Pool } from 'pg';
import { databaseConfig } from './database.ts';
import { migrateDatabase } from './migrations.ts';

const connection = process.env.GLOSS_MIGRATION_URL;
if (!connection) throw new Error('Set GLOSS_MIGRATION_URL for the migration owner.');
const pool = new Pool(databaseConfig(connection, process.env.NODE_ENV === 'production'));
try {
  await migrateDatabase(pool);
  console.log('Gloss database migrations are current.');
} finally {
  await pool.end();
}
