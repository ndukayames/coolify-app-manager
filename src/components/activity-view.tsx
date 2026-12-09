"use client";

import { useState } from "react";
import useSWRInfinite from "swr/infinite";

// Audit log list, shared by the client dashboard (/api/audit) and /admin (/api/admin/audit).

type AuditEvent = {
  seq: number;
  at: string;
  tenantId: string | null;
  userEmail: string | null;
  role: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
};
type AuditPage = { events: AuditEvent[]; nextBefore: number | null };

const ACTION_LABELS: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "auth.sign_in_failed": "Failed sign-in",
  "auth.sign_out": "Signed out",
  "auth.password_changed": "Changed password",
  "auth.password_reset_requested": "Asked for a password reset link",
  "auth.password_reset": "Set a new password from an email link",
  "auth.mfa_enabled": "Turned on two-factor",
  "auth.mfa_disabled": "Turned off two-factor",
  "auth.mfa_failed": "Wrong two-factor code",
  "env.viewed": "Opened environment variables",
  "env.value_revealed": "Revealed a variable",
  "env.values_revealed_all": "Revealed all variables",
  "env.updated": "Changed environment variables",
  "env.restored": "Restored environment variables",
  "app.deployed": "Deployed",
  "app.redeployed_after_env": "Redeployed after env change",
  "app.rolled_back": "Rolled back",
  "app.settings_updated": "Changed app settings",
  "database.settings_updated": "Changed database settings",
};

export const actionLabel = (action: string): string =>
  ACTION_LABELS[action] ?? action.replace(/^admin\./, "Admin: ").replace(/^team\./, "Team: ").replaceAll("_", " ");

const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

// One short line from the detail: changed key names, fields, commit. Never values.
const describeDetail = (event: AuditEvent): string | null => {
  const detail = event.detail;
  if (!detail) return null;
  const parts: string[] = [];
  const added = list(detail.added);
  const removed = list(detail.removed);
  const changed = list(detail.changed);
  if (added.length) parts.push(`+ ${added.join(", ")}`);
  if (removed.length) parts.push(`− ${removed.join(", ")}`);
  if (changed.length) parts.push(`~ ${changed.join(", ")}`);
  if (event.action === "env.updated" && !parts.length) parts.push("No changes");
  const fields = list(detail.fields);
  if (fields.length) parts.push(fields.join(", "));
  if (typeof detail.key === "string") parts.push(detail.key);
  const keys = list(detail.keys);
  if (keys.length) parts.push(keys.join(", "));
  if (typeof detail.commit === "string") parts.push(detail.commit.slice(0, 7));
  return parts.length ? parts.join(" · ") : null;
};

const formatTime = (value: string): string =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

type ActivityViewProps = {
  endpoint: string;
  apps?: { uuid: string; name: string }[];
  tenantNames?: Map<string, string>;
};

export function ActivityView({ endpoint, apps, tenantNames }: ActivityViewProps) {
  const [app, setApp] = useState("all");
  const filter = app === "all" ? "" : `&app=${encodeURIComponent(app)}`;
  const separator = endpoint.includes("?") ? "&" : "?";
  const { data, error, size, setSize, isLoading, isValidating } = useSWRInfinite<AuditPage>(
    (index, previous: AuditPage | null) => {
      if (previous && previous.nextBefore === null) return null;
      const before = previous?.nextBefore ? `&before=${previous.nextBefore}` : "";
      return `${endpoint}${separator}limit=50${filter}${before}`;
    },
    async (url: string) => {
      const response = await fetch(url);
      const body = (await response.json()) as AuditPage & { message?: string };
      if (!response.ok) throw new Error(body.message ?? "Activity could not be loaded.");
      return body;
    },
  );
  const events = data?.flatMap((page) => page.events) ?? [];
  const hasMore = Boolean(data?.[data.length - 1]?.nextBefore);
  const appNames = new Map(apps?.map((item) => [item.uuid, item.name]));

  return (
    <section className="panel page-panel">
      <div className="panel-heading panel-toolbar">
        <div><h2>Activity</h2><p>Who did what, kept for one year</p></div>
        {apps?.length ? (
          <label className="project-filter">
            <span>App</span>
            <select value={app} onChange={(event) => setApp(event.target.value)} aria-label="Filter activity by app">
              <option value="all">All activity</option>
              {apps.map((item) => <option value={item.uuid} key={item.uuid}>{item.name}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      {error ? <p className="muted-note activity-note">{error.message}</p> : null}
      {isLoading ? <div className="skeleton skeleton-panel" /> : null}
      {!isLoading && !error && !events.length ? <p className="muted-note activity-note">No activity yet.</p> : null}
      {events.length ? (
        <div className="usage-table" role="table">
          <div className={`usage-row activity-row usage-head ${tenantNames ? "with-client" : ""}`} role="row">
            <span>When</span><span>Who</span>{tenantNames ? <span>Client</span> : null}<span>Action</span><span>Target</span>
          </div>
          {events.map((event) => {
            const detail = describeDetail(event);
            const target = event.targetName ?? (event.targetId ? appNames.get(event.targetId) ?? event.targetId : null);
            return (
              <div className={`usage-row activity-row ${tenantNames ? "with-client" : ""}`} role="row" key={event.seq}>
                <time dateTime={event.at} title={event.ip ? `From ${event.ip}` : undefined}>{formatTime(event.at)}</time>
                <span className="usage-name">{event.userEmail ?? "Unknown"}</span>
                {tenantNames ? <span>{event.tenantId ? tenantNames.get(event.tenantId) ?? "Removed client" : "—"}</span> : null}
                <span className={event.action.endsWith("_failed") ? "activity-failed" : undefined}>{actionLabel(event.action)}</span>
                <span className="activity-target">
                  {target ?? "—"}
                  {detail ? <small>{detail}</small> : null}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      {hasMore ? (
        <div className="activity-more">
          <button className="secondary-button" onClick={() => setSize(size + 1)} disabled={isValidating}>
            {isValidating ? "Loading…" : "Load more"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
