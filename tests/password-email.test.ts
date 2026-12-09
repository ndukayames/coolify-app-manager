// End to end through the real code: a real SMTP server on localhost receives the mail, links are
// read out of the received email, and Better Auth's own HTTP handler sets the password and signs
// in. Nothing is mocked.
//   npm test
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { SMTPServer } from "smtp-server";

type Received = { to: string; raw: string };
const inbox: Received[] = [];
const dir = mkdtempSync(join(tmpdir(), "console-mail-test-"));
const BASE = "http://localhost:3999";

const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  onData(stream, session, callback) {
    let raw = "";
    stream.on("data", (chunk: Buffer) => { raw += chunk.toString(); });
    stream.on("end", () => {
      inbox.push({ to: session.envelope.rcptTo.map((rcpt) => rcpt.address).join(","), raw });
      callback();
    });
  },
});

// Quoted-printable bodies wrap long lines; undo that before looking for the link.
const decode = (raw: string) => raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
const linkIn = (mail: Received) => {
  const match = decode(mail.raw).match(/http:\/\/localhost:3999\/set-password\?token=([A-Za-z0-9_-]+)/);
  assert.ok(match, "the email has a /set-password link");
  return match[1];
};

const waitForMail = async (count: number) => {
  for (let i = 0; i < 50 && inbox.length < count; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(inbox.length, count, `expected ${count} email(s)`);
  return inbox[count - 1];
};

let lib: {
  auth: typeof import("@/lib/auth").auth;
  users: typeof import("@/lib/users");
  tenants: typeof import("@/lib/tenants");
  db: typeof import("@/lib/db").db;
};

const call = async (path: string, body: unknown) => {
  const response = await lib.auth.handler(new Request(`${BASE}/api/auth${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> | null };
};

before(async () => {
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  const port = (smtp.server.address() as AddressInfo).port;
  Object.assign(process.env, {
    DATABASE_PATH: join(dir, "app.db"),
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0000",
    BETTER_AUTH_URL: BASE,
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(port),
    MAIL_FROM: "Codeva <console@example.test>",
  });
  const { migrate } = await import("@/lib/migrate");
  await migrate();
  lib = {
    auth: (await import("@/lib/auth")).auth,
    users: await import("@/lib/users"),
    tenants: await import("@/lib/tenants"),
    db: (await import("@/lib/db")).db,
  };
});

after(() => {
  smtp.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => { inbox.length = 0; });

describe("welcome email", () => {
  test("new member gets a branded email, sets a password from the link and signs in", async () => {
    const tenantId = lib.tenants.createTenant("Acme Ltd", "coolify-token-placeholder");
    const { id } = await lib.users.createUser({ email: "ada@acme.test", name: "Ada", role: "client", tenantId, teamRole: "member" });
    await lib.users.sendWelcomeEmail(id);

    const mail = await waitForMail(1);
    assert.equal(mail.to, "ada@acme.test");
    const text = decode(mail.raw);
    assert.match(text, /Subject: You've been added to Codeva Console/);
    assert.match(text, /Hello Ada,/);
    assert.match(text, /Acme Ltd team/);
    assert.match(text, /expires in 48 hours/);
    assert.doesNotMatch(text, /coolify/i, "client email never names tooling");

    const token = linkIn(mail);
    const reset = await call("/reset-password", { token, newPassword: "a-good-long-password" });
    assert.equal(reset.status, 200);

    const signIn = await call("/sign-in/email", { email: "ada@acme.test", password: "a-good-long-password" });
    assert.equal(signIn.status, 200, "signs in with the password they chose");

    const reuse = await call("/reset-password", { token, newPassword: "another-long-password" });
    assert.equal(reuse.body?.code, "INVALID_TOKEN", "a link works once");
  });

  test("resending makes the older link stop working", async () => {
    const tenantId = lib.tenants.createTenant("Beta Ltd", "coolify-token-placeholder");
    const { id } = await lib.users.createUser({ email: "bo@beta.test", role: "client", tenantId });
    await lib.users.sendWelcomeEmail(id);
    const first = linkIn(await waitForMail(1));
    await lib.users.sendWelcomeEmail(id);
    const second = linkIn(await waitForMail(2));

    assert.match(decode(inbox[1].raw), /Hello,/, "no name: plain greeting, not the email address");
    assert.equal((await call("/reset-password", { token: first, newPassword: "a-good-long-password" })).body?.code, "INVALID_TOKEN");
    assert.equal((await call("/reset-password", { token: second, newPassword: "a-good-long-password" })).status, 200);
  });

  test("an unreachable mail server is reported, not swallowed", async () => {
    const { id } = await lib.users.createUser({ email: "cy@acme.test", role: "admin", tenantId: null });
    const port = process.env.SMTP_PORT;
    process.env.SMTP_PORT = "1"; // nothing listens there
    try {
      const failure = await lib.users.emailFailure(() => lib.users.sendWelcomeEmail(id));
      assert.equal(failure, "The email couldn't be sent.");
    } finally {
      process.env.SMTP_PORT = port;
    }
    const left = lib.db.prepare("SELECT COUNT(*) AS n FROM verification WHERE value = ?").get(id) as { n: number };
    assert.equal(left.n, 0, "the unsent link is removed");
  });
});

describe("admin reset", () => {
  test("old password stops working, sessions end, and a reset email arrives", async () => {
    const { id } = await lib.users.createUser({ email: "dee@acme.test", role: "admin", tenantId: null });
    await lib.users.sendWelcomeEmail(id);
    await call("/reset-password", { token: linkIn(await waitForMail(1)), newPassword: "first-long-password" });
    assert.equal((await call("/sign-in/email", { email: "dee@acme.test", password: "first-long-password" })).status, 200);

    await lib.users.resetUserPassword(id);
    const mail = await waitForMail(2);
    assert.match(decode(mail.raw), /An admin reset the password for dee@acme.test/);
    assert.equal((await call("/sign-in/email", { email: "dee@acme.test", password: "first-long-password" })).status, 401);
    const sessions = lib.db.prepare("SELECT COUNT(*) AS n FROM session WHERE userId = ?").get(id) as { n: number };
    assert.equal(sessions.n, 0);

    assert.equal((await call("/reset-password", { token: linkIn(mail), newPassword: "second-long-password" })).status, 200);
    assert.equal((await call("/sign-in/email", { email: "dee@acme.test", password: "second-long-password" })).status, 200);
  });
});

describe("forgot password", () => {
  test("known email gets a 1-hour link; unknown email gets the same answer and no mail", async () => {
    const { id } = await lib.users.createUser({ email: "eve@acme.test", role: "admin", tenantId: null });

    const unknown = await call("/request-password-reset", { email: "nobody@acme.test" });
    const known = await call("/request-password-reset", { email: "eve@acme.test" });
    assert.equal(unknown.status, 200);
    assert.deepEqual(unknown.body, known.body, "same reply either way");

    const mail = await waitForMail(1);
    assert.equal(mail.to, "eve@acme.test");
    assert.match(decode(mail.raw), /expires in 1 hour/);
    assert.equal((await call("/reset-password", { token: linkIn(mail), newPassword: "short" })).status, 400, "12-character minimum");
    assert.equal((await call("/reset-password", { token: linkIn(mail), newPassword: "a-good-long-password" })).status, 200);
    assert.equal((await call("/sign-in/email", { email: "eve@acme.test", password: "a-good-long-password" })).status, 200);

    const audit = lib.db.prepare("SELECT action FROM audit_event WHERE user_id = ? ORDER BY seq").all(id) as { action: string }[];
    assert.deepEqual(audit.map((row) => row.action).filter((action) => action.startsWith("auth.password")), ["auth.password_reset_requested", "auth.password_reset"]);
  });

  test("at most 3 emails per account per hour", async () => {
    await lib.users.createUser({ email: "fay@acme.test", role: "admin", tenantId: null });
    for (let i = 0; i < 5; i += 1) assert.equal((await call("/request-password-reset", { email: "fay@acme.test" })).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(inbox.length, 3);
  });
});

describe("change password (profile menu)", () => {
  test("keeps this session, ends other sessions, and is audited", async () => {
    const { id, password } = await lib.users.createUser({ email: "gus@acme.test", role: "admin", tenantId: null });
    const signIn = async () => {
      const response = await lib.auth.handler(new Request(`${BASE}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE },
        body: JSON.stringify({ email: "gus@acme.test", password }),
      }));
      assert.equal(response.status, 200);
      return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
    };
    const here = await signIn();
    await signIn(); // another device

    const response = await lib.auth.handler(new Request(`${BASE}/api/auth/change-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, cookie: here },
      body: JSON.stringify({ currentPassword: password, newPassword: "a-brand-new-password", revokeOtherSessions: true }),
    }));
    assert.equal(response.status, 200);
    const sessions = lib.db.prepare("SELECT COUNT(*) AS n FROM session WHERE userId = ?").get(id) as { n: number };
    assert.equal(sessions.n, 1, "only the session that changed it remains");
    assert.equal((await call("/sign-in/email", { email: "gus@acme.test", password: "a-brand-new-password" })).status, 200);
    const audit = lib.db.prepare("SELECT action FROM audit_event WHERE user_id = ? AND action = 'auth.password_changed'").all(id);
    assert.equal(audit.length, 1);
  });
});
