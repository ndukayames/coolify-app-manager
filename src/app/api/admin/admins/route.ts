import { NextResponse } from "next/server";
import { badRequest, readJson } from "@/lib/admin-api";
import { privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAdminSession } from "@/lib/auth";
import { createUser, emailFailure, listUsers, sendWelcomeEmail, UserError } from "@/lib/users";

export async function GET(): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;
  return privateJson({ admins: listUsers({ role: "admin" }), currentUserId: session.user.id });
}

export async function POST(request: Request): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;
  const body = await readJson<{ email: string; name: string }>(request);
  try {
    const { id } = await createUser({ email: body.email ?? "", name: body.name, role: "admin", tenantId: null });
    await recordAudit(session, "admin.admin_created", { type: "user", id, name: (body.email ?? "").trim().toLowerCase() });
    const email = (body.email ?? "").trim().toLowerCase();
    const failure = await emailFailure(() => sendWelcomeEmail(id));
    return privateJson({
      message: failure
        ? `Admin ${email} created, but the welcome email wasn't sent: ${failure} Use "Resend welcome email" when email is working.`
        : `Admin ${email} created. We emailed them a link to set their password.`,
      emailSent: !failure,
    });
  } catch (error) {
    return badRequest(error instanceof UserError ? error.message : "The admin could not be created.");
  }
}
