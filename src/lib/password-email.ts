import { db } from "@/lib/db";
import { resetEmail, welcomeEmail } from "@/lib/emails";
import { MailError, sendMail } from "@/lib/mail";
import { getTenant } from "@/lib/tenants";

// Password links: one page (/set-password) and one kind of token (Better Auth's reset-password
// token, single use) serve the welcome email, an admin's reset and the user's own "forgot password".
// Kept free of lib/auth so auth.ts can use it for the forgot-password email.

export const LINK_HOURS = { welcome: 48, "admin-reset": 48, reset: 1 } as const;
export type LinkKind = keyof typeof LINK_HOURS;

export type LinkUser = { id: string; email: string; name?: string | null; role?: string | null; tenantId?: string | null };

export const passwordLinkUrl = (token: string): string => {
  const base = process.env.BETTER_AUTH_URL;
  if (!base) throw new MailError("BETTER_AUTH_URL isn't set, so links can't be built.");
  const url = new URL("/set-password", base);
  url.searchParams.set("token", token);
  return url.href;
};

// Only the newest link works: an older email can't be used once a new one is sent, or once the
// password has been set.
export const clearResetTokens = (userId: string, keepToken?: string): void => {
  db.prepare("DELETE FROM verification WHERE value = ? AND identifier LIKE 'reset-password:%' AND identifier != ?")
    .run(userId, keepToken ? `reset-password:${keepToken}` : "");
};

export const sendPasswordEmail = async (user: LinkUser, token: string, kind: LinkKind): Promise<void> => {
  const url = passwordLinkUrl(token);
  const hours = LINK_HOURS[kind];
  const message = kind === "welcome"
    ? welcomeEmail({ to: user.email, name: user.name, team: user.role === "admin" ? null : (user.tenantId ? getTenant(user.tenantId)?.name ?? null : null), url, hours })
    : resetEmail({ to: user.email, name: user.name, url, hours, byAdmin: kind === "admin-reset" });
  await sendMail(message);
};

// Forgot-password requests from the sign-in page: at most 3 emails per account per hour, so the
// form can't be used to flood someone's inbox. Better Auth also limits each IP to 3 a minute.
const recentRequests = new Map<string, number[]>();

export const allowResetEmail = (userId: string, now = Date.now()): boolean => {
  const recent = (recentRequests.get(userId) ?? []).filter((time) => now - time < 3_600_000);
  if (recent.length >= 3) {
    recentRequests.set(userId, recent);
    return false;
  }
  recentRequests.set(userId, [...recent, now]);
  return true;
};
