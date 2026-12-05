import type { TenantDatabase } from "@/lib/databases";

// One entry per database engine the Console supports. Everything engine-specific lives here:
// the PromQL for status and sizes, which systemd units make up the instance, and its labels.
// db-metrics.ts, the admin form and the settings view only ever go through this table.
//
// Selectors are built from the stored row's validated fields (lib/databases.ts), never from
// request input, and always pin the `server` label.

export type EngineId = "postgresql" | "mysql";

export type Engine = {
  label: string;
  // Systemd units cAdvisor sums for the instance's CPU/RAM; `pooler` is shown separately.
  units: (database: TenantDatabase) => { main: string; pooler: string | null };
  queries: {
    up: (target: string) => string;
    // Returns the series whose labels carry the version; see `version` below.
    versionInfo: (target: string) => string;
    version: (labels: Record<string, string>) => string | null;
    storage: (target: string, database: TenantDatabase) => string;
    connections: (target: string) => string;
    maxConnections: (target: string) => string;
    // Per-database breakdown, where the exporter has it.
    databaseSizes: ((target: string) => string) | null;
    databaseConnections: ((target: string) => string) | null;
    databaseLabel: string;
    replicaUp: ((target: string) => string) | null;
    replicaLag: ((target: string) => string) | null;
  };
  // Admin form: does this engine have a connection pooler unit and replicas?
  hasPooler: boolean;
  hasReplica: boolean;
  // Instance id format, e.g. "15-main" (Postgres cluster) or "8-mysql".
  instanceHint: string;
};

const systemDatabases = `datname!~"postgres|template0|template1"`;

const postgresql: Engine = {
  label: "PostgreSQL",
  units: (database) => ({ main: `postgresql@${database.cluster}`, pooler: database.pgbouncerUnit }),
  queries: {
    up: (t) => `max(pg_up{${t}})`,
    versionInfo: (t) => `pg_static{${t}}`,
    version: (labels) => labels.short_version?.replace(/\.0$/, "") ?? null,
    storage: (t) => `sum(pg_database_size_bytes{${t}, ${systemDatabases}})`,
    connections: (t) => `sum(pg_stat_database_numbackends{${t}})`,
    maxConnections: (t) => `max(pg_settings_max_connections{${t}})`,
    databaseSizes: (t) => `sum by (datname) (pg_database_size_bytes{${t}, ${systemDatabases}})`,
    databaseConnections: (t) => `sum by (datname) (pg_stat_database_numbackends{${t}, ${systemDatabases}})`,
    databaseLabel: "datname",
    replicaUp: (t) => `max(pg_up{${t}})`,
    replicaLag: (t) => `max(pg_replication_lag_seconds{${t}})`,
  },
  hasPooler: true,
  hasReplica: true,
  instanceHint: "Postgres cluster id, e.g. 15-main",
};

// Storage is the data volume's usage from node_exporter (live). Per-schema sizes come from the
// exporter's --collect.info_schema.tables; MySQL caches those for up to a day
// (information_schema_stats_expiry), so the list can lag the total. MySQL doesn't report
// connections per schema. MySQL keeps its data in
// /var/lib/mysql on every server we run it on, on its own volume.
const mysql: Engine = {
  label: "MySQL",
  units: () => ({ main: "mysql", pooler: null }),
  queries: {
    up: (t) => `max(mysql_up{${t}})`,
    versionInfo: (t) => `mysql_version_info{${t}}`,
    version: (labels) => labels.version?.split("-")[0] ?? null,
    storage: (_t, database) =>
      `max(node_filesystem_size_bytes{server="${database.server}", mountpoint="/var/lib/mysql"})` +
      ` - max(node_filesystem_avail_bytes{server="${database.server}", mountpoint="/var/lib/mysql"})`,
    connections: (t) => `max(mysql_global_status_threads_connected{${t}})`,
    maxConnections: (t) => `max(mysql_global_variables_max_connections{${t}})`,
    databaseSizes: (t) =>
      `sum by (schema) (mysql_info_schema_table_size{${t}, schema!~"mysql|sys|information_schema|performance_schema"})`,
    databaseConnections: null,
    databaseLabel: "schema",
    replicaUp: null,
    replicaLag: null,
  },
  hasPooler: false,
  hasReplica: false,
  instanceHint: "Instance id, e.g. 8-mysql",
};

export const engines: Record<EngineId, Engine> = { postgresql, mysql };

export const isEngineId = (value: string): value is EngineId => value in engines;

// Rows always carry a known engine (validated on write); fall back to Postgres for old rows.
export const engineOf = (database: TenantDatabase): Engine =>
  isEngineId(database.engine) ? engines[database.engine] : postgresql;
