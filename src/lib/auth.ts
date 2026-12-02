import { betterAuth } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { writeAudit, type AuditActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { getTenant, type Tenant } from "@/lib/tenants";

type AuthUser = { id: string; email: string; role?: string | null; tenantId?: string | null };

const actorFromUser = (user: AuthUser): AuditActor => ({
  userId: user.id,
  email: user.email,
  role: user.role === "admin" ? "admin" : "client",
  tenantId: user.role === "admin" ? null : user.tenantId ?? null,
});

// A failed sign-in has no session, so the attempted email is looked up to file the event under
// the right client. Unknown emails are still recorded, with no user and no client.
const actorFromEmail = (email: string): AuditActor => {
  const user = db.prepare("SELECT id, email, role, tenantId FROM user WHERE email = ?").get(email) as AuthUser | undefined;
  return user ? actorFromUser(user) : { userId: null, email, role: null, tenantId: null };
};

// BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from the environment by Better Auth.
export const auth = betterAuth({
  database: db,
  emailAndPassword: {
    enabled: true,
    // No self-service accounts: admins create users in /admin (or scripts/) and tie them to a tenant.
    disableSignUp: true,
    minPasswordLength: 12,
  },
  user: {
    additionalFields: {
      // Both are set server-side only, never accepted from the client.
      tenantId: { type: "string", required: false, input: false },
      // "client": a client's developer, scoped to one tenant. "admin": Codeva staff, no tenant,
      // only ever sees /admin.
      role: { type: "string", required: false, defaultValue: "client", input: false },
      // Inside a client: "admin" (team admin: manages members, sees everything) or "member" (sees
      // only the apps and databases granted in lib/access.ts). Null only for Codeva admins.
      teamRole: { type: "string", required: false, input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
  },
  // Audit log for sign-in, sign-out and password changes. Recording never throws.
  hooks: {
    // Sign-out deletes the session, so the user is read before the endpoint runs.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-out") return;
      const session = await getSessionFromCtx(ctx).catch(() => null);
      if (session) writeAudit(actorFromUser(session.user as AuthUser), "auth.sign_out", null, null, ctx.headers ?? null);
    }),
    after: createAuthMiddleware(async (ctx) => {
      const failed = isAPIError(ctx.context.returned);
      const requestHeaders = ctx.headers ?? null;
      if (ctx.path === "/sign-in/email") {
        if (failed) {
          const email = String((ctx.body as { email?: unknown } | undefined)?.email ?? "").trim().toLowerCase().slice(0, 320);
          writeAudit(actorFromEmail(email), "auth.sign_in_failed", null, null, requestHeaders);
        } else if (ctx.context.newSession) {
          writeAudit(actorFromUser(ctx.context.newSession.user as AuthUser), "auth.sign_in", null, null, requestHeaders);
        }
      }
      if (ctx.path === "/change-password" && !failed && ctx.context.session) {
        writeAudit(actorFromUser(ctx.context.session.user as AuthUser), "auth.password_changed", null, null, requestHeaders);
      }
    }),
  },
});

type SessionUser = { id: string; email: string; name: string; tenantId?: string | null; role?: string | null; teamRole?: string | null };

export type TeamRole = "admin" | "member";

const currentUser = async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? (session.user as SessionUser) : null;
};

export type TenantSession = {
  user: { id: string; email: string; name: string; teamRole: TeamRole };
  tenant: Tenant;
};

// Resolves a client user and their tenant. Admins, users with no tenant, and users whose
// tenant was deleted get no access rather than a fallback.
export const getTenantSession = async (): Promise<TenantSession | null> => {
  const user = await currentUser();
  if (!user || user.role === "admin") return null;

  const tenant = user.tenantId ? getTenant(user.tenantId) : null;
  if (!tenant) return null;

  // Anything but an explicit "member" is a team admin, so a missing value never hides apps
  // from an existing user (migrate() backfills it anyway).
  const teamRole: TeamRole = user.teamRole === "member" ? "member" : "admin";
  return { user: { id: user.id, email: user.email, name: user.name, teamRole }, tenant };
};

export const requireTenantSession = async (): Promise<TenantSession | NextResponse> => {
  const session = await getTenantSession();
  if (session) return session;

  return NextResponse.json({ message: "Authentication is required." }, { status: 401 });
};

export type AdminSession = { user: { id: string; email: string; name: string } };

export const getAdminSession = async (): Promise<AdminSession | null> => {
  const user = await currentUser();
  return user?.role === "admin" ? { user: { id: user.id, email: user.email, name: user.name } } : null;
};

// Admin APIs answer 404 to anyone else, so their existence isn't revealed to client users.
export const requireAdminSession = async (): Promise<AdminSession | NextResponse> => {
  const session = await getAdminSession();
  if (session) return session;

  return NextResponse.json({ message: "That resource was not found." }, { status: 404 });
};

export const isAdminSignedIn = async (): Promise<boolean> => (await currentUser())?.role === "admin";
