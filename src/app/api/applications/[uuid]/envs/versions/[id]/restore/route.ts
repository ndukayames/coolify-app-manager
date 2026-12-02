import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { CoolifyApiError, getEnvironmentVariables, updateEnvironmentVariables } from "@/lib/coolify";
import { diffEnv, isEmptySummary, mergeEnv } from "@/lib/env-diff";
import { addVersion, getVersion, recordCurrentState } from "@/lib/env-versions";
import { cachedAppName } from "@/lib/overview-cache";

type RouteContext = { params: Promise<{ uuid: string; id: string }> };

// Writes a saved version's values back to Coolify. Keys added after that version are kept (the
// Console never deletes variables). Does not redeploy; the drawer offers that separately.
export async function POST(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const { uuid, id } = await context.params;
  const denied = requireAccess(session, "app", uuid, "manage");
  if (denied) return denied;

  try {
    const found = getVersion(session.tenant.id, uuid, id);
    if (!found) return privateJson({ message: "That version was not found." }, { status: 404 });

    const current = await getEnvironmentVariables(session.tenant.coolifyToken, uuid);
    recordCurrentState(session.tenant.id, uuid, current);
    if (isEmptySummary(diffEnv(current, mergeEnv(current, found.variables)))) {
      return privateJson({ message: "The current values already match that version." });
    }

    try {
      await updateEnvironmentVariables(session.tenant.coolifyToken, uuid, found.variables);
    } catch (saveError) {
      if (saveError instanceof CoolifyApiError && saveError.fieldErrors?.length) {
        return privateJson({ message: `The version was not restored: ${saveError.fieldErrors.join(" ")}` }, { status: 400 });
      }
      throw saveError;
    }

    let after = mergeEnv(current, found.variables);
    try {
      after = await getEnvironmentVariables(session.tenant.coolifyToken, uuid);
    } catch {
      // Fall back to the computed list; the next save's external check corrects any drift.
    }
    const summary = diffEnv(current, after);
    addVersion({ tenantId: session.tenant.id, appUuid: uuid, actor: { id: session.user.id, email: session.user.email }, reason: "restore", restoredFrom: id, variables: after, summary });
    await recordAudit(session, "env.restored", { type: "app", id: uuid, name: cachedAppName(session.tenant.id, uuid) }, { ...summary, versionId: id });
    return privateJson({ message: "Version restored. Redeploy to apply it." });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
