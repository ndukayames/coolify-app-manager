import { NextResponse } from "next/server";
import { privateJson } from "@/lib/api-response";
import { listAuditEvents, readAuditQuery } from "@/lib/audit";
import { requireTeamAdmin } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";

// The signed-in client's own activity, newest first. ?app=<uuid> filters to one app;
// ?before=<seq> pages back. The tenant filter comes from the session, never the query.
export async function GET(request: Request): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;
  // The whole account's activity, so team admins only.
  const denied = requireTeamAdmin(session);
  if (denied) return denied;

  const query = readAuditQuery(request);
  const page = listAuditEvents({ ...query, tenantId: session.tenant.id });
  // Codeva staff actions on the account are shown, but not who at Codeva or from where.
  const events = page.events.map((event) => event.role === "admin"
    ? { ...event, userId: null, userEmail: "Codeva", ip: null, userAgent: null }
    : event);
  return privateJson({ ...page, events });
}
