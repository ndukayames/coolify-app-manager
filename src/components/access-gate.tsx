"use client";

import {
  ArrowRight as arrowRight,
  KeyRound as keyRound,
  Mail as mail,
  ShieldCheck as shieldCheck,
  Smartphone as smartphone,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";

export function AccessGate({ variant = "client" }: { variant?: "client" | "admin" }) {
  const ArrowRight = arrowRight;
  const Key = keyRound;
  const Mail = mail;
  const Shield = shieldCheck;
  const Phone = smartphone;
  const router = useRouter();
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  // After a correct password, users with two-step sign-in on are asked for a code.
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState<string>("");
  const [useBackupCode, setUseBackupCode] = useState<boolean>(false);

  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = (await response.json().catch(() => null)) as { message?: string; twoFactorRedirect?: boolean } | null;
      if (!response.ok) {
        throw new Error(response.status === 429 ? "Too many attempts. Try again shortly." : body?.message ?? "Sign-in failed.");
      }
      setPassword("");
      if (body?.twoFactorRedirect) {
        setStep("code");
        return;
      }
      router.refresh();
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Sign-in failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const path = useBackupCode ? "/api/auth/two-factor/verify-backup-code" : "/api/auth/two-factor/verify-totp";
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: useBackupCode ? code.trim() : code.replace(/\s/g, "") }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { code?: string } | null;
        // The sign-in attempt has ended (too many wrong codes, or it expired): start again.
        if (body?.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" || body?.code === "INVALID_TWO_FACTOR_COOKIE") {
          setStep("password");
          setCode("");
          throw new Error("Too many wrong codes, or the sign-in timed out. Sign in again.");
        }
        if (body?.code === "ACCOUNT_TEMPORARILY_LOCKED") throw new Error("Too many wrong codes. Try again in 15 minutes.");
        if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
        throw new Error("That code didn't work.");
      }
      router.refresh();
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "That code didn't work.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (step === "code") {
    return (
      <main className="auth-page">
        <div className="auth-glow" />
        <section className="auth-card" aria-labelledby="code-title">
          <div className="auth-mark"><Shield size={20} /></div>
          <span className="utility-label">Two-step sign-in</span>
          <h1 id="code-title">Enter your code</h1>
          <p>{useBackupCode ? "Enter one of your backup codes. Each code works once." : "Open your authenticator app and enter the 6-digit code for Codeva Console."}</p>

          <form method="post" onSubmit={verify}>
            <label htmlFor="code">{useBackupCode ? "Backup code" : "6-digit code"}</label>
            <div className="auth-input-wrap">
              {useBackupCode ? <Key size={17} /> : <Phone size={17} />}
              <input
                id="code"
                name="code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode={useBackupCode ? "text" : "numeric"}
                autoComplete="one-time-code"
                placeholder={useBackupCode ? "xxxxx-xxxxx" : "123 456"}
                maxLength={useBackupCode ? 32 : 7}
                autoFocus
                required
              />
            </div>
            {error ? <div className="auth-error" role="alert">{error}</div> : null}
            <button className="primary-button auth-submit" type="submit" disabled={isSubmitting || !code.trim()}>
              {isSubmitting ? "Checking…" : "Sign in"} <ArrowRight size={16} />
            </button>
          </form>

          <small>
            <button className="text-button mfa-signout" type="button" onClick={() => { setUseBackupCode(!useBackupCode); setCode(""); setError(null); }}>
              {useBackupCode ? "Use the authenticator app instead" : "Lost your phone? Use a backup code"}
            </button>
          </small>
        </section>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <div className="auth-glow" />
      <section className="auth-card" aria-labelledby="access-title">
        <div className="auth-mark"><Shield size={20} /></div>
        <span className="utility-label">{variant === "admin" ? "Codeva staff" : "Private console"}</span>
        <h1 id="access-title">{variant === "admin" ? "Codeva Console admin" : "Sign in to Codeva Console"}</h1>
        <p>{variant === "admin" ? "Sign in with your Codeva admin account." : "Use the account Codeva created for you."}</p>

        <form method="post" onSubmit={authenticate}>
          <label htmlFor="email">Email</label>
          <div className="auth-input-wrap">
            <Mail size={17} />
            <input
              id="email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              autoComplete="username"
              autoFocus
              required
            />
          </div>
          <label htmlFor="password">Password</label>
          <div className="auth-input-wrap">
            <Key size={17} />
            <input
              id="password"
              name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your password"
              autoComplete="current-password"
              required
            />
          </div>
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          <button className="primary-button auth-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Continue"} <ArrowRight size={16} />
          </button>
        </form>

        <small>Sessions expire after seven days.</small>
      </section>
    </main>
  );
}
