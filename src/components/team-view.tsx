"use client";

import { Plus as plus } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { Field, SecretReveal } from "@/components/form-bits";

// Team members and what they can reach. Used by a client's team admins (endpoint "/api/team") and
// by Codeva admins for any client ("/api/admin/tenants/<id>/team"); both APIs enforce the same rules.

type Level = "view" | "manage";
type Grant = { type: "app" | "database"; id: string; level: Level };
type Member = {
  id: string;
  email: string;
  name: string;
  teamRole: "admin" | "member";
  activeSessions: number;
  mfaEnabled: boolean;
  access: Grant[];
};
type TeamData = {
  members: Member[];
  apps: { id: string; name: string; projectName: string | null }[];
  databases: { id: string; name: string }[];
  currentUserId: string | null;
};

const fetcher = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url);
  const body = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? "The request failed.");
  return body;
};

const send = async <T = { message: string },>(url: string, method: string, payload?: unknown): Promise<T> => {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? "The request failed.");
  return body;
};

const keyOf = (grant: Pick<Grant, "type" | "id">) => `${grant.type}:${grant.id}`;

const summarize = (member: Member, data: TeamData): string => {
  if (member.teamRole === "admin") return "Everything";
  const apps = member.access.filter((grant) => grant.type === "app");
  const databases = member.access.filter((grant) => grant.type === "database");
  const names = new Map<string, string>([
    ...data.apps.map((app) => [`app:${app.id}`, app.name] as const),
    ...data.databases.map((database) => [`database:${database.id}`, database.name] as const),
  ]);
  const listed = member.access.slice(0, 3).map((grant) => `${names.get(keyOf(grant)) ?? "Removed"} (${grant.level})`);
  const more = member.access.length > 3 ? ` +${member.access.length - 3} more` : "";
  return listed.length ? `${listed.join(", ")}${more}` : `${apps.length} apps, ${databases.length} databases`;
};

// Per app and database: no access, view or manage.
function AccessPicker({ data, value, onChange }: { data: TeamData; value: Map<string, Level>; onChange: (next: Map<string, Level>) => void }) {
  const set = (key: string, level: Level | "") => {
    const next = new Map(value);
    if (level) next.set(key, level);
    else next.delete(key);
    onChange(next);
  };
  const row = (key: string, name: string, detail: string | null) => (
    <div className="usage-row access-row" key={key}>
      <span className="usage-name">{name}{detail ? <small> · {detail}</small> : null}</span>
      <select value={value.get(key) ?? ""} onChange={(event) => set(key, event.target.value as Level | "")} aria-label={`Access to ${name}`}>
        <option value="">No access</option>
        <option value="view">View</option>
        <option value="manage">Manage</option>
      </select>
    </div>
  );
  return (
    <div className="access-picker">
      <p className="muted-note">
        <strong>View</strong>: status, logs, metrics, deployments and settings. <strong>Manage</strong>: also deploy, roll back,
        and read and edit env vars and settings.
      </p>
      <div className="usage-table">
        {data.apps.length ? <div className="usage-row access-row usage-head"><span>Apps</span><span /></div> : null}
        {data.apps.map((app) => row(`app:${app.id}`, app.name, app.projectName))}
        {data.databases.length ? <div className="usage-row access-row usage-head"><span>Databases</span><span /></div> : null}
        {data.databases.map((database) => row(`database:${database.id}`, database.name, null))}
      </div>
    </div>
  );
}

const toGrants = (value: Map<string, Level>): Grant[] =>
  [...value.entries()].map(([key, level]) => {
    const [type, ...rest] = key.split(":");
    return { type: type as Grant["type"], id: rest.join(":"), level };
  });

type Draft = { teamRole: "admin" | "member"; access: Map<string, Level> };

function MemberEditor({ data, draft, onChange }: { data: TeamData; draft: Draft; onChange: (draft: Draft) => void }) {
  return (
    <>
      <Field label="Role" hint={draft.teamRole === "admin" ? "Team admins see every app and database and manage the team." : "Members only see what you choose below."}>
        <select value={draft.teamRole} onChange={(event) => onChange({ ...draft, teamRole: event.target.value as Draft["teamRole"] })}>
          <option value="member">Member</option>
          <option value="admin">Team admin</option>
        </select>
      </Field>
      {draft.teamRole === "member" ? <AccessPicker data={data} value={draft.access} onChange={(access) => onChange({ ...draft, access })} /> : null}
    </>
  );
}

