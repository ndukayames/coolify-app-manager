import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { requireAccess } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { listVersions } from "@/lib/env-versions";

type RouteContext = { params: Promise<{ uuid: string }> };

// Saved env versions for one app, newest first. Key names only, never values.
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  const { uuid } = await context.params;
  const denied = requireAccess(session, "app", uuid, "manage");
  if (denied) return denied;

  try {
    return privateJson({ versions: listVersions(session.tenant.id, uuid) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
