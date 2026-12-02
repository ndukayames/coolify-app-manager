"use client";

import { ChevronDown as chevronDown, ChevronRight as chevronRight, Eye as eye, RotateCcw as rotateCcw } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import type { ApiMessage } from "@/lib/types";

// The env drawer's History tab: saved versions with key-name summaries, per-key reveal from a
// version (audited) and restore. Values are only fetched one key at a time.

type Version = {
  id: string;
  createdAt: string;
  createdByEmail: string;
  reason: "save" | "restore" | "baseline" | "external";
  restoredFrom: string | null;
  summary: { added: string[]; removed: string[]; changed: string[] };
};

const REASONS: Record<Version["reason"], string> = {
  save: "Saved",
  restore: "Restored",
  baseline: "Starting point",
  external: "Changed outside the Console",
};

const fetcher = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url);
  const body = (await response.json()) as T & ApiMessage;
  if (!response.ok) throw new Error(body.message ?? "The request failed.");
  return body;
};

const formatTime = (value: string): string =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const describe = (version: Version, versions: Version[]): string => {
  if (version.reason === "baseline") return "Variables as they were when history started";
  const { added, removed, changed } = version.summary;
  const parts = [
    added.length ? `+ ${added.join(", ")}` : "",
    removed.length ? `− ${removed.join(", ")}` : "",
    changed.length ? `~ ${changed.join(", ")}` : "",
  ].filter(Boolean);
  const source = version.restoredFrom ? versions.find((item) => item.id === version.restoredFrom) : null;
  const prefix = version.reason === "restore" ? `From ${source ? formatTime(source.createdAt) : "an older version"}. ` : "";
  return prefix + (parts.length ? parts.join(" · ") : "No changes");
};

type Props = { appUuid: string; onNotice: (message: string) => void; onRestored: () => void };

export function EnvHistory({ appUuid, onNotice, onRestored }: Props) {
  const ChevronDown = chevronDown;
  const ChevronRight = chevronRight;
  const Eye = eye;
  const RotateCcw = rotateCcw;
  const base = `/api/applications/${appUuid}/envs/versions`;
  const { data, error, isLoading, mutate } = useSWR<{ versions: Version[] }>(base, fetcher);
  const [open, setOpen] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);

  const reveal = async (versionId: string, key: string) => {
    setBusy(`${versionId}:${key}`);
    try {
      const body = await fetcher<{ value: string }>(`${base}/${versionId}?key=${encodeURIComponent(key)}`);
      setValues((current) => ({ ...current, [`${versionId}:${key}`]: body.value }));
    } catch (revealError) {
      onNotice(revealError instanceof Error ? revealError.message : "The value could not be shown.");
    } finally {
      setBusy(null);
    }
  };

  const restore = async (version: Version) => {
    if (!window.confirm(`Restore the variables saved ${formatTime(version.createdAt)}? Keys added since then are kept. The app keeps running its current values until you redeploy.`)) return;
    setBusy(`restore:${version.id}`);
    try {
      const response = await fetch(`${base}/${version.id}/restore`, { method: "POST" });
      const body = (await response.json()) as ApiMessage;
      if (!response.ok) throw new Error(body.message ?? "The version could not be restored.");
      onNotice(body.message ?? "Version restored.");
      setRestored(true);
      await mutate();
      onRestored();
    } catch (restoreError) {
      onNotice(restoreError instanceof Error ? restoreError.message : "The version could not be restored.");
    } finally {
      setBusy(null);
    }
  };

  const redeploy = async () => {
    setBusy("deploy");
    try {
      const response = await fetch(`/api/applications/${appUuid}/deploy`, { method: "POST" });
      const body = (await response.json()) as ApiMessage;
      if (!response.ok) throw new Error(body.message ?? "The deployment could not be queued.");
      onNotice(body.message ?? "Deployment queued.");
      setRestored(false);
    } catch (deployError) {
      onNotice(deployError instanceof Error ? deployError.message : "The deployment could not be queued.");
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <div className="drawer-state">Loading history…</div>;
  if (error) return <div className="drawer-state error-state">{error.message}</div>;
  const versions = data?.versions ?? [];
  if (!versions.length) {
    return <div className="drawer-state">No history yet. A version is saved every time variables are saved here.</div>;
  }

  return (
    <div className="env-list env-history">
      {restored ? (
        <div className="developer-banner">
          <span>Restored. The app uses the new values after a redeploy.</span>
          <button className="secondary-button" onClick={redeploy} disabled={busy !== null}>{busy === "deploy" ? "Queuing…" : "Redeploy now"}</button>
        </div>
      ) : null}
      {versions.map((version, index) => {
        const isOpen = open === version.id;
        const keys = version.reason === "baseline" ? [] : [...version.summary.added, ...version.summary.changed];
        return (
          <article className="env-item history-item" key={version.id}>
            <button className="history-head" onClick={() => setOpen(isOpen ? null : version.id)} aria-expanded={isOpen}>
              {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span className="history-when">{formatTime(version.createdAt)}</span>
              <span className={`history-reason reason-${version.reason}`}>{REASONS[version.reason]}</span>
              {index === 0 ? <span className="history-current">Latest</span> : null}
            </button>
            <p className="history-meta">{version.createdByEmail} · {describe(version, versions)}</p>
            {isOpen ? (
              <div className="history-body">
                {keys.length ? keys.map((key) => {
                  const shown = values[`${version.id}:${key}`];
                  return (
                    <div className="history-key" key={key}>
                      <code>{key}</code>
                      {shown !== undefined ? <code className="history-value">{shown || "(empty)"}</code> : (
                        <button className="text-button" onClick={() => reveal(version.id, key)} disabled={busy !== null}>
                          <Eye size={13} /> {busy === `${version.id}:${key}` ? "Revealing…" : "Reveal value"}
                        </button>
                      )}
                    </div>
                  );
                }) : <p className="muted-note">No changed values to show for this version.</p>}
                {index > 0 ? (
                  <button className="secondary-button" onClick={() => restore(version)} disabled={busy !== null}>
                    <RotateCcw size={14} /> {busy === `restore:${version.id}` ? "Restoring…" : "Restore this version"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
