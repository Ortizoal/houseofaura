import { neon } from '@neondatabase/serverless';

let schemaReadyPromise = null;
let orderNotificationsSchemaReadyPromise = null;

function getDatabaseUrl() {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
  return String(raw).trim().replace(/^["']|["']$/g, '');
}

export function isDatabaseConfigured() {
  return Boolean(getDatabaseUrl());
}

export function getSql() {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }
  return neon(url);
}

/**
 * Ensures the users and sessions tables exist before running auth queries.
 * Safe to call repeatedly across cold starts.
 */
export async function ensureAuthTables(sql) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS users (
          id BIGSERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)`;
    })().catch(error => {
      schemaReadyPromise = null;
      throw error;
    });
  }
  await schemaReadyPromise;
}

/**
 * Ensures the order_notifications table exists for idempotent order email claims.
 * Safe to call repeatedly across cold starts.
 */
export async function ensureOrderNotificationsTable(sql) {
  if (!orderNotificationsSchemaReadyPromise) {
    orderNotificationsSchemaReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS order_notifications (
          reference TEXT PRIMARY KEY,
          amount_pesewas BIGINT,
          buyer_email TEXT,
          notified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch(error => {
      orderNotificationsSchemaReadyPromise = null;
      throw error;
    });
  }
  await orderNotificationsSchemaReadyPromise;
}

