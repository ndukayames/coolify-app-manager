import { NextResponse } from "next/server";
import { requireTeamAdmin } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { addMember } from "@/lib/team";

export async function POST(request: Request): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireTeamAdmin(session);
  if (denied) return denied;
  return addMember({ tenant: session.tenant, actor: session, selfId: session.user.id }, request);
}
