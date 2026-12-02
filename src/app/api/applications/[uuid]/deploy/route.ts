import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { deployApplication } from "@/lib/coolify";
import { cachedAppName, invalidateOverview } from "@/lib/overview-cache";

type RouteContext = { params: Promise<{ uuid: string }> };

export async function POST(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireAccess(session, "app", (await context.params).uuid, "manage");
  if (denied) return denied;

  try {
    const { uuid } = await context.params;
    const { deployment_uuid: deploymentUuid } = await deployApplication(session.tenant.coolifyToken, uuid);
    invalidateOverview(session.tenant.id);
    await recordAudit(session, "app.deployed", { type: "app", id: uuid, name: cachedAppName(session.tenant.id, uuid) }, { deploymentUuid });
    return privateJson({ message: "Deployment queued.", deploymentUuid });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
