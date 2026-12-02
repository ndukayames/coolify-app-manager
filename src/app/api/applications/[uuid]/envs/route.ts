import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { CoolifyApiError, deployApplication, getEnvironmentVariables, updateEnvironmentVariables } from "@/lib/coolify";
import { diffEnv, mergeEnv } from "@/lib/env-diff";
import { maskVariables, unmaskVariables } from "@/lib/env-mask";
import { addVersion, recordCurrentState } from "@/lib/env-versions";
import { cachedAppName, invalidateOverview } from "@/lib/overview-cache";
import type { EnvironmentVariable } from "@/lib/types";

type RouteContext = { params: Promise<{ uuid: string }> };

// Mirrors the upstream rules for each variable, so a rejected save names the variable at fault
// instead of failing the whole batch with no detail. Returns a message, or null when all pass.
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const BOOLEAN_FIELDS = ["isPreview", "isBuildTime", "isLiteral", "isMultiline"] as const;

const findInvalidVariable = (variables: unknown[]): string | null => {
  for (const [index, entry] of variables.entries()) {
    const variable = entry as Partial<EnvironmentVariable> | null;
    const position = `Variable ${index + 1}`;
    if (!variable || typeof variable !== "object") return `${position} is not valid.`;

    const key = typeof variable.key === "string" ? variable.key.trim() : "";
    if (!key) return `${position} needs a key.`;
    if (key.length > 255) return `${position} has a key longer than 255 characters.`;
    if (!KEY_PATTERN.test(key)) {
      return `${key} is not a valid name. Use letters, digits, underscores or dots, and do not start with a digit.`;
    }
    if (variable.value !== undefined && variable.value !== null && typeof variable.value !== "string") {
      return `${key} must have a text value.`;
    }
    if (variable.unchanged !== undefined && typeof variable.unchanged !== "boolean") return `${key} has an invalid setting.`;
    for (const field of BOOLEAN_FIELDS) {
      if (variable[field] !== undefined && typeof variable[field] !== "boolean") return `${key} has an invalid setting.`;
    }
  }
  return null;
};

const appTarget = (tenantId: string, uuid: string) => ({ type: "app", id: uuid, name: cachedAppName(tenantId, uuid) });

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireAccess(session, "app", (await context.params).uuid, "manage");
  if (denied) return denied;

  try {
    const { uuid } = await context.params;
    const variables = await getEnvironmentVariables(session.tenant.coolifyToken, uuid);
    await recordAudit(session, "env.viewed", appTarget(session.tenant.id, uuid));
    // Values stay on the server; the drawer reveals them one at a time (envs/reveal, audited).
    return privateJson(maskVariables(variables));
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireAccess(session, "app", (await context.params).uuid, "manage");
  if (denied) return denied;

  try {
    const { variables, redeploy } = (await request.json()) as {
      variables?: EnvironmentVariable[];
      redeploy?: boolean;
    };

    if (!Array.isArray(variables)) {
      return privateJson({ message: "Environment variables are required." }, { status: 400 });
    }

    const problem = findInvalidVariable(variables);
    if (problem) return privateJson({ message: problem }, { status: 400 });

    const { uuid } = await context.params;
    const target = appTarget(session.tenant.id, uuid);
    // Read first so the audit event can name the keys that changed (names only, never values).
    const before = await getEnvironmentVariables(session.tenant.coolifyToken, uuid);
    let resolved: EnvironmentVariable[];
    try {
      resolved = unmaskVariables(variables, before);
    } catch (maskError) {
      return privateJson({ message: (maskError as Error).message }, { status: 400 });
    }
    // History: catch any change made outside the Console before this save (or store a baseline).
    // History problems are logged, never allowed to block the save itself.
    try {
      recordCurrentState(session.tenant.id, uuid, before);
    } catch (historyError) {
      console.error(`Env history (before save) for ${uuid}: ${(historyError as Error).message}`);
    }
    try {
      await updateEnvironmentVariables(session.tenant.coolifyToken, uuid, resolved);
    } catch (saveError) {
      if (saveError instanceof CoolifyApiError && saveError.fieldErrors?.length) {
        return privateJson(
          { message: `Environment variables were not saved: ${saveError.fieldErrors.join(" ")}` },
          { status: 400 },
        );
      }
      throw saveError;
    }
    let after = mergeEnv(before, resolved);
    try {
      after = await getEnvironmentVariables(session.tenant.coolifyToken, uuid);
    } catch {
      // Fall back to the computed list; the next save's external check corrects any drift.
    }
    const summary = diffEnv(before, after);
    try {
      addVersion({ tenantId: session.tenant.id, appUuid: uuid, actor: { id: session.user.id, email: session.user.email }, reason: "save", variables: after, summary });
    } catch (historyError) {
      console.error(`Env history (save) for ${uuid}: ${(historyError as Error).message}`);
    }
    await recordAudit(session, "env.updated", target, summary);

    if (redeploy === true) {
      try {
        await deployApplication(session.tenant.coolifyToken, uuid);
      } catch (deployError) {
        const detail = deployError instanceof CoolifyApiError ? ` ${deployError.message}` : "";
        return privateJson(
          { message: `Environment variables were saved, but deployment could not be queued.${detail}` },
          { status: deployError instanceof CoolifyApiError ? deployError.status : 500 },
        );
      }

      invalidateOverview(session.tenant.id);
      await recordAudit(session, "app.redeployed_after_env", target);
      return privateJson({ message: "Environment variables saved and deployment queued." });
    }

    return privateJson({ message: "Environment variables saved." });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
