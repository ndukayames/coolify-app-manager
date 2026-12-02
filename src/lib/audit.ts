import { randomUUID } from "node:crypto";
import { headers as requestHeaders } from "next/headers";
import type { AdminSession, TenantSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Audit log. Every action a client or admin takes through the Console is recorded here, so a
// client can see who changed what in their apps and Codeva can answer "who did this".
//
// Rules:
// - Recording never breaks the request: failures are logged and swallowed.
// - Never record env values, passwords, tokens, MFA secrets or backup codes. scrubDetail drops
//   any detail key that looks like one, as a guard against a careless caller.

export type AuditActor = {
  userId: string | null;
  email: string | null;
  role: "client" | "admin" | null;
  tenantId: string | null;
};

export type AuditTarget = { type: string; id?: string | null; name?: string | null };

export type AuditDetail = Record<string, unknown>;

export type AuditEvent = {
  seq: number;
  id: string;
  at: string;
  tenantId: string | null;
  userId: string | null;
  userEmail: string | null;
  role: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  detail: AuditDetail | null;
  ip: string | null;
  userAgent: string | null;
};

const SECRET_KEY = /value|password|token|secret|code/i;

// Drops keys that could hold a secret, at any depth. Arrays of key names (e.g. changed env keys)
// are kept: only object keys are checked.
export const scrubDetail = (input: unknown): unknown => {
  if (Array.isArray(input)) return input.map(scrubDetail);
  if (!input || typeof input !== "object") return input;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SECRET_KEY.test(key)) continue;
    output[key] = scrubDetail(value);
  }
  return output;
};

// All public traffic arrives through Cloudflare, which sets CF-Connecting-IP to the real client.
// The first X-Forwarded-For entry is whatever the client sent, so it is only a last resort.
export const clientIp = (headers: Headers | null): string | null => {
  if (!headers) return null;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0];
  const ip = headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? forwarded ?? null;
  return ip?.trim().slice(0, 64) || null;
};

const insert = db.prepare(`
  INSERT INTO audit_event (id, tenant_id, user_id, user_email, role, action, target_type, target_id, target_name, detail, ip, user_agent)
  VALUES (@id, @tenantId, @userId, @userEmail, @role, @action, @targetType, @targetId, @targetName, @detail, @ip, @userAgent)
`);

// Synchronous core, for callers that already hold the request headers (Better Auth hooks).
export const writeAudit = (
  actor: AuditActor,
  action: string,
  target: AuditTarget | null,
  detail: AuditDetail | null,
  headers: Headers | null,
): void => {
  try {
    const scrubbed = detail ? scrubDetail(detail) : null;
    insert.run({
      id: randomUUID(),
      tenantId: actor.tenantId,
      userId: actor.userId,
      userEmail: actor.email,
      role: actor.role,
      action,
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      targetName: target?.name ?? null,
      detail: scrubbed && Object.keys(scrubbed).length ? JSON.stringify(scrubbed) : null,
      ip: clientIp(headers),
      userAgent: headers?.get("user-agent")?.slice(0, 512) ?? null,
    });
  } catch (error) {
    console.error(`Audit event ${action} could not be recorded:`, error);
  }
};

export const actorFor = (session: TenantSession | AdminSession, tenantId: string | null = null): AuditActor =>
  "tenant" in session
    ? { userId: session.user.id, email: session.user.email, role: "client", tenantId: session.tenant.id }
    : { userId: session.user.id, email: session.user.email, role: "admin", tenantId };

// For route handlers. Admin actions that affect one client pass that client's id, so the client
// sees them in its own Activity view (e.g. "a user was added to your account").
export const recordAudit = async (
  session: TenantSession | AdminSession,
  action: string,
  target: AuditTarget | null,
  detail: AuditDetail | null = null,
  options: { tenantId?: string | null } = {},
): Promise<void> => {
  let headers: Headers | null = null;
  try {
    headers = await requestHeaders();
  } catch {
    // Outside a request (scripts): record without IP and user agent.
  }
  writeAudit(actorFor(session, options.tenantId ?? null), action, target, detail, headers);
};

type Row = {
  seq: number;
  id: string;
  at: string;
  tenant_id: string | null;
  user_id: string | null;
  user_email: string | null;
  role: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  target_name: string | null;
  detail: string | null;
  ip: string | null;
  user_agent: string | null;
};

const toEvent = (row: Row): AuditEvent => ({
  seq: row.seq,
  id: row.id,
  at: row.at,
  tenantId: row.tenant_id,
  userId: row.user_id,
  userEmail: row.user_email,
  role: row.role,
  action: row.action,
  targetType: row.target_type,
  targetId: row.target_id,
  targetName: row.target_name,
  detail: row.detail ? (JSON.parse(row.detail) as AuditDetail) : null,
  ip: row.ip,
  userAgent: row.user_agent,
});

export const MAX_AUDIT_PAGE = 100;

// Newest first. `before` is the `seq` of the last event on the previous page.
export const listAuditEvents = (filter: {
  tenantId?: string | null;
  targetId?: string | null;
  before?: number | null;
  limit?: number | null;
}): { events: AuditEvent[]; nextBefore: number | null } => {
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 50) || 50, 1), MAX_AUDIT_PAGE);
  const where: string[] = [];
  const params: Record<string, unknown> = { limit };
  if (filter.tenantId) {
    where.push("tenant_id = @tenantId");
    params.tenantId = filter.tenantId;
  }
  if (filter.targetId) {
    where.push("target_id = @targetId");
    params.targetId = filter.targetId;
  }
  if (filter.before) {
    where.push("seq < @before");
    params.before = filter.before;
  }
  const rows = db
    .prepare(`SELECT * FROM audit_event ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY seq DESC LIMIT @limit`)
    .all(params) as Row[];
  return { events: rows.map(toEvent), nextBefore: rows.length === limit ? rows[rows.length - 1].seq : null };
};

// Query-string helpers shared by the client and admin list routes.
export const readAuditQuery = (request: Request) => {
  const params = new URL(request.url).searchParams;
  const number = (name: string): number | null => {
    const value = Number(params.get(name));
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const appUuid = params.get("app");
  return {
    before: number("before"),
    limit: number("limit"),
    targetId: appUuid && /^[a-z0-9]{8,64}$/.test(appUuid) ? appUuid : null,
    tenantId: params.get("tenantId"),
  };
};
