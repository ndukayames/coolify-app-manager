import { NextResponse } from "next/server";
import { requireTeamAdmin } from "@/lib/access";
import { apiErrorResponse } from "@/lib/api-response";
import { requireTenantSession } from "@/lib/auth";
import { getTeam } from "@/lib/team";

// The caller's team (team admins only): members with their access, and what can be granted.
export async function GET(): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireTeamAdmin(session);
  if (denied) return denied;
  try {
    return await getTeam({ tenant: session.tenant, actor: session, selfId: session.user.id });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
