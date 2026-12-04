import { NextResponse } from "next/server";
import { badRequest, readJson } from "@/lib/admin-api";
import { privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import { requireAdminSession } from "@/lib/auth";
import { deleteUser, getUser, resetUserMfa, resetUserPassword, signOutUser } from "@/lib/users";

type RouteContext = { params: Promise<{ id: string }> };

// POST { action: "reset-password" | "sign-out" | "reset-mfa" }
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;

  const user = getUser((await context.params).id);
  if (!user) return privateJson({ message: "User not found." }, { status: 404 });
  const { action } = await readJson<{ action: string }>(request);

  const target = { type: "user", id: user.id, name: user.email };
  if (action === "reset-password") {
    const password = await resetUserPassword(user.id);
    await recordAudit(session, "admin.user_password_reset", target, null, { tenantId: user.tenantId });
    return privateJson({ message: `New password set for ${user.email}. They were signed out.`, password });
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
