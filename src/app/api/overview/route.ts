import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { accessMap, levelFor } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { getAppsOverview } from "@/lib/overview";

export async function GET(): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;

  try {
    const overview = await getAppsOverview(session.tenant);
    // Members only see granted apps, and only the projects and environments that hold them.
    const access = accessMap(session);
    const applications = overview.applications
      .map((application) => ({ ...application, access: levelFor(access, "app", application.uuid) }))
      .filter((application) => application.access !== null);
    const environmentIds = new Set(applications.map((application) => application.environmentId));
    const projects = access === null ? overview.projects : overview.projects
      .map((project) => ({ ...project, environments: project.environments.filter((environment) => environmentIds.has(environment.id)) }))
      .filter((project) => project.environments.length);
    return privateJson({
      applications,
      projects,
      instanceName: session.tenant.name,
      teamRole: session.user.teamRole,
      refreshedAt: new Date().toISOString(),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
