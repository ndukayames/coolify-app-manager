import type { EnvironmentVariable } from "@/lib/types";

// Env values leave the server masked. A client gets one real value at a time through the
// reveal endpoint, which is audited with the key name. Shared by server and browser.

export const ENV_MASK = "••••••••";

export const maskVariables = (variables: EnvironmentVariable[]): EnvironmentVariable[] =>
  variables.map((variable) => ({
    ...variable,
    value: variable.value ? ENV_MASK : "",
    hasValue: Boolean(variable.value),
  }));

// Replaces every submitted value that is still the mask (or flagged unchanged) with the
// current value from Coolify, matched by uuid and then by key. The mask is never saved:
// a masked value with nothing to keep is an error.
export const unmaskVariables = (
  submitted: EnvironmentVariable[],
  current: EnvironmentVariable[],
): EnvironmentVariable[] => {
  const byUuid = new Map(current.filter((variable) => variable.uuid).map((variable) => [variable.uuid as string, variable]));
  const byKey = new Map(current.map((variable) => [variable.key, variable]));
  return submitted.map((submittedVariable) => {
    const { unchanged, ...variable } = submittedVariable;
    delete variable.hasValue;
    if (!unchanged && variable.value !== ENV_MASK) return variable;
    const existing = (variable.uuid && byUuid.get(variable.uuid)) || byKey.get(variable.key.trim());
    if (!existing) throw new Error(`${variable.key} has a hidden value but no current value to keep. Enter a value.`);
    return { ...variable, value: existing.value };
  });
};
