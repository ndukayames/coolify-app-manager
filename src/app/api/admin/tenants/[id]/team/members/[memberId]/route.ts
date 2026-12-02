import { NextResponse } from "next/server";
import { privateJson } from "@/lib/api-response";
import { requireAdminSession, type AdminSession } from "@/lib/auth";
import { memberAction, removeMember, updateMember, type TeamContext } from "@/lib/team";
import { getTenant } from "@/lib/tenants";

type RouteContext = { params: Promise<{ id: string; memberId: string }> };

const resolve = async (context: RouteContext): Promise<{ team: TeamContext; memberId: string } | Response> => {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;
  const { id, memberId } = await context.params;
  const tenant = getTenant(id);
  if (!tenant) return privateJson({ message: "Client not found." }, { status: 404 });
  return { team: { tenant, actor: session as AdminSession, selfId: null }, memberId };
};

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  const resolved = await resolve(context);
  if (resolved instanceof Response) return resolved;
  return updateMember(resolved.team, resolved.memberId, request);
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const resolved = await resolve(context);
  if (resolved instanceof Response) return resolved;
  return memberAction(resolved.team, resolved.memberId, request);
}

export async function DELETE(_request: Request, context: RouteContext): Promise<Response> {
  const resolved = await resolve(context);
  if (resolved instanceof Response) return resolved;
  return removeMember(resolved.team, resolved.memberId);
}
