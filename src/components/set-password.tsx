"use client";

import { ArrowRight as arrowRight, KeyRound as keyRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

// Opened from the welcome, admin-reset and forgot-password emails. The token works once.
export function SetPassword({ token }: { token: string | null }) {
  const ArrowRight = arrowRight;
  const Key = keyRound;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(!token);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  // Keep the token out of the address bar and browser history once the page has it.
  useEffect(() => {
    if (token) window.history.replaceState(null, "", "/set-password");
  }, [token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (password.length < 12) return setError("Use at least 12 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
      if (body?.code === "INVALID_TOKEN") {
        setExpired(true);
        return;
      }
      if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
      if (!response.ok) throw new Error(body?.message ?? "Your password couldn't be set.");
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch (setError_) {
      setError(setError_ instanceof Error ? setError_.message : "Your password couldn't be set.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-glow" />
      <section className="auth-card" aria-labelledby="set-password-title">
        <div className="auth-mark"><Key size={20} /></div>
        <span className="utility-label">Codeva Console</span>
        {done ? (
          <>
            <h1 id="set-password-title">Password set</h1>
            <p>Sign in with your email and new password. If you haven&apos;t set up two-step sign-in yet, you&apos;ll do that next.</p>
            <Link className="primary-button auth-submit" href="/">Sign in <ArrowRight size={16} /></Link>
          </>
        ) : expired ? (
          <>
            <h1 id="set-password-title">This link has expired</h1>
            <p>Links work once, and only the newest one you were sent works. Ask for a new link from the sign-in page, or ask your team admin to resend your welcome email.</p>
            <Link className="primary-button auth-submit" href="/">Go to sign in <ArrowRight size={16} /></Link>
          </>
        ) : (
          <>
            <h1 id="set-password-title">Choose your password</h1>
            <p>Use at least 12 characters. A password manager can make one for you.</p>
            <form method="post" onSubmit={submit}>
              <label htmlFor="new-password">New password</label>
              <div className="auth-input-wrap">
                <Key size={17} />
                <input id="new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={12} autoFocus required />
              </div>
              <label htmlFor="confirm-password">Type it again</label>
              <div className="auth-input-wrap">
                <Key size={17} />
                <input id="confirm-password" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" minLength={12} required />
              </div>
              {error ? <div className="auth-error" role="alert">{error}</div> : null}
              <button className="primary-button auth-submit" type="submit" disabled={busy || !password || !confirm}>
                {busy ? "Saving…" : "Set password"} <ArrowRight size={16} />
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
