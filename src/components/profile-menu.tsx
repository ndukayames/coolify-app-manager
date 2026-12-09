"use client";

import { ChevronUp as chevronUp, KeyRound as keyRound, LogOut as logOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

export type ProfileUser = { name: string; email: string; roleLabel: string };

// Accounts created without a name have their email as the name.
const displayName = (user: ProfileUser) => (user.name && user.name !== user.email ? user.name : user.email.split("@")[0]);

const initials = (user: ProfileUser) => {
  const words = displayName(user).split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : words[0]?.[1] ?? "")).toUpperCase() || "?";
};

const signOut = async () => {
  await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  window.location.reload();
};

// Sidebar footer: who is signed in, with change password and sign out. It opens in place (the
// sidebar scrolls, so a floating menu would be clipped).
export function ProfileMenu({ user, children }: { user: ProfileUser; children?: React.ReactNode }) {
  const Chevron = chevronUp;
  const Key = keyRound;
  const SignOut = logOut;
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
        setOpen(false);
        setChanging(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="profile" ref={ref}>
      {open ? (
        <div className="profile-panel">
          {changing ? (
            <ChangePassword onDone={() => setChanging(false)} />
          ) : (
            <>
              <div className="profile-panel-head">
                <strong>{displayName(user)}</strong>
                <small>{user.email}</small>
                <small>{user.roleLabel}</small>
              </div>
              <button className="profile-item" onClick={() => setChanging(true)}><Key size={14} /> Change password</button>
              <button className="profile-item" onClick={signOut}><SignOut size={14} /> Sign out</button>
            </>
          )}
        </div>
      ) : null}
      <div className="profile-row">
        <button className="profile-button" onClick={() => { setOpen(!open); setChanging(false); }} aria-expanded={open} aria-label="Account menu">
          <span className="profile-avatar" aria-hidden>{initials(user)}</span>
          <span className="profile-text">
            <strong>{displayName(user)}</strong>
            <small>{user.roleLabel}</small>
          </span>
          <Chevron size={14} className={`profile-chevron ${open ? "" : "closed"}`} />
        </button>
        {children}
      </div>
    </div>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (next.length < 12) return setError("Use at least 12 characters.");
    if (next !== confirm) return setError("The new passwords don't match.");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Other devices are signed out; this one gets a fresh session.
        body: JSON.stringify({ currentPassword: current, newPassword: next, revokeOtherSessions: true }),
      });
      const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
      if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
      if (body?.code === "INVALID_PASSWORD") throw new Error("Your current password is wrong.");
      if (!response.ok) throw new Error(body?.message ?? "Your password couldn't be changed.");
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "Your password couldn't be changed.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="profile-form">
        <strong>Password changed</strong>
        <small>You&apos;re still signed in here. Other devices were signed out.</small>
        <button className="secondary-button" onClick={onDone}>Done</button>
      </div>
    );
  }

  return (
    <form className="profile-form" onSubmit={submit}>
      <strong>Change password</strong>
      <label>Current password<input type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" autoFocus required /></label>
      <label>New password<input type="password" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" minLength={12} required /></label>
      <label>Type it again<input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" minLength={12} required /></label>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="profile-form-actions">
        <button className="secondary-button" type="button" onClick={onDone} disabled={busy}>Cancel</button>
        <button className="primary-button" type="submit" disabled={busy || !current || !next || !confirm}>{busy ? "Saving…" : "Change"}</button>
      </div>
    </form>
  );
}
