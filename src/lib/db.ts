import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

// One SQLite file holds Better Auth's tables and our tenant table.
// In production DATABASE_PATH must sit on a persistent volume.
// Runtime path, not a build input: tell Turbopack not to trace it.
const databasePath = resolve(/*turbopackIgnore: true*/ process.env.DATABASE_PATH ?? "data/app.db");
// `next build` loads this module in parallel workers. Sharing a file makes their table setup
// collide (SQLITE_BUSY, duplicate column), so each build worker gets its own in-memory database.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
if (!isBuild) mkdirSync(dirname(databasePath), { recursive: true });

const globalForDb = globalThis as unknown as { sqlite?: Database.Database };

// Reuse the connection across dev hot reloads instead of opening a new handle each time.
export const db = globalForDb.sqlite ?? new Database(isBuild ? ":memory:" : databasePath);
globalForDb.sqlite = db;

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS tenant (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    coolify_token TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);


// Optional Grafana service-account token from the client's own Grafana org (encrypted).
const tenantColumns = db.prepare("PRAGMA table_info(tenant)").all() as { name: string }[];
if (!tenantColumns.some((column) => column.name === "grafana_token")) {
  db.exec("ALTER TABLE tenant ADD COLUMN grafana_token TEXT");
}

// Agreed resources per app, for display against actual usage. Not enforced: clients may
// burst above it under their SLA.
db.exec(`
  CREATE TABLE IF NOT EXISTS allocation (
    app_uuid TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
    cpu REAL NOT NULL,
    memory_mb INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// One row per client Postgres cluster. Only id, display_name, engine and the plan numbers reach
// the browser; server, cluster, exporter and unit names are internal (spliced into PromQL, and
// later used by the DB agent) and are validated on write in lib/databases.ts.
// An earlier shape of this table (with log columns) only ever held local test rows, so it is
// replaced rather than migrated.
const databaseColumns = db.prepare("PRAGMA table_info(tenant_database)").all() as { name: string }[];
if (databaseColumns.some((column) => column.name === "log_filename")) db.exec("DROP TABLE tenant_database");

db.exec(`
  CREATE TABLE IF NOT EXISTS tenant_database (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    engine TEXT NOT NULL DEFAULT 'postgresql',
    server TEXT NOT NULL,
    cluster TEXT NOT NULL,
    exporter_instance TEXT NOT NULL,
    pgbouncer_unit TEXT,
    replica_server TEXT,
    replica_instance TEXT,
    cpu_allocation REAL,
    memory_mb_allocation INTEGER,
    storage_gb_allocation INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (server, cluster),
    UNIQUE (server, exporter_instance)
  )
`);

// Who did what, for clients and admins. Rows are only ever inserted (lib/audit.ts) and deleted by
// the one-year retention below; nothing updates them. Times are ISO-8601 UTC with milliseconds.
// Never store env values, passwords, tokens or MFA secrets here: recordAudit drops such keys.
db.exec(`
  CREATE TABLE IF NOT EXISTS audit_event (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    tenant_id TEXT,
    user_id TEXT,
    user_email TEXT,
    role TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    target_name TEXT,
    detail TEXT,
    ip TEXT,
    user_agent TEXT
  );
  CREATE INDEX IF NOT EXISTS audit_event_tenant_at ON audit_event (tenant_id, at);
  CREATE INDEX IF NOT EXISTS audit_event_user_at ON audit_event (user_id, at);
  CREATE INDEX IF NOT EXISTS audit_event_at ON audit_event (at);
`);

// One row per UTC day copied to R2 (lib/audit-export.ts), so a day is never written twice and
// missed days are caught up.
db.exec(`
  CREATE TABLE IF NOT EXISTS audit_export (
    day TEXT PRIMARY KEY,
    exported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    rows INTEGER NOT NULL,
    sha256 TEXT NOT NULL
  )
`);

if (!isBuild) {
  db.prepare("DELETE FROM audit_event WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days')").run();
}

// What a team member (teamRole "member") may reach. Team admins don't need rows: they see all of
// their client's apps and databases. "view": status, logs, metrics, deployments, settings.
// "manage": also deploy, roll back, edit env vars and app settings.
db.exec(`
  CREATE TABLE IF NOT EXISTS resource_access (
    user_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
    resource_type TEXT NOT NULL CHECK (resource_type IN ('app', 'database')),
    resource_id TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('view', 'manage')),
    PRIMARY KEY (user_id, resource_type, resource_id)
  );
  CREATE INDEX IF NOT EXISTS resource_access_tenant ON resource_access (tenant_id);
`);

// Env version history (Coolify keeps none). snapshot is the full variable list, encrypted with
// encryptSecret; summary holds key names only. reason "external" marks changes made outside the
// Console, found by comparing Coolify with the latest version before each save or restore.
db.exec(`
  CREATE TABLE IF NOT EXISTS env_version (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    tenant_id TEXT NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
    app_uuid TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    created_by TEXT,
    created_by_email TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('save', 'restore', 'baseline', 'external')),
    restored_from TEXT,
    snapshot TEXT NOT NULL,
    summary TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS env_version_app ON env_version (tenant_id, app_uuid, seq);
`);
