import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { accessMap, filterByAccess, levelFor } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { getApplications } from "@/lib/coolify";
import { getUsageSummary } from "@/lib/usage";

export async function GET(): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;

  try {
    // The app list comes from the tenant's own Coolify token, so only their apps are measured.
    const apps = filterByAccess(session, "app", await getApplications(session.tenant.coolifyToken), (app) => app.uuid);
    const access = accessMap(session);
    return privateJson(await getUsageSummary(
      session.tenant,
      apps.map(({ uuid, name }) => ({ uuid, name })),
      (id) => levelFor(access, "database", id) !== null,
    ));
  } catch (error) {
    return apiErrorResponse(error);
  }
}
