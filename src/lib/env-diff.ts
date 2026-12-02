import type { EnvironmentVariable } from "@/lib/types";

// Key-name summaries of env changes, for the audit log and (later) version history.
// Only key names leave this module; values are compared in memory and never returned.

export type EnvSummary = { added: string[]; removed: string[]; changed: string[] };

const sameVariable = (left: EnvironmentVariable, right: EnvironmentVariable): boolean =>
  left.value === right.value
  && left.isBuildTime === right.isBuildTime
  && left.isLiteral === right.isLiteral
  && left.isMultiline === right.isMultiline;

// Coolify's bulk save adds or updates the keys it's given and leaves the others alone, so the
// resulting list is the current one with the submitted keys laid over it.
export const mergeEnv = (current: EnvironmentVariable[], submitted: EnvironmentVariable[]): EnvironmentVariable[] => {
  const merged = new Map(current.map((variable) => [variable.key, variable]));
  for (const variable of submitted) {
    const key = variable.key.trim();
    merged.set(key, { ...merged.get(key), ...variable, key, value: variable.value ?? "" });
  }
  return [...merged.values()];
};

export const diffEnv = (before: EnvironmentVariable[], after: EnvironmentVariable[]): EnvSummary => {
  const previous = new Map(before.map((variable) => [variable.key, variable]));
  const next = new Map(after.map((variable) => [variable.key, variable]));
  const sorted = (keys: string[]) => keys.sort((left, right) => left.localeCompare(right));
  return {
    added: sorted([...next.keys()].filter((key) => !previous.has(key))),
    removed: sorted([...previous.keys()].filter((key) => !next.has(key))),
    changed: sorted([...next.entries()]
      .filter(([key, variable]) => previous.has(key) && !sameVariable(previous.get(key) as EnvironmentVariable, variable))
      .map(([key]) => key)),
  };
};

export const isEmptySummary = (summary: EnvSummary): boolean =>
  !summary.added.length && !summary.removed.length && !summary.changed.length;
