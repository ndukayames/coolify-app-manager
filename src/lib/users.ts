import { randomBytes } from "node:crypto";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { MailError } from "@/lib/mail";
import { clearResetTokens, LINK_HOURS, sendPasswordEmail, type LinkUser } from "@/lib/password-email";

// Account management for /admin and scripts/. New accounts get a random password nobody sees;
// users set their own from the welcome email. (scripts/admin-add.ts prints it, for break-glass use.)

export type Role = "admin" | "client";
export type TeamRole = "admin" | "member";

export type ManagedUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  teamRole: TeamRole | null;
  createdAt: string;
  activeSessions: number;
  // Two-step sign-in is set up. Until it is, the user can only reach the setup page.
  mfaEnabled: boolean;
};

const generatePassword = (): string => randomBytes(18).toString("base64url");

type UserRow = Omit<ManagedUser, "mfaEnabled"> & { mfaEnabled: number };
const toManagedUser = <T extends UserRow>(row: T): Omit<T, "mfaEnabled"> & { mfaEnabled: boolean } => ({ ...row, mfaEnabled: row.mfaEnabled === 1 });

export const listUsers = (filter: { tenantId: string } | { role: "admin" }): ManagedUser[] => {
  const where = "tenantId" in filter ? "u.tenantId = ?" : "u.role = ?";
  const value = "tenantId" in filter ? filter.tenantId : filter.role;
  const rows = db.prepare(`
    SELECT u.id, u.email, u.name, COALESCE(u.role, 'client') AS role, u.teamRole, u.createdAt,
      (SELECT COUNT(*) FROM session s WHERE s.userId = u.id AND s.expiresAt > ?) AS activeSessions,
      CASE WHEN u.twoFactorEnabled THEN 1 ELSE 0 END AS mfaEnabled
    FROM user u WHERE ${where} ORDER BY u.email
  `).all(new Date().toISOString(), value) as UserRow[];
  return rows.map(toManagedUser);
};

export const getUser = (id: string): (ManagedUser & { tenantId: string | null }) | null => {
  const row = db.prepare(`SELECT id, email, name, COALESCE(role, 'client') AS role, teamRole, createdAt, tenantId, 0 AS activeSessions,
      CASE WHEN twoFactorEnabled THEN 1 ELSE 0 END AS mfaEnabled
    FROM user WHERE id = ?`).get(id) as (UserRow & { tenantId: string | null }) | undefined;
  return row ? toManagedUser(row) : null;
};

export class UserError extends Error {}

// Sign-up is disabled over HTTP, so accounts are created through Better Auth's adapter directly.
export const createUser = async (input: {
  email: string;
  name?: string;
  role: Role;
  tenantId: string | null;
  // Client users only. Codeva-created client users default to team admin.
  teamRole?: TeamRole;
}): Promise<{ id: string; password: string }> => {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Enter a valid email address.");
  if (input.role === "client" && !input.tenantId) throw new UserError("A client user must belong to a client.");
  if (input.role === "admin" && input.tenantId) throw new UserError("Admins don't belong to a client.");

  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) throw new UserError(`${email} already has an account.`);

  const password = generatePassword();
  const user = await ctx.internalAdapter.createUser({
    email,
    name: input.name?.trim() || email,
    emailVerified: true,
    tenantId: input.tenantId,
    role: input.role,
    teamRole: input.role === "client" ? input.teamRole ?? "admin" : null,
  }, { method: "admin" });
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(password),
  });
  return { id: user.id, password };
};

// Emails the user a one-time link to /set-password. Only the newest link works.
const emailPasswordLink = async (userId: string, kind: "welcome" | "admin-reset"): Promise<void> => {
  const user = db.prepare("SELECT id, email, name, role, tenantId FROM user WHERE id = ?").get(userId) as LinkUser | undefined;
  if (!user) throw new UserError("User not found.");
  const ctx = await auth.$context;
  const token = randomBytes(24).toString("base64url");
  await ctx.internalAdapter.createVerificationValue({
    value: user.id,
    identifier: `reset-password:${token}`,
    expiresAt: new Date(Date.now() + LINK_HOURS[kind] * 3_600_000),
  });
  clearResetTokens(user.id, token);
  try {
    await sendPasswordEmail(user, token, kind);
  } catch (error) {
    clearResetTokens(user.id);
    throw error;
  }
};

// The reason an email wasn't sent, for the admin's message; null when it went out.
export const emailFailure = async (send: () => Promise<void>): Promise<string | null> => {
  try {
    await send();
    return null;
  } catch (error) {
    if (error instanceof MailError || error instanceof UserError) return error.message;
    throw error;
  }
};

// New users get a link to choose their own password; nobody else ever sees it.
export const sendWelcomeEmail = (userId: string): Promise<void> => emailPasswordLink(userId, "welcome");

// The old password stops working and the user is signed out everywhere, then emailed a link.
export const resetUserPassword = async (userId: string): Promise<void> => {
  const ctx = await auth.$context;
  await ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(generatePassword()));
  await ctx.internalAdapter.deleteUserSessions(userId);
  await emailPasswordLink(userId, "admin-reset");
};

export const signOutUser = async (userId: string): Promise<void> => {
  const ctx = await auth.$context;
  await ctx.internalAdapter.deleteUserSessions(userId);
};

// For a user who lost their phone and their backup codes. Their app secret and backup codes are
// deleted and they're signed out everywhere, so a stolen phone's open session ends too. At their
// next sign-in they set two-step sign-in up again from scratch.
export const resetUserMfa = async (userId: string): Promise<void> => {
  db.transaction(() => {
    db.prepare("DELETE FROM twoFactor WHERE userId = ?").run(userId);
    db.prepare("UPDATE user SET twoFactorEnabled = 0 WHERE id = ?").run(userId);
  })();
  await signOutUser(userId);
};

export const deleteUser = (userId: string): void => {
  db.transaction(() => {
    db.prepare("DELETE FROM resource_access WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM twoFactor WHERE userId = ?").run(userId);
    db.prepare("DELETE FROM session WHERE userId = ?").run(userId);
    db.prepare("DELETE FROM account WHERE userId = ?").run(userId);
    db.prepare("DELETE FROM user WHERE id = ?").run(userId);
  })();
};

// Members have no use for grants once promoted, and admins have none to keep; either way the
// old grants are cleared so a later demotion starts from nothing.
export const setTeamRole = (userId: string, teamRole: TeamRole): void => {
  db.transaction(() => {
    db.prepare("UPDATE user SET teamRole = ? WHERE id = ? AND COALESCE(role, 'client') = 'client'").run(teamRole, userId);
    if (teamRole === "admin") db.prepare("DELETE FROM resource_access WHERE user_id = ?").run(userId);
  })();
};
