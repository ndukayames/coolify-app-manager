import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { diffEnv, type EnvSummary } from "@/lib/env-diff";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import type { EnvironmentVariable } from "@/lib/types";

// Env version history. Every Console save stores the full list (encrypted) so it can be restored.
// Changes made directly in Coolify are caught before the next save or restore and stored as an
// "external" version, so history never silently skips them and a restore never hides them.

export const MAX_VERSIONS_PER_APP = 50;

export type VersionReason = "save" | "restore" | "baseline" | "external";
export type Actor = { id: string; email: string };

type StoredVariable = Pick<EnvironmentVariable, "key" | "value" | "isBuildTime" | "isLiteral" | "isMultiline">;

export type EnvVersion = {
  id: string;
  createdAt: string;
  createdByEmail: string;
  reason: VersionReason;
  restoredFrom: string | null;
  summary: EnvSummary;
};

type Row = {
  id: string;
  created_at: string;
  created_by_email: string;
  reason: VersionReason;
  restored_from: string | null;
  snapshot: string;
  summary: string;
};

const normalize = (variables: EnvironmentVariable[]): StoredVariable[] =>
  variables
    .map(({ key, value, isBuildTime, isLiteral, isMultiline }) => ({ key, value: value ?? "", isBuildTime, isLiteral, isMultiline }))
    .sort((left, right) => left.key.localeCompare(right.key));

const toVariables = (stored: StoredVariable[]): EnvironmentVariable[] =>
  stored.map((variable) => ({ ...variable, isPreview: false }));

const sameList = (left: EnvironmentVariable[], right: EnvironmentVariable[]): boolean =>
  JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));

const toVersion = (row: Row): EnvVersion => ({
  id: row.id,
  createdAt: row.created_at,
  createdByEmail: row.created_by_email,
  reason: row.reason,
  restoredFrom: row.restored_from,
  summary: JSON.parse(row.summary) as EnvSummary,
});

const latestRow = (tenantId: string, appUuid: string): Row | undefined =>
  db.prepare("SELECT * FROM env_version WHERE tenant_id = ? AND app_uuid = ? ORDER BY seq DESC LIMIT 1").get(tenantId, appUuid) as Row | undefined;

const readSnapshot = (row: Row): EnvironmentVariable[] => toVariables(JSON.parse(decryptSecret(row.snapshot)) as StoredVariable[]);

export const addVersion = (input: {
  tenantId: string;
  appUuid: string;
  actor: Actor | null;
  actorLabel?: string;
  reason: VersionReason;
  restoredFrom?: string | null;
  variables: EnvironmentVariable[];
  summary: EnvSummary;
}): string => {
  const id = randomUUID();
  db.transaction(() => {
    db.prepare(`INSERT INTO env_version (id, tenant_id, app_uuid, created_by, created_by_email, reason, restored_from, snapshot, summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, input.tenantId, input.appUuid, input.actor?.id ?? null, input.actor?.email ?? input.actorLabel ?? "Unknown",
      input.reason, input.restoredFrom ?? null, encryptSecret(JSON.stringify(normalize(input.variables))), JSON.stringify(input.summary),
    );
    db.prepare(`DELETE FROM env_version WHERE tenant_id = ? AND app_uuid = ? AND seq NOT IN (
      SELECT seq FROM env_version WHERE tenant_id = ? AND app_uuid = ? ORDER BY seq DESC LIMIT ?)`)
      .run(input.tenantId, input.appUuid, input.tenantId, input.appUuid, MAX_VERSIONS_PER_APP);
  })();
  return id;
};

// Call with Coolify's current list before any save or restore. Stores the first-ever list as a
// baseline, or the current list as "external" when it differs from the latest version.
export const recordCurrentState = (tenantId: string, appUuid: string, current: EnvironmentVariable[]): void => {
  const latest = latestRow(tenantId, appUuid);
  if (!latest) {
    addVersion({ tenantId, appUuid, actor: null, actorLabel: "Before history started", reason: "baseline", variables: current, summary: { added: [], removed: [], changed: [] } });
    return;
  }
  const previous = readSnapshot(latest);
  if (sameList(previous, current)) return;
  addVersion({ tenantId, appUuid, actor: null, actorLabel: "Outside the Console", reason: "external", variables: current, summary: diffEnv(previous, current) });
};

export const listVersions = (tenantId: string, appUuid: string): EnvVersion[] =>
  (db.prepare("SELECT * FROM env_version WHERE tenant_id = ? AND app_uuid = ? ORDER BY seq DESC").all(tenantId, appUuid) as Row[]).map(toVersion);

// Null when the version doesn't exist or belongs to another tenant or app.
export const getVersion = (tenantId: string, appUuid: string, id: string): { version: EnvVersion; variables: EnvironmentVariable[] } | null => {
  const row = db.prepare("SELECT * FROM env_version WHERE tenant_id = ? AND app_uuid = ? AND id = ?").get(tenantId, appUuid, id) as Row | undefined;
  return row ? { version: toVersion(row), variables: readSnapshot(row) } : null;
};
