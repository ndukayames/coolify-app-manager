import { NextResponse } from "next/server";
import { privateJson } from "@/lib/api-response";
import { listAuditEvents, readAuditQuery } from "@/lib/audit";
import { requireAdminSession } from "@/lib/auth";

// Every event, newest first. ?tenantId= narrows to one client; ?app= and ?before= as for clients.
export async function GET(request: Request): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;

  return privateJson(listAuditEvents(readAuditQuery(request)));
}
