import { NextResponse } from "next/server";
import { apiErrorResponse, privateJson } from "@/lib/api-response";
import { accessMap, levelFor } from "@/lib/access";
import { requireTenantSession } from "@/lib/auth";
import { listTenantDatabases, toPublicDatabase } from "@/lib/databases";
import { getDatabaseSummary } from "@/lib/db-metrics";

export async function GET(): Promise<Response> {
  const session = await requireTenantSession();
  if (session instanceof NextResponse) return session;

  try {
    const access = accessMap(session);
    const visible = listTenantDatabases(session.tenant.id).filter((database) => levelFor(access, "database", database.id) !== null);
    const databases = await Promise.all(
      visible.map(async (database) => ({
        ...toPublicDatabase(database),
        access: levelFor(access, "database", database.id),
        ...(await getDatabaseSummary(database, session.tenant.grafanaToken)),
      })),
    );
    return privateJson({ databases, refreshedAt: new Date().toISOString() });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
