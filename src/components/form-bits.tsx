"use client";

import { Check as check, Copy as copy } from "lucide-react";
import { useState } from "react";

// Small form pieces shared by /admin and the client's Team page.

// A generated password is only ever returned once; this keeps it on screen until dismissed.
export function SecretReveal({ label, secret, onDone }: { label: string; secret: string; onDone: () => void }) {
  const Copy = copy;
  const Check = check;
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret-reveal" role="alert">
      <div>
        <strong>{label}</strong>
        <span>Shown once. Send it to the user securely.</span>
      </div>
      <code>{secret}</code>
      <div className="secret-actions">
        <button className="secondary-button" onClick={async () => { await navigator.clipboard.writeText(secret); setCopied(true); }}>
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
        </button>
        <button className="primary-button" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}
