import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { getVersion } from "@/lib/env-versions";
import { cachedAppName } from "@/lib/overview-cache";

type RouteContext = { params: Promise<{ uuid: string; id: string }> };

// One value from a saved version (?key=NAME). Audited with the key name and version id.
export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const { uuid, id } = await context.params;
  const denied = requireAccess(session, "app", uuid, "manage");
  if (denied) return denied;

  const key = new URL(request.url).searchParams.get("key")?.trim();
  if (!key) return privateJson({ message: "Say which variable to reveal." }, { status: 400 });

  try {
    const found = getVersion(session.tenant.id, uuid, id);
    if (!found) return privateJson({ message: "That version was not found." }, { status: 404 });
    const variable = found.variables.find((item) => item.key === key);
    if (!variable) return privateJson({ message: `${key} isn't in that version.` }, { status: 404 });
    await recordAudit(session, "env.value_revealed", { type: "app", id: uuid, name: cachedAppName(session.tenant.id, uuid) }, { key, versionId: id });
    return privateJson({ key, value: variable.value });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
