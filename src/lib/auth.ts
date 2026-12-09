import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { writeAudit, type AuditActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { allowResetEmail, clearResetTokens, LINK_HOURS, sendPasswordEmail, type LinkUser } from "@/lib/password-email";
import { getTenant, type Tenant } from "@/lib/tenants";

type AuthUser = { id: string; email: string; role?: string | null; tenantId?: string | null; twoFactorEnabled?: boolean | null };

// Two-step sign-in (TOTP) is required for every user. Only these plugin routes are used:
// enable (setup), verify-totp (setup and sign-in) and verify-backup-code (sign-in).
// The rest would let a user switch it off, read the secret again or skip it, so they're closed.
const CLOSED_TWO_FACTOR_PATHS = new Set([
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
]);
const VERIFY_PATHS = new Set(["/two-factor/verify-totp", "/two-factor/verify-backup-code"]);
const TWO_FACTOR_COOKIE = "two_factor";

// A wrong code at sign-in has no session yet: the user is found through the signed two-factor
// cookie that the password step set. During setup the session gives the user.
const actorForTwoFactor = async (ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]): Promise<AuditActor> => {
  const unknown: AuditActor = { userId: null, email: null, role: null, tenantId: null };
  try {
    const session = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
    if (session) return actorFromUser(session.user as AuthUser);
    const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE);
    const token = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    const challenge = token ? await ctx.context.internalAdapter.findVerificationValue(token) : null;
    const user = challenge
      ? (db.prepare("SELECT id, email, role, tenantId FROM user WHERE id = ?").get(challenge.value) as AuthUser | undefined)
      : undefined;
    return user ? actorFromUser(user) : unknown;
  } catch {
    return unknown;
  }
};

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
    // "Forgot password" on the sign-in page. Better Auth answers the same way whether or not the
    // email has an account; the email goes out in the background so the reply time doesn't tell
    // either. Welcome and admin-reset links are made in lib/users.ts and use the same token.
    resetPasswordTokenExpiresIn: LINK_HOURS.reset * 3600,
    sendResetPassword: async ({ user, token }) => {
      const linkUser = user as LinkUser;
      if (!allowResetEmail(linkUser.id)) {
        clearResetTokens(linkUser.id);
        return;
      }
      clearResetTokens(linkUser.id, token);
      void sendPasswordEmail(linkUser, token, "reset").catch(() => {});
    },
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }, request) => {
      clearResetTokens(user.id);
      writeAudit(actorFromUser(user as AuthUser), "auth.password_reset", null, null, request?.headers ?? null);
    },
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
  plugins: [
    twoFactor({
      // The name shown in the user's authenticator app.
      issuer: "Codeva Console",
      // A user can't switch two-step sign-in off, so these stay closed (see CLOSED_TWO_FACTOR_PATHS).
      // Built in: 5 wrong codes end a sign-in attempt; 10 in a row lock the account for 15 minutes.
    }),
  ],
  advanced: {
    ipAddress: {
      // All public traffic comes through Cloudflare, which puts the visitor's IP in this header.
      // Without it, rate limits would count every visitor as the same address.
      ipAddressHeaders: ["cf-connecting-ip"],
    },
  },
  // Audit log for sign-in, sign-out, password changes and two-step sign-in. Recording never throws.
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (CLOSED_TWO_FACTOR_PATHS.has(ctx.path)) throw new APIError("NOT_FOUND");
      const body = (ctx.body ?? {}) as { trustDevice?: unknown; method?: unknown };
      // "Trust this device" would skip the code for 30 days; it isn't offered.
      if (VERIFY_PATHS.has(ctx.path) && body.trustDevice) {
        throw new APIError("BAD_REQUEST", { message: "Remembering a device isn't allowed." });
      }
      // Only app codes (TOTP). The plugin's email-code method would switch the flag on without one.
      if (ctx.path === "/two-factor/enable" && body.method !== undefined && body.method !== "totp") {
        throw new APIError("BAD_REQUEST", { message: "Only authenticator app codes are supported." });
      }
      // Sign-out deletes the session, so the user is read before the endpoint runs.
      if (ctx.path === "/sign-out") {
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session) writeAudit(actorFromUser(session.user as AuthUser), "auth.sign_out", null, null, ctx.headers ?? null);
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      const failed = isAPIError(ctx.context.returned);
      const requestHeaders = ctx.headers ?? null;
      if (ctx.path === "/sign-in/email") {
        if (failed) {
          const email = String((ctx.body as { email?: unknown } | undefined)?.email ?? "").trim().toLowerCase().slice(0, 320);
          writeAudit(actorFromEmail(email), "auth.sign_in_failed", null, null, requestHeaders);
        } else if (ctx.context.newSession) {
          // Only users who haven't set up two-step sign-in yet get a session from the password alone.
          writeAudit(actorFromUser(ctx.context.newSession.user as AuthUser), "auth.sign_in", null, { mfa: false }, requestHeaders);
        }
      }
      if (ctx.path === "/request-password-reset" && !failed) {
        const email = String((ctx.body as { email?: unknown } | undefined)?.email ?? "").trim().toLowerCase().slice(0, 320);
        writeAudit(actorFromEmail(email), "auth.password_reset_requested", null, null, requestHeaders);
      }
      if (ctx.path === "/two-factor/enable") {
        // The response carries the new secret and the backup codes.
        ctx.setHeader("Cache-Control", "no-store");
      }
      if (VERIFY_PATHS.has(ctx.path)) {
        const method = ctx.path === "/two-factor/verify-backup-code" ? "backup_code" : "app";
        if (failed) {
          writeAudit(await actorForTwoFactor(ctx), "auth.mfa_failed", null, { method }, requestHeaders);
        } else if (ctx.context.newSession) {
          // A code sent with a session is the setup confirmation; without one it finishes a sign-in.
          const action = ctx.context.session ? "auth.mfa_enabled" : "auth.sign_in";
          writeAudit(actorFromUser(ctx.context.newSession.user as AuthUser), action, null, action === "auth.sign_in" ? { mfa: method } : null, requestHeaders);
        }
      }
      if (ctx.path === "/change-password" && !failed && ctx.context.session) {
        writeAudit(actorFromUser(ctx.context.session.user as AuthUser), "auth.password_changed", null, null, requestHeaders);
      }
    }),
  },
});

