import { NextResponse } from "next/server";
import { isTeamAdmin, requireAccess } from "@/lib/access";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { requireTenantSession } from "@/lib/auth";
import { getDeploymentLogs, getDeployments } from "@/lib/coolify";

type RouteContext = { params: Promise<{ uuid: string }> };

const notFound = () => NextResponse.json({ message: "That resource was not found." }, { status: 404 });

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;

  try {
    const { uuid } = await context.params;
    // A deployment is looked up by its own id, so for members the caller names the app
    // (?app=<uuid>) and the deployment must appear in that app's recent history.
    if (!isTeamAdmin(session)) {
      const appUuid = new URL(request.url).searchParams.get("app") ?? "";
      if (!/^[a-z0-9]{8,64}$/.test(appUuid)) return notFound();
      const denied = requireAccess(session, "app", appUuid, "view");
      if (denied) return denied;
      const application = {
        uuid: appUuid, name: appUuid, description: "", fqdn: "", gitRepository: "", gitBranch: "", gitCommitSha: "",
        status: "unknown" as const, updatedAt: "", environmentId: null, projectUuid: null, projectName: null,
      };
      const history = await getDeployments(session.tenant.coolifyToken, [application], 100);
      if (!history.some((deployment) => deployment.uuid === uuid)) return notFound();
    }
    return privateJson(await getDeploymentLogs(session.tenant.coolifyToken, uuid));
  } catch (error) {
    return apiErrorResponse(error);
  }
}
