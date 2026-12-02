import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { filterByAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { getLatestDeployments } from "@/lib/overview";

export async function GET(): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;

  try {
    const deployments = filterByAccess(session, "app", await getLatestDeployments(session.tenant), (deployment) => deployment.applicationUuid);
    return privateJson({ deployments, refreshedAt: new Date().toISOString() });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
