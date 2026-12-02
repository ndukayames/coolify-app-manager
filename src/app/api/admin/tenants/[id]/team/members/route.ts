import { NextResponse } from "next/server";
import { privateJson } from "@/lib/api-response";
import { requireAdminSession } from "@/lib/auth";
import { addMember } from "@/lib/team";
import { getTenant } from "@/lib/tenants";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;
  const tenant = getTenant((await context.params).id);
  if (!tenant) return privateJson({ message: "Client not found." }, { status: 404 });
  return addMember({ tenant, actor: session, selfId: null }, request);
}
