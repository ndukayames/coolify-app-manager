import { NextResponse } from "next/server";
import { badRequest, readJson } from "@/lib/admin-api";
import { privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAdminSession } from "@/lib/auth";
import { deleteUser, emailFailure, getUser, resetUserMfa, resetUserPassword, sendWelcomeEmail, signOutUser } from "@/lib/users";

type RouteContext = { params: Promise<{ id: string }> };

// POST { action: "reset-password" | "resend-welcome" | "sign-out" | "reset-mfa" }
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;

  const user = getUser((await context.params).id);
  if (!user) return privateJson({ message: "User not found." }, { status: 404 });
  const { action } = await readJson<{ action: string }>(request);

  const target = { type: "user", id: user.id, name: user.email };
  if (action === "reset-password") {
    const failure = await emailFailure(() => resetUserPassword(user.id));
    await recordAudit(session, "admin.user_password_reset", target, null, { tenantId: user.tenantId });
    return failure
      ? privateJson({ message: `${user.email}'s password was reset and they were signed out, but the email wasn't sent: ${failure} Try again when email is working.` }, { status: 502 })
      : privateJson({ message: `${user.email}'s password was reset and they were signed out. We emailed them a link to choose a new one.` });
  }
  if (action === "resend-welcome") {
    if (user.mfaEnabled) return badRequest(`${user.email} has already set up their account. Use "Reset password" instead.`);
    const failure = await emailFailure(() => sendWelcomeEmail(user.id));
    if (failure) return privateJson({ message: `The welcome email wasn't sent: ${failure}` }, { status: 502 });
    await recordAudit(session, "admin.user_welcome_resent", target, null, { tenantId: user.tenantId });
    return privateJson({ message: `We emailed ${user.email} a new link to set their password. Older links no longer work.` });
  }
  if (action === "sign-out") {
    await signOutUser(user.id);
    await recordAudit(session, "admin.user_signed_out", target, null, { tenantId: user.tenantId });
    return privateJson({ message: `${user.email} was signed out everywhere.` });
  }
  if (action === "reset-mfa") {
    // Another admin has to do it, so one stolen admin session can't remove its own second factor.
    if (user.id === session.user.id) return badRequest("You can't reset your own two-step sign-in. Ask another admin.");
    await resetUserMfa(user.id);
    await recordAudit(session, "admin.user_mfa_reset", target, null, { tenantId: user.tenantId });
    return privateJson({ message: `Two-step sign-in was reset for ${user.email}. They were signed out and will set it up again when they next sign in.` });
  }
  return badRequest("Unknown action.");
}

export async function DELETE(_request: Request, context: RouteContext): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;

  const user = getUser((await context.params).id);
  if (!user) return privateJson({ message: "User not found." }, { status: 404 });
  if (user.id === session.user.id) return badRequest("You can't remove your own account.");
  deleteUser(user.id);
  await recordAudit(session, "admin.user_deleted", { type: "user", id: user.id, name: user.email }, null, { tenantId: user.tenantId });
  return privateJson({ message: `${user.email} was removed.` });
}
