"use client";

import {
  ArrowRight as arrowRight,
  Check as check,
  Copy as copy,
  KeyRound as keyRound,
  ShieldCheck as shieldCheck,
  Smartphone as smartphone,
} from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

// Two-step sign-in setup, shown to every signed-in user until they finish it:
// 1. password again, 2. scan the QR code and confirm one code, 3. save the backup codes.
// The secret and the backup codes only ever live in this component's memory.

type Step =
  | { name: "password" }
  | { name: "scan"; totpURI: string; backupCodes: string[] }
  | { name: "codes"; backupCodes: string[] };

const post = async <T,>(path: string, body: unknown): Promise<T> => {
  const response = await fetch(`/api/auth${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!response.ok) {
    throw new Error(response.status === 429 ? "Too many attempts. Wait a minute and try again." : data?.message ?? "That didn't work.");
  }
  return data as T;
};

// "JBSWY3DPEHPK3PXP…" grouped in fours, for typing into an app by hand.
const manualKey = (totpURI: string): string =>
  (new URL(totpURI).searchParams.get("secret") ?? "").replace(/(.{4})/g, "$1 ").trim();

export function MfaSetup({ email, variant = "client" }: { email: string; variant?: "client" | "admin" }) {
  const ArrowRight = arrowRight;
  const Check = check;
  const Copy = copy;
  const Key = keyRound;
  const Shield = shieldCheck;
  const Phone = smartphone;
  const [step, setStep] = useState<Step>({ name: "password" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The QR code is drawn in the browser, so the secret is never sent anywhere else.
  useEffect(() => {
    if (step.name !== "scan") return;
    let cancelled = false;
    QRCode.toDataURL(step.totpURI, { margin: 1, width: 200 })
      .then((url) => { if (!cancelled) setQr(url); })
      .catch(() => { if (!cancelled) setQr(null); });
    return () => { cancelled = true; };
  }, [step]);

  const run = async (event: FormEvent<HTMLFormElement>, action: () => Promise<void>) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  const start = (event: FormEvent<HTMLFormElement>) => run(event, async () => {
    const result = await post<{ totpURI: string; backupCodes: string[] }>("/two-factor/enable", { password });
    setPassword("");
    setStep({ name: "scan", totpURI: result.totpURI, backupCodes: result.backupCodes });
  });

  const confirm = (event: FormEvent<HTMLFormElement>) => run(event, async () => {
    if (step.name !== "scan") return;
    try {
      await post("/two-factor/verify-totp", { code: code.replace(/\s/g, "") });
    } catch {
      throw new Error("That code didn't match. Check the time on your phone is set automatically, then try the newest code.");
    }
    setCode("");
    setStep({ name: "codes", backupCodes: step.backupCodes });
  });

  const signOut = async () => {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    window.location.reload();
  };

  return (
    <main className="auth-page">
      <div className="auth-glow" />
      <section className="auth-card mfa-card" aria-labelledby="mfa-title">
        <div className="auth-mark"><Shield size={20} /></div>
        <span className="utility-label">{variant === "admin" ? "Codeva staff" : "Codeva Console"}</span>
        <h1 id="mfa-title">Set up two-step sign-in</h1>

        {step.name === "password" ? (
          <>
            <p>Signing in to the Console now needs a 6-digit code from an authenticator app as well as your password. You&apos;ll need the app on your phone (Google Authenticator, Microsoft Authenticator, 1Password or similar).</p>
            <form method="post" onSubmit={start}>
              <label htmlFor="mfa-password">Confirm your password</label>
              <div className="auth-input-wrap">
                <Key size={17} />
                <input
                  id="mfa-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  autoFocus
                  required
                />
              </div>
              {error ? <div className="auth-error" role="alert">{error}</div> : null}
              <button className="primary-button auth-submit" type="submit" disabled={busy || !password}>
                {busy ? "Checking…" : "Continue"} <ArrowRight size={16} />
              </button>
            </form>
          </>
        ) : null}

        {step.name === "scan" ? (
          <>
            <p>Scan this with your authenticator app, then enter the 6-digit code it shows.</p>
            <div className="mfa-qr">
              {/* A data URL made in the browser; next/image would add nothing here. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {qr ? <img src={qr} alt="QR code for your authenticator app" width={200} height={200} /> : <div className="mfa-qr-empty"><Phone size={22} /></div>}
            </div>
            <details className="mfa-manual">
              <summary>Can&apos;t scan? Enter the key by hand</summary>
              <code>{manualKey(step.totpURI)}</code>
              <small>Account: {email} · Type: time-based</small>
            </details>
            <form method="post" onSubmit={confirm}>
              <label htmlFor="mfa-code">6-digit code</label>
              <div className="auth-input-wrap">
                <Phone size={17} />
                <input
                  id="mfa-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]{6,7}"
                  maxLength={7}
                  placeholder="123 456"
                  autoFocus
                  required
                />
              </div>
              {error ? <div className="auth-error" role="alert">{error}</div> : null}
              <button className="primary-button auth-submit" type="submit" disabled={busy || code.replace(/\s/g, "").length !== 6}>
                {busy ? "Checking…" : "Turn on two-step sign-in"} <ArrowRight size={16} />
              </button>
            </form>
          </>
        ) : null}

        {step.name === "codes" ? (
          <>
            <p>Two-step sign-in is on. Save these backup codes somewhere safe, like a password manager. Each one works once, if you lose your phone. They won&apos;t be shown again.</p>
            <ul className="mfa-codes" aria-label="Backup codes">
              {step.backupCodes.map((backupCode) => <li key={backupCode}><code>{backupCode}</code></li>)}
            </ul>
            <button
              className="secondary-button mfa-copy"
              type="button"
              onClick={async () => { await navigator.clipboard.writeText(step.backupCodes.join("\n")); setCopied(true); }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy all"}
            </button>
            <label className="mfa-saved">
              <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
              I&apos;ve saved these codes
            </label>
            <button className="primary-button auth-submit" type="button" disabled={!saved} onClick={() => window.location.reload()}>
              Continue to the Console <ArrowRight size={16} />
            </button>
          </>
        ) : null}

        <small>
          Signed in as {email}.{" "}
          {step.name !== "codes" ? <button className="text-button mfa-signout" type="button" onClick={signOut}>Sign out</button> : null}
        </small>
      </section>
    </main>
  );
}
