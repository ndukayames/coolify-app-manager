import { NextResponse } from "next/server";
import type { TenantSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Per-member access inside a client. Team admins reach everything their client owns; members
// reach only what a team admin granted. Coolify still scopes every call to the client's team
// token, so these checks narrow access within a client, never across clients.
//
// "view":   app status, logs, metrics, deployments, settings (read); database metrics/settings.
// "manage": also deploy, roll back, read and edit env vars, edit app settings.

export type AccessLevel = "view" | "manage";
export type ResourceType = "app" | "database";
export type Grant = { type: ResourceType; id: string; level: AccessLevel };

export const isTeamAdmin = (session: TenantSession): boolean => session.user.teamRole === "admin";

const keyOf = (type: ResourceType, id: string) => `${type}:${id}`;

export const listGrants = (userId: string): Grant[] =>
  (db.prepare("SELECT resource_type AS type, resource_id AS id, level FROM resource_access WHERE user_id = ? ORDER BY resource_type, resource_id")
    .all(userId) as Grant[]);

export const listTenantGrants = (tenantId: string): Map<string, Grant[]> => {
  const rows = db.prepare("SELECT user_id AS userId, resource_type AS type, resource_id AS id, level FROM resource_access WHERE tenant_id = ?")
    .all(tenantId) as (Grant & { userId: string })[];
  const byUser = new Map<string, Grant[]>();
  for (const { userId, ...grant } of rows) byUser.set(userId, [...(byUser.get(userId) ?? []), grant]);
  return byUser;
};

// The caller's level for every resource; null means "everything at manage" (team admin).
export const accessMap = (session: TenantSession): Map<string, AccessLevel> | null =>
  isTeamAdmin(session) ? null : new Map(listGrants(session.user.id).map((grant) => [keyOf(grant.type, grant.id), grant.level]));

export const levelFor = (access: Map<string, AccessLevel> | null, type: ResourceType, id: string): AccessLevel | null =>
  access === null ? "manage" : access.get(keyOf(type, id)) ?? null;

export const filterByAccess = <T>(session: TenantSession, type: ResourceType, items: T[], idOf: (item: T) => string | undefined | null): T[] => {
  const access = accessMap(session);
  if (access === null) return items;
  return items.filter((item) => {
    const id = idOf(item);
    return Boolean(id && access.has(keyOf(type, id)));
  });
};

// For route handlers: null when allowed. No access at all answers 404, like another client's
// resource; view-only on a manage action answers 403 with a reason.
export const requireAccess = (session: TenantSession, type: ResourceType, id: string, needed: AccessLevel): NextResponse | null => {
  const level = levelFor(accessMap(session), type, id);
  if (!level) return NextResponse.json({ message: "That resource was not found." }, { status: 404 });
  if (needed === "manage" && level !== "manage") {
    return NextResponse.json({ message: `You have view-only access to this ${type === "app" ? "app" : "database"}. Ask a team admin for manage access.` }, { status: 403 });
  }
  return null;
};

export const requireTeamAdmin = (session: TenantSession): NextResponse | null =>
  isTeamAdmin(session) ? null : NextResponse.json({ message: "Only team admins can do this." }, { status: 403 });

// Replaces a member's grants in one transaction.
export const setGrants = (tenantId: string, userId: string, grants: Grant[]): void => {
  const insert = db.prepare("INSERT INTO resource_access (user_id, tenant_id, resource_type, resource_id, level) VALUES (?, ?, ?, ?, ?)");
  db.transaction(() => {
    db.prepare("DELETE FROM resource_access WHERE user_id = ?").run(userId);
    for (const grant of grants) insert.run(userId, tenantId, grant.type, grant.id, grant.level);
  })();
};

export const deleteGrants = (userId: string): void => {
  db.prepare("DELETE FROM resource_access WHERE user_id = ?").run(userId);
};

// Validates grants from a request against what the client actually owns. Throws with a message.
export const parseGrants = (input: unknown, owned: { apps: Set<string>; databases: Set<string> }): Grant[] => {
  if (!Array.isArray(input)) throw new Error("Access must be a list.");
  const seen = new Set<string>();
  return input.map((entry) => {
    const grant = entry as Partial<Grant> | null;
    if (!grant || (grant.type !== "app" && grant.type !== "database") || typeof grant.id !== "string"
      || (grant.level !== "view" && grant.level !== "manage")) {
      throw new Error("Each access entry needs a type (app or database), an id and a level (view or manage).");
    }
    const ownedSet = grant.type === "app" ? owned.apps : owned.databases;
    if (!ownedSet.has(grant.id)) throw new Error(`That ${grant.type} doesn't belong to your account.`);
    if (seen.has(keyOf(grant.type, grant.id))) throw new Error("Each app or database can only be listed once.");
    seen.add(keyOf(grant.type, grant.id));
    return { type: grant.type, id: grant.id, level: grant.level };
  });
};
