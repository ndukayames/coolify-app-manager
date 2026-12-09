import { NextResponse } from "next/server";
import { badRequest, readJson } from "@/lib/admin-api";
import { privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAdminSession } from "@/lib/auth";
import { getTenant } from "@/lib/tenants";
import { createUser, emailFailure, sendWelcomeEmail, UserError } from "@/lib/users";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;

  const tenant = getTenant((await context.params).id);
  if (!tenant) return privateJson({ message: "Client not found." }, { status: 404 });
  const body = await readJson<{ email: string; name: string }>(request);

  try {
    const { id } = await createUser({ email: body.email ?? "", name: body.name, role: "client", tenantId: tenant.id });
    await recordAudit(session, "admin.user_created", { type: "user", id, name: (body.email ?? "").trim().toLowerCase() }, null, { tenantId: tenant.id });
    const email = (body.email ?? "").trim().toLowerCase();
    const failure = await emailFailure(() => sendWelcomeEmail(id));
    return privateJson({
      message: failure
        ? `User ${email} created, but the welcome email wasn't sent: ${failure} Use "Resend welcome email" when email is working.`
        : `User ${email} created. We emailed them a link to set their password.`,
      emailSent: !failure,
    });
  } catch (error) {
    return badRequest(error instanceof UserError ? error.message : "The user could not be created.");
  }
}
