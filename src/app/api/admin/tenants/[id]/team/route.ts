import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { requireAdminSession } from "@/lib/auth";
import { getTeam } from "@/lib/team";
import { getTenant } from "@/lib/tenants";

type RouteContext = { params: Promise<{ id: string }> };

// Same team editor as the client's own Team page, for Codeva admins.
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;
  const tenant = getTenant((await context.params).id);
  if (!tenant) return privateJson({ message: "Client not found." }, { status: 404 });
  try {
    return await getTeam({ tenant, actor: session, selfId: null });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
