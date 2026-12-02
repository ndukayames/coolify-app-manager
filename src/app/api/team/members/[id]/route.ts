import { NextResponse } from "next/server";
import { requireTeamAdmin } from "@/lib/access";
import { requireTenantSession, type TenantSession } from "@/lib/auth";
import { memberAction, removeMember, updateMember } from "@/lib/team";

type RouteContext = { params: Promise<{ id: string }> };

const teamContext = (session: TenantSession) => ({ tenant: session.tenant, actor: session, selfId: session.user.id });

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireTeamAdmin(session);
  if (denied) return denied;
  return updateMember(teamContext(session), (await context.params).id, request);
}

// { action: "reset-password" | "sign-out" }
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireTeamAdmin(session);
  if (denied) return denied;
  return memberAction(teamContext(session), (await context.params).id, request);
}

export async function DELETE(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const denied = requireTeamAdmin(session);
  if (denied) return denied;
  return removeMember(teamContext(session), (await context.params).id);
}
