import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { getEnvironmentVariables } from "@/lib/coolify";
import { cachedAppName } from "@/lib/overview-cache";

type RouteContext = { params: Promise<{ uuid: string }> };

// One env value by key (?key=NAME), or every value (?all=1). Every call is audited with the key
// names (never the values), which lets the activity log say exactly which secrets someone saw.
export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const { uuid } = await context.params;
  const denied = requireAccess(session, "app", uuid, "manage");
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const key = params.get("key")?.trim();
  const all = params.get("all") === "1";
  if (!key && !all) return privateJson({ message: "Say which variable to reveal." }, { status: 400 });
  const target = { type: "app", id: uuid, name: cachedAppName(session.tenant.id, uuid) };

  try {
    if (all) {
      const variables = await getEnvironmentVariables(session.tenant.coolifyToken, uuid);
      const keys = variables.map((variable) => variable.key);
      await recordAudit(session, "env.values_revealed_all", target, { keys });
      return privateJson({ values: variables.map((variable) => ({ uuid: variable.uuid, key: variable.key, value: variable.value })) });
    }
    const variable = (await getEnvironmentVariables(session.tenant.coolifyToken, uuid)).find((item) => item.key === key);
    if (!variable) return privateJson({ message: `${key} doesn't exist on this app.` }, { status: 404 });
    await recordAudit(session, "env.value_revealed", target, { key });
    return privateJson({ key, value: variable.value });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