export function TeamView({ endpoint, onNotice }: { endpoint: string; onNotice: (message: string) => void }) {
  const Plus = plus;
  const { data, error, mutate } = useSWR<TeamData>(endpoint, fetcher);
  // Used for UI only; the server decides who may reset a second factor.
  const isCodevaAdmin = endpoint.startsWith("/api/admin/");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: "", name: "" });
  const [draft, setDraft] = useState<Draft>({ teamRole: "member", access: new Map() });
  const [editing, setEditing] = useState<{ member: Member; draft: Draft } | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const needsAccess = (value: Draft) => value.teamRole === "member" && value.access.size === 0;

  const add = async () => {
    setBusy(true);
    setFormError(null);
    try {
      const result = await send<{ password: string }>(`${endpoint}/members`, "POST", {
        ...form,
        teamRole: draft.teamRole,
        access: toGrants(draft.access),
      });
      setSecret({ label: `Password for ${form.email}`, value: result.password });
      setForm({ email: "", name: "" });
      setDraft({ teamRole: "member", access: new Map() });
      setAdding(false);
      void mutate();
    } catch (addError) {
      setFormError(addError instanceof Error ? addError.message : "The member could not be added.");
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      const payload = editing.draft.teamRole === "member"
        ? { teamRole: "member", access: toGrants(editing.draft.access) }
        : { teamRole: "admin" };
      onNotice((await send(`${endpoint}/members/${editing.member.id}`, "PATCH", payload)).message);
      setEditing(null);
      void mutate();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : "The member could not be updated.");
    } finally {
      setBusy(false);
    }
  };

  const act = async (member: Member, action: "reset-password" | "reset-mfa" | "sign-out" | "delete") => {
    if (action === "delete" && !window.confirm(`Remove ${member.email}? They lose access immediately.`)) return;
    if (action === "reset-mfa" && !window.confirm(`Reset ${member.email}'s two-step sign-in? Only do this after confirming it's really them. They'll be signed out.`)) return;
    if (action === "reset-password" && !window.confirm(`Reset ${member.email}'s password? They'll be signed out.`)) return;
    try {
      if (action === "delete") {
        onNotice((await send(`${endpoint}/members/${member.id}`, "DELETE")).message);
      } else {
        const result = await send<{ message: string; password?: string }>(`${endpoint}/members/${member.id}`, "POST", { action });
        if (result.password) setSecret({ label: `New password for ${member.email}`, value: result.password });
        else onNotice(result.message);
      }
      void mutate();
    } catch (actError) {
      onNotice(actError instanceof Error ? actError.message : "That didn't work.");
    }
  };

  if (error) return <section className="page-error"><div><strong>Team unavailable</strong><span>{error.message}</span></div></section>;
  if (!data) return <div className="skeleton skeleton-panel" />;

  return (
    <section className="panel page-panel team-panel">
      <div className="panel-heading panel-toolbar">
        <div><h2>Team</h2><p>{data.members.length} {data.members.length === 1 ? "person" : "people"}</p></div>
        {!adding && !editing ? (
          <button className="primary-button" onClick={() => { setAdding(true); setFormError(null); }}><Plus size={14} /> Add member</button>
        ) : null}
      </div>

      {secret ? <SecretReveal label={secret.label} secret={secret.value} onDone={() => setSecret(null)} /> : null}

      {adding ? (
        <div className="team-form">
          <div className="admin-inline-form">
            <Field label="Email"><input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="dev@company.com" /></Field>
            <Field label="Name (optional)"><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
          </div>
          <MemberEditor data={data} draft={draft} onChange={setDraft} />
          {formError ? <p className="form-error admin-error">{formError}</p> : null}
          <div className="settings-actions">
            {needsAccess(draft) ? <span className="muted-note">Choose at least one app or database.</span> : <span />}
            <button className="secondary-button" onClick={() => setAdding(false)} disabled={busy}>Cancel</button>
            <button className="primary-button" onClick={add} disabled={busy || !form.email || needsAccess(draft)}>{busy ? "Adding…" : "Add member"}</button>
          </div>
        </div>
      ) : null}

      {editing ? (
        <div className="team-form">
          <h3>{editing.member.email}</h3>
          <MemberEditor data={data} draft={editing.draft} onChange={(next) => setEditing({ ...editing, draft: next })} />
          {formError ? <p className="form-error admin-error">{formError}</p> : null}
          <div className="settings-actions">
            {needsAccess(editing.draft) ? <span className="muted-note">Choose at least one app or database.</span> : <span />}
            <button className="secondary-button" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
            <button className="primary-button" onClick={saveEdit} disabled={busy || needsAccess(editing.draft)}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      ) : null}

      {!adding && !editing ? (
        <div className="usage-table">
          <div className="usage-row team-row usage-head"><span>Person</span><span>Role</span><span>Access</span><span /></div>
          {data.members.map((member) => {
            const self = member.id === data.currentUserId;
            return (
              <div className="usage-row team-row" key={member.id}>
                <span className="usage-name">{member.email}{self ? <small> · you</small> : null}{!member.mfaEnabled ? <small> · two-step not set up</small> : null}</span>
                <span>{member.teamRole === "admin" ? "Team admin" : "Member"}</span>
                <span className="team-access">{summarize(member, data)}</span>
                <span className="admin-actions">
                  {!self ? (
                    <button className="text-button" onClick={() => {
                      setFormError(null);
                      setEditing({ member, draft: { teamRole: member.teamRole, access: new Map(member.access.map((grant) => [keyOf(grant), grant.level])) } });
                    }}>Edit</button>
                  ) : null}
                  <button className="text-button" onClick={() => act(member, "reset-password")}>Reset password</button>
                  <button className="text-button" onClick={() => act(member, "sign-out")} disabled={!member.activeSessions}>Sign out</button>
                  {/* Only Codeva admins can reset a second factor; the client API refuses it. */}
                  {isCodevaAdmin && member.mfaEnabled ? <button className="text-button" onClick={() => act(member, "reset-mfa")}>Reset two-step</button> : null}
                  {!self ? <button className="text-button danger-text" onClick={() => act(member, "delete")}>Remove</button> : null}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
