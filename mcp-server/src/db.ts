import fs from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";

export interface SqlClient {
  backend: "postgres" | "pglite";
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  totp_secret TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mcp_token_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mcp_token_hash TEXT;

CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  frame_count INTEGER NOT NULL DEFAULT 1,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function createDbClient(options?: { memory?: boolean }): Promise<SqlClient> {
  const databaseUrl = process.env.DATABASE_URL;

  if (databaseUrl && !options?.memory) {
    const pool = new Pool({ connectionString: databaseUrl });
    await pool.query(SCHEMA_SQL);
    console.error("[MOCHI DB] Connected to PostgreSQL via DATABASE_URL");
    return {
      backend: "postgres",
      async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[] };
      },
      async close() {
        await pool.end();
      },
    };
  }

  let pglite: PGlite;
  if (options?.memory) {
    pglite = new PGlite();
  } else {
    const dataDir = path.resolve(process.cwd(), "data/pgdata");
    await fs.mkdir(dataDir, { recursive: true });
    pglite = new PGlite(dataDir);
  }
  await pglite.exec(SCHEMA_SQL);
  console.error(
    options?.memory
      ? "[MOCHI DB] Embedded PostgreSQL (PGlite memory) ready"
      : "[MOCHI DB] Embedded PostgreSQL (PGlite) ready at ./data/pgdata"
  );

  return {
    backend: "pglite",
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pglite.query<T>(sql, params);
      return { rows: res.rows };
    },
    async close() {
      await pglite.close();
    },
  };
}
