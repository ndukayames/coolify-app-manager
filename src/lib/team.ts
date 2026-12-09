import { listGrants, listTenantGrants, parseGrants, setGrants, type Grant } from "@/lib/access";
import { readJson } from "@/lib/admin-api";
import { privateJson } from "@/lib/api-response";
import { recordAudit } from "@/lib/audit";
import type { AdminSession, TenantSession } from "@/lib/auth";
import { listTenantDatabases } from "@/lib/databases";
import { getAppsOverview } from "@/lib/overview";
import type { Tenant } from "@/lib/tenants";
import { createUser, deleteUser, emailFailure, getUser, listUsers, resetUserMfa, resetUserPassword, sendWelcomeEmail, setTeamRole, signOutUser, UserError } from "@/lib/users";

// Team management for one client, shared by the client's team admins (/api/team) and Codeva
// admins (/api/admin/tenants/[id]/team). Callers have already checked who may use it.
// Rules: members always get access when added or demoted; nobody changes their own role or
// removes themselves; every change is audited under the client.

export type TeamContext = {
  tenant: Tenant;
  actor: TenantSession | AdminSession;
  // The signed-in client user, so they can't demote or remove themselves. Null for Codeva admins.
  selfId: string | null;
};

const badRequest = (message: string) => privateJson({ message }, { status: 400 });
const notFound = () => privateJson({ message: "That member was not found." }, { status: 404 });

const ownedResources = async (tenant: Tenant) => {
  const { applications } = await getAppsOverview(tenant);
  return {
    apps: applications.map((app) => ({ id: app.uuid, name: app.name, projectName: app.projectName })),
    databases: listTenantDatabases(tenant.id).map((database) => ({ id: database.id, name: database.displayName })),
  };
};

const readGrants = async (tenant: Tenant, input: unknown): Promise<Grant[]> => {
  const owned = await ownedResources(tenant);
  return parseGrants(input, {
    apps: new Set(owned.apps.map((app) => app.id)),
    databases: new Set(owned.databases.map((database) => database.id)),
  });
};

// Names for audit details, e.g. ["api-prod (manage)", "Main DB (view)"].
const describeGrants = async (tenant: Tenant, grants: Grant[]): Promise<string[]> => {
  const owned = await ownedResources(tenant);
  const names = new Map([
    ...owned.apps.map((app) => [`app:${app.id}`, app.name] as const),
    ...owned.databases.map((database) => [`database:${database.id}`, database.name] as const),
  ]);
  return grants.map((grant) => `${names.get(`${grant.type}:${grant.id}`) ?? grant.id} (${grant.level})`);
};

const findMember = (tenant: Tenant, id: string) => {
  const user = getUser(id);
  return user && user.role === "client" && user.tenantId === tenant.id ? user : null;
};

const audit = (context: TeamContext, action: string, member: { id: string; email: string }, detail: Record<string, unknown> | null = null) =>
  recordAudit(context.actor, action, { type: "user", id: member.id, name: member.email }, detail, { tenantId: context.tenant.id });

export const getTeam = async (context: TeamContext): Promise<Response> => {
  const grants = listTenantGrants(context.tenant.id);
  const members = listUsers({ tenantId: context.tenant.id }).map((user) => ({
    ...user,
    teamRole: user.teamRole === "member" ? "member" : "admin",
    access: grants.get(user.id) ?? [],
  }));
  return privateJson({ members, ...(await ownedResources(context.tenant)), currentUserId: context.selfId });
};

// { email, name, teamRole: "admin" | "member", access: Grant[] }
export const addMember = async (context: TeamContext, request: Request): Promise<Response> => {
  const body = await readJson<{ email: string; name: string; teamRole: string; access: unknown }>(request);
  const teamRole = body.teamRole === "admin" ? "admin" : "member";
  try {
    const grants = teamRole === "member" ? await readGrants(context.tenant, body.access ?? []) : [];
    if (teamRole === "member" && !grants.length) return badRequest("Choose at least one app or database for this member.");
    const { id } = await createUser({ email: body.email ?? "", name: body.name, role: "client", tenantId: context.tenant.id, teamRole });
    try {
      setGrants(context.tenant.id, id, grants);
    } catch (error) {
      deleteUser(id);
      throw error;
    }
    await audit(context, "team.member_added", { id, email: (body.email ?? "").trim().toLowerCase() }, {
      teamRole,
      access: await describeGrants(context.tenant, grants),
    });
    const email = (body.email ?? "").trim().toLowerCase();
    const failure = await emailFailure(() => sendWelcomeEmail(id));
    return privateJson({
      message: failure
        ? `Added ${email}, but the welcome email wasn't sent: ${failure} Use "Resend welcome email" when email is working.`
        : `Added ${email}. We emailed them a link to set their password.`,
      id,
      emailSent: !failure,
    });
  } catch (error) {
    return badRequest(error instanceof UserError || error instanceof Error ? error.message : "The member could not be added.");
  }
};

