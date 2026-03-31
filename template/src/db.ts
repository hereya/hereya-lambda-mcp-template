import { RDSDataClient, ExecuteStatementCommand } from "@aws-sdk/client-rds-data";
import * as fs from "node:fs";
import * as path from "node:path";

const client = new RDSDataClient({ region: process.env.awsRegion });

export async function sql(query: string, params?: any[]) {
  return client.send(
    new ExecuteStatementCommand({
      resourceArn: process.env.clusterArn,
      secretArn: process.env.secretArn,
      database: process.env.databaseName,
      sql: query,
      parameters: params,
    })
  );
}

// ---------------------------------------------------------------------------
// Migration runner
// ---------------------------------------------------------------------------
// Reads numbered .sql files from src/migrations/ (e.g. 001_create_todos.sql)
// and applies them in order. A `schema_migrations` table tracks which
// migrations have already been applied so they are never re-run.
// ---------------------------------------------------------------------------

const MIGRATIONS_DIR = path.join(__dirname, "migrations");

async function ensureMigrationsTable() {
  await sql(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name    TEXT NOT NULL,
      applied_at TIMESTAMP DEFAULT NOW()
    )
  `);
}

async function getAppliedVersions(): Promise<Set<number>> {
  const result = await sql("SELECT version FROM schema_migrations ORDER BY version");
  const versions = new Set<number>();
  for (const row of result.records ?? []) {
    versions.add(row[0].longValue!);
  }
  return versions;
}

interface Migration {
  version: number;
  name: string;
  sql: string;
}

function loadMigrations(): Migration[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];

  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((filename) => {
      const match = filename.match(/^(\d+)[_-]/);
      if (!match) return null;
      return {
        version: parseInt(match[1], 10),
        name: filename,
        sql: fs.readFileSync(path.join(MIGRATIONS_DIR, filename), "utf-8"),
      };
    })
    .filter(Boolean) as Migration[];
}

export async function runMigrations() {
  await ensureMigrationsTable();

  const applied = await getAppliedVersions();
  const migrations = loadMigrations();
  const pending = migrations.filter((m) => !applied.has(m.version));

  if (pending.length === 0) return;

  for (const m of pending) {
    console.log(`[migrate] applying ${m.name}...`);

    // Split on semicolons to support multi-statement migration files.
    // Aurora Data API only executes one statement at a time.
    const statements = m.sql
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const stmt of statements) {
      await sql(stmt);
    }

    await sql(
      `INSERT INTO schema_migrations (version, name) VALUES (:v, :n)`,
      [
        { name: "v", value: { longValue: m.version } },
        { name: "n", value: { stringValue: m.name } },
      ]
    );

    console.log(`[migrate] applied ${m.name}`);
  }
}

/** @deprecated Use runMigrations() instead */
export const initDb = runMigrations;
