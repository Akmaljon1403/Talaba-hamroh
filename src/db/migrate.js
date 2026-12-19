import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool, closePool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIGRATIONS = [
  { version: '001_initial_schema', file: 'schema.sql' },
  { version: '002_support_conversations', file: path.join('migrations', '002_support_conversations.sql') },
  { version: '003_durable_workflow_states', file: path.join('migrations', '003_durable_workflow_states.sql') },
  { version: '004_durable_broadcast_jobs', file: path.join('migrations', '004_durable_broadcast_jobs.sql') },
  { version: '005_scoped_workflow_states', file: path.join('migrations', '005_scoped_workflow_states.sql') },
  { version: '006_support_outbox', file: path.join('migrations', '006_support_outbox.sql') },
  { version: '007_admin_audit_logs', file: path.join('migrations', '007_admin_audit_logs.sql') },
  { version: '008_admin_roles', file: path.join('migrations', '008_admin_roles.sql') }
];

export async function runMigrations(poolOverride = null) {
  const pool = poolOverride || getPool();
  const client = await pool.connect();

  try {
    console.log('[MIGRATION] Ma’lumotlar bazasi sxemasini tekshirish boshlandi...');
    await client.query('BEGIN');

    // Render may briefly run old and new instances together during deploys.
    // Serialize schema changes across instances for the lifetime of this transaction.
    await client.query('SELECT pg_advisory_xact_lock(724681239401::bigint)');

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        version TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    for (const migration of MIGRATIONS) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1 LIMIT 1',
        [migration.version]
      );

      if (applied.rowCount > 0) {
        console.log(`[MIGRATION] ${migration.version} allaqachon qo‘llangan, o‘tkazib yuborildi.`);
        continue;
      }

      const migrationPath = path.join(__dirname, migration.file);
      const migrationSql = fs.readFileSync(migrationPath, 'utf-8');

      console.log(`[MIGRATION] ${migration.version} qo‘llanmoqda...`);
      await client.query(migrationSql);
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1)',
        [migration.version]
      );
      console.log(`[MIGRATION] ${migration.version} muvaffaqiyatli qo‘llandi.`);
    }

    // Retain compatibility with older installations where metadata creation was
    // performed outside the initial schema migration.
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query('COMMIT');
    console.log('[MIGRATION] Barcha migratsiyalar muvaffaqiyatli bajarildi.');
    return { success: true };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[MIGRATION] Rollback bajarilmadi:', rollbackError.message);
    }
    console.error('[MIGRATION ERROR]: Migratsiya jarayonida xatolik yuz berdi:', error.message);
    throw error;
  } finally {
    client.release();
  }
}

// CLI runner
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      await closePool();
      console.error(err);
      process.exit(1);
    });
}