// { teamRole?, access? }. Demoting to member needs access in the same request.
export const updateMember = async (context: TeamContext, id: string, request: Request): Promise<Response> => {
  const member = findMember(context.tenant, id);
  if (!member) return notFound();
  const body = await readJson<{ teamRole: string; access: unknown }>(request);
  const currentRole = member.teamRole === "member" ? "member" : "admin";
  const nextRole = body.teamRole === undefined ? currentRole : body.teamRole === "member" ? "member" : "admin";

  try {
    if (member.id === context.selfId && nextRole !== currentRole) return badRequest("You can't change your own role. Ask another team admin.");
    if (nextRole === "member") {
      if (currentRole === "admin" || body.access !== undefined) {
        const grants = await readGrants(context.tenant, body.access ?? []);
        if (!grants.length) return badRequest("Choose at least one app or database for this member.");
        if (currentRole === "admin") {
          setTeamRole(member.id, "member");
          await audit(context, "team.role_changed", member, { teamRole: "member" });
        }
        const before = await describeGrants(context.tenant, listGrants(member.id));
        setGrants(context.tenant.id, member.id, grants);
        const after = await describeGrants(context.tenant, grants);
        if (before.join("|") !== after.join("|")) await audit(context, "team.access_changed", member, { access: after });
      }
    } else if (currentRole === "member") {
      setTeamRole(member.id, "admin");
      await audit(context, "team.role_changed", member, { teamRole: "admin" });
    }
    return privateJson({ message: "Member updated." });
  } catch (error) {
    return badRequest(error instanceof Error ? error.message : "The member could not be updated.");
  }
};

// { action: "reset-password" | "resend-welcome" | "sign-out" }
export const memberAction = async (context: TeamContext, id: string, request: Request): Promise<Response> => {
  const member = findMember(context.tenant, id);
  if (!member) return notFound();
  const { action } = await readJson<{ action: string }>(request);
  if (action === "reset-password") {
    const failure = await emailFailure(() => resetUserPassword(member.id));
    await audit(context, "team.member_password_reset", member);
    return failure
      ? privateJson({ message: `${member.email}'s password was reset and they were signed out, but the email wasn't sent: ${failure} Try again when email is working.` }, { status: 502 })
      : privateJson({ message: `${member.email}'s password was reset and they were signed out. We emailed them a link to choose a new one.` });
  }
  // Only before they've finished setting up: after that, "Reset password" is the way.
  if (action === "resend-welcome") {
    if (member.mfaEnabled) return badRequest(`${member.email} has already set up their account. Use "Reset password" instead.`);
    const failure = await emailFailure(() => sendWelcomeEmail(member.id));
    if (failure) return privateJson({ message: `The welcome email wasn't sent: ${failure}` }, { status: 502 });
    await audit(context, "team.member_welcome_resent", member);
    return privateJson({ message: `We emailed ${member.email} a new link to set their password. Older links no longer work.` });
  }
  if (action === "sign-out") {
    await signOutUser(member.id);
    await audit(context, "team.member_signed_out", member);
    return privateJson({ message: `${member.email} was signed out everywhere.` });
  }
  // Codeva admins only: a client's team admin can't remove a colleague's second factor.
  if (action === "reset-mfa" && !("tenant" in context.actor)) {
    await resetUserMfa(member.id);
    await audit(context, "admin.user_mfa_reset", member);
    return privateJson({ message: `Two-step sign-in was reset for ${member.email}. They were signed out and will set it up again when they next sign in.` });
  }
  return badRequest("Unknown action.");
};

export const removeMember = async (context: TeamContext, id: string): Promise<Response> => {
  const member = findMember(context.tenant, id);
  if (!member) return notFound();
  if (member.id === context.selfId) return badRequest("You can't remove yourself. Ask another team admin.");
  deleteUser(member.id);
  await audit(context, "team.member_removed", member);
  return privateJson({ message: `${member.email} was removed.` });
};
