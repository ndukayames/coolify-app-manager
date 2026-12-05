import type { TenantDatabase } from "@/lib/databases";
import { engineOf } from "@/lib/engines";
import { promQuery, promQueryRange, type GrafanaToken, type PromMatrix, type PromVector } from "@/lib/grafana";

// Instance figures from the engine's exporter and cAdvisor. The PromQL per engine lives in
// lib/engines.ts. Selectors are built only from the stored row's validated fields
// (lib/databases.ts), never from request input, and always pin the `server` label: instance names
// like "16-main" repeat across servers.

const selector = (server: string, instance: string) => `server="${server}", instance="${instance}"`;

const scalar = (vector: PromVector): number | null => (vector.length ? Number(vector[0].value[1]) : null);

// --- Resource usage (cAdvisor, "cadvisor-db" and "cadvisor-db-standby" jobs) -------------------------------------------
// A client database is one or two systemd services on one server: the engine's own unit
// (postgresql@<cluster>, mysql) and, for Postgres, its PgBouncer. Both are summed into the
// client-facing figure.
// Memory is rss + mapped_file, i.e. the processes' private memory plus shared_buffers. It
// deliberately leaves out the OS file cache that working_set includes (verified against the
// kernel's memory.stat: anon + file_mapped).

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\\\$&");

const usageSelector = (database: TenantDatabase, which: "all" | "database" | "pooler"): string => {
  const { main, pooler } = engineOf(database).units(database);
  const units = [
    which !== "pooler" ? escapeRegex(main) : null,
    which !== "database" && pooler ? escapeRegex(pooler) : null,
  ].filter(Boolean);
  // db-nxt-1, db-shared-1 and db-gdx-1 are scraped as "cadvisor-db-standby" (a name left over
  // from when they were standbys); the rest as "cadvisor-db". Same metrics and labels in both.
  return `job=~"cadvisor-db|cadvisor-db-standby", server="${database.server}", unit=~"${units.join("|")}"`;
};

const cpuQuery = (target: string) => `sum(rate(container_cpu_usage_seconds_total{${target}}[5m]))`;
const memoryQuery = (target: string) =>
  `sum(container_memory_rss{${target}}) + sum(container_memory_mapped_file{${target}})`;

export type ResourceUsage = { cpuCores: number | null; memoryBytes: number | null };

const getUsage = async (target: string, token: GrafanaToken): Promise<ResourceUsage> => {
  const [cpu, memory] = await Promise.all([promQuery(cpuQuery(target), token), promQuery(memoryQuery(target), token)]);
  return { cpuCores: scalar(cpu), memoryBytes: scalar(memory) };
};

const toPoints = (matrix: PromMatrix): [number, number][] =>
  (matrix[0]?.values ?? []).map(([timestamp, value]) => [timestamp, Number(value)]);

// --- Summary (list cards) ---------------------------------------------------------------------

export type DatabaseSummary = {
  up: boolean | null;
  version: string | null;
  storageBytes: number;
  connections: number;
  maxConnections: number | null;
  // Null when there is no cAdvisor data for this database (e.g. its server isn't instrumented).
  cpuCores: number | null;
  memoryBytes: number | null;
};

export const getDatabaseSummary = async (database: TenantDatabase, token?: GrafanaToken): Promise<DatabaseSummary> => {
  const target = selector(database.server, database.exporterInstance);
  const queries = engineOf(database).queries;
  const [up, version, storage, connections, maxConnections, usage] = await Promise.all([
    promQuery(queries.up(target), token),
    promQuery(queries.versionInfo(target), token),
    promQuery(queries.storage(target, database), token),
    promQuery(queries.connections(target), token),
    promQuery(queries.maxConnections(target), token),
    getUsage(usageSelector(database, "all"), token),
  ]);
  const upValue = scalar(up);
  return {
    up: upValue === null ? null : upValue === 1,
    version: version[0] ? queries.version(version[0].metric) : null,
    storageBytes: scalar(storage) ?? 0,
    connections: scalar(connections) ?? 0,
    maxConnections: scalar(maxConnections),
    cpuCores: usage.cpuCores,
    memoryBytes: usage.memoryBytes,
  };
};

// --- Detail (instance page) -------------------------------------------------------------------

export type DatabaseDetail = DatabaseSummary & {
  // connections is null where the engine can't split them per database (MySQL).
  databases: { name: string; sizeBytes: number; connections: number | null }[];
  replica: { up: boolean | null; lagSeconds: number | null } | null;
  // How the combined usage splits between the database and its connection pooler (if any).
  breakdown: { database: ResourceUsage; pooler: ResourceUsage | null };
  // Last 6 hours, combined, for the charts.
  series: { cpuCores: [number, number][]; memoryBytes: [number, number][] };
};

export const getDatabaseDetail = async (database: TenantDatabase, token?: GrafanaToken): Promise<DatabaseDetail> => {
  const target = selector(database.server, database.exporterInstance);
  const queries = engineOf(database).queries;
  const pooler = engineOf(database).units(database).pooler;
  const none = Promise.resolve([] as PromVector);
  const replicaTarget = database.replicaServer && database.replicaInstance
    ? selector(database.replicaServer, database.replicaInstance)
    : null;
  const all = usageSelector(database, "all");
  const end = Math.floor(Date.now() / 1000);
  const start = end - 6 * 3600;

  const [summary, sizes, connections, replicaUp, replicaLag, databaseUsage, poolerUsage, cpuSeries, memorySeries] =
    await Promise.all([
      getDatabaseSummary(database, token),
      queries.databaseSizes ? promQuery(queries.databaseSizes(target), token) : none,
      queries.databaseConnections ? promQuery(queries.databaseConnections(target), token) : none,
      replicaTarget && queries.replicaUp ? promQuery(queries.replicaUp(replicaTarget), token) : none,
      replicaTarget && queries.replicaLag ? promQuery(queries.replicaLag(replicaTarget), token) : none,
      getUsage(usageSelector(database, "database"), token),
      pooler ? getUsage(usageSelector(database, "pooler"), token) : Promise.resolve(null),
      promQueryRange(cpuQuery(all), start, end, 120, token),
      promQueryRange(memoryQuery(all), start, end, 120, token),
    ]);

  const label = queries.databaseLabel;
  const connectionsByDb = new Map(connections.map((sample) => [sample.metric[label], Number(sample.value[1])]));
  const replicaUpValue = scalar(replicaUp);

  return {
    ...summary,
    databases: sizes
      .map((sample) => ({
        name: sample.metric[label],
        sizeBytes: Number(sample.value[1]),
        connections: queries.databaseConnections ? connectionsByDb.get(sample.metric[label]) ?? 0 : null,
      }))
      .sort((left, right) => right.sizeBytes - left.sizeBytes),
    replica: replicaTarget
      ? { up: replicaUpValue === null ? null : replicaUpValue === 1, lagSeconds: scalar(replicaLag) }
      : null,
    breakdown: { database: databaseUsage, pooler: poolerUsage },
    series: { cpuCores: toPoints(cpuSeries), memoryBytes: toPoints(memorySeries) },
  };
};