type SessionUser = {
  id: string;
  email: string;
  name: string;
  tenantId?: string | null;
  role?: string | null;
  teamRole?: string | null;
  twoFactorEnabled?: boolean | null;
};

export type TeamRole = "admin" | "member";

const currentUser = async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? (session.user as SessionUser) : null;
};

export type TenantSession = {
  user: { id: string; email: string; name: string; teamRole: TeamRole };
  tenant: Tenant;
};

// Resolves a client user and their tenant. Admins, users with no tenant, users whose tenant was
// deleted, and users who haven't set up two-step sign-in get no access rather than a fallback.
export const getTenantSession = async (): Promise<TenantSession | null> => {
  const user = await currentUser();
  if (!user || user.role === "admin" || !user.twoFactorEnabled) return null;

  const tenant = user.tenantId ? getTenant(user.tenantId) : null;
  if (!tenant) return null;

  // Anything but an explicit "member" is a team admin, so a missing value never hides apps
  // from an existing user (migrate() backfills it anyway).
  const teamRole: TeamRole = user.teamRole === "member" ? "member" : "admin";
  return { user: { id: user.id, email: user.email, name: user.name, teamRole }, tenant };
};

// A signed-in user who still has to set up two-step sign-in. They may only reach the setup page
// and the plugin's setup endpoints; everything else answers 403 (APIs) or shows setup (pages).
export type MfaSetupUser = { email: string; role: "admin" | "client" };

export const getMfaSetupUser = async (): Promise<MfaSetupUser | null> => {
  const user = await currentUser();
  if (!user || user.twoFactorEnabled) return null;
  if (user.role === "admin") return { email: user.email, role: "admin" };
  // A client user whose client was deleted has no access at all, setup included.
  return user.tenantId && getTenant(user.tenantId) ? { email: user.email, role: "client" } : null;
};

const mfaSetupRequired = () =>
  NextResponse.json({ message: "Set up two-factor authentication to continue." }, { status: 403 });

export const requireTenantSession = async (): Promise<TenantSession | NextResponse> => {
  const session = await getTenantSession();
  if (session) return session;

  if ((await getMfaSetupUser())?.role === "client") return mfaSetupRequired();
  return NextResponse.json({ message: "Authentication is required." }, { status: 401 });
};

export type AdminSession = { user: { id: string; email: string; name: string } };

export const getAdminSession = async (): Promise<AdminSession | null> => {
  const user = await currentUser();
  return user?.role === "admin" && user.twoFactorEnabled ? { user: { id: user.id, email: user.email, name: user.name } } : null;
};

// Admin APIs answer 404 to anyone else, so their existence isn't revealed to client users.
export const requireAdminSession = async (): Promise<AdminSession | NextResponse> => {
  const session = await getAdminSession();
  if (session) return session;

  if ((await getMfaSetupUser())?.role === "admin") return mfaSetupRequired();
  return NextResponse.json({ message: "That resource was not found." }, { status: 404 });
};

// Role only: an admin who still has to set up two-step sign-in is sent to /admin, which shows setup.
export const isAdminSignedIn = async (): Promise<boolean> => (await currentUser())?.role === "admin";
