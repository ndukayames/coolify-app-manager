# Codeva Console

A private, dark-mode console for monitoring a Coolify instance, triggering deployments, and managing application environment variables.

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and sign in with an account created by `npm run user:add`. Codeva Console does not include fallback or demo data; Coolify must be configured before application data can load.

## Connect Coolify

Create `.env.local` with your Coolify instance origin, API token, and a private dashboard access key:

```dotenv
COOLIFY_BASE_URL=https://coolify.example.com
COOLIFY_API_TOKEN=your-api-token
DASHBOARD_ACCESS_KEY=your-private-access-key
```

Generate a strong access key with:

```bash
openssl rand -base64 32
```

Create the token in Coolify under **Keys & Tokens → API tokens**. The current feature set needs these permissions:

- `read` for applications and deployments
- `read:sensitive` for environment variables and deployment logs
- `write` for environment variable updates
- `deploy` to trigger deployments

Restart the development server after changing `.env.local`.

## Checks

```bash
npm run lint
npm run build
npm test
```

`npm run build` ends with `scripts/check-client-bundle.mjs`, which fails the build if any file a
browser can download names the platform underneath (Coolify, PgBouncer, Grafana, Nixpacks, our
internal hosts, and so on). Admin screens count too: their JS chunks are public URLs.

## Platform names stay server-side

Clients only ever see Codeva. Code that runs on the server can use the real names; anything that
reaches the browser (UI text, JSON field names, error messages, deployment and audit logs) uses
neutral ones. The admin screens use these labels:

- **Platform** / platform team token — the client's Coolify team API token.
- **Metrics** / metrics token — the client's Grafana org service-account token.
- **Pooler service** — the PgBouncer systemd unit on the database server.

Deployment logs go through `src/lib/deployment-logs.ts`, which drops platform steps and renames
build-tool names in the client's build output. Build types are sent as `auto`, `static`,
`dockerfile`, `image` or `compose`.

Out of the Console's reach: the platform injects `COOLIFY_*` variables into every app container.
Per-app setting `include_coolify_default_variables=false` (Coolify 4.7+) removes
`COOLIFY_SERVER_IP`, `COOLIFY_APP_NAME`, `COOLIFY_PROJECT_NAME` and `COOLIFY_ENVIRONMENT_NAME`;
`COOLIFY_URL`, `COOLIFY_FQDN`, `COOLIFY_BRANCH`, `COOLIFY_RESOURCE_UUID` and
`COOLIFY_CONTAINER_NAME` are always set.

## Access control

The Coolify token and dashboard key remain on the server and are never sent to the browser. A valid dashboard key creates an HttpOnly, same-site session cookie for seven days. Changing `DASHBOARD_ACCESS_KEY` invalidates all existing sessions.

Every Coolify API route verifies the session independently. For a public deployment, use HTTPS and consider adding rate limiting at the reverse proxy or hosting layer.

## Production image

Built from `Dockerfile` (Next standalone output, multi-stage). The final image has no compilers, package managers, curl or wget, and no build args or secrets; env vars are given only to the running container. App files are owned by root and the app runs as uid 1001, so it cannot change its own code.

Run the container with:

```
--read-only
--tmpfs /tmp:rw,noexec,nosuid,size=64m
--tmpfs /app/.next/cache:rw,noexec,nosuid,size=128m,uid=1001,gid=1001
--cap-drop ALL --security-opt no-new-privileges:true --pids-limit 256 --init
```

and a volume at `/app/data` owned by uid 1001 (`DATABASE_PATH=/app/data/app.db`). Only `/app/data`, `/tmp` and the Next cache are writable; nothing in `/tmp` can be executed. `docker cp` cannot read tmpfs, so backups stage their copy in `/app/data`.

Admin scripts in the image (Node only, no npm):

```
docker exec -it <container> node scripts/admin-add.cjs --email you@codeva.test
docker exec -it <container> node scripts/user-password.cjs --email dev@client.com
docker exec -it <container> node scripts/user-mfa-reset.cjs --email you@codeva.test
```

## Security

### Audit log

Every action taken through the Console is recorded in the `audit_event` table and kept for one year:

- sign-in (and failed sign-in), sign-out, password change;
- opening environment variables, revealing one value (key name only), changing them (key names only), deploys, redeploys, rollbacks and app settings changes (field names only);
- every Codeva admin change: clients, users, admins, databases and app plans.

Clients see their own account's events under **Activity**, with Codeva staff actions shown as "Codeva". Admins see everything under **Activity** in `/admin`, filterable by client.

**Never recorded:** env values, passwords, tokens, MFA secrets or backup codes. `recordAudit` drops any detail key that looks like one (`value`, `password`, `token`, `secret`, `code`).

**Client IP** is taken from `CF-Connecting-IP` (set by Cloudflare), then `X-Real-IP`, then the first `X-Forwarded-For` entry.

**Not covered:** changes made directly in Coolify by Codeva staff.

### Team admins and access

Each client user is either a **team admin** or a **member**.

- **Team admins** see every app and database of their client, manage the team under **Team**, and see **Activity**.
- **Members** only see the apps and databases a team admin granted them, at one of two levels:
  - **View**: status, logs, metrics, deployments and settings (read only); database metrics and settings.
  - **Manage**: also deploy, roll back, read and edit env vars, and change app settings.
- A member is always given access when added or demoted, so nobody ends up with an empty Console.
- Nobody can change their own role or remove themselves, so a client always keeps at least one team admin.
- Codeva admins manage any client's team from that client's **Team** tab in `/admin`.

Every API route checks access on the server (`lib/access.ts`): no access answers 404 (as for another client's app), and view-only on a manage action answers 403. All members still act through the client's one Coolify token, so this narrows access inside a client; Coolify keeps clients apart. Team changes are audited as `team.*` events.

Client users created before team roles existed became team admins on the first boot of this version.

### Two-step sign-in (MFA)

Required for every user, admins included. Built on Better Auth's `twoFactor` plugin (authenticator-app codes, TOTP).

- **Setup:** a signed-in user without it can only see the setup page. Every API answers 403 `Set up two-factor authentication to continue.` (checked in `requireTenantSession` / `requireAdminSession`). Setup is: password again, scan the QR code (drawn in the browser), confirm one code, save 10 backup codes (shown once).
- **Sign-in:** the password alone gives no session; the user then enters an app code or a backup code. Each backup code works once. "Trust this device" is refused.
- **Guessing:** 5 wrong codes end a sign-in attempt; 10 wrong codes in a row lock the account for 15 minutes; at most 3 tries per 10 seconds per IP. The IP comes from Cloudflare's `CF-Connecting-IP`.
- **Closed plugin routes:** `disable`, `get-totp-uri`, `generate-backup-codes`, `send-otp`, `verify-otp` answer 404, so a user can't switch it off, read the secret again or skip it.
- **Reset (lost phone):** Codeva admins only, in /admin (client team members and the Admins page). It deletes the user's secret and backup codes and signs them out everywhere; they set it up again at their next sign-in. Admins can't reset their own. If no admin can sign in, run `scripts/user-mfa-reset` on the server (above).
- **Audit:** `auth.mfa_enabled`, `auth.mfa_failed` (method only), `auth.sign_in` (with `mfa: app | backup_code`), `admin.user_mfa_reset`. Secrets and codes are never logged.
- The secret and backup codes are stored encrypted with `BETTER_AUTH_SECRET`. Changing that secret makes everyone set up two-step sign-in again.

### Hidden env values

The env drawer never receives values up front: `GET .../envs` returns each value as `••••••••` with `hasValue`. Clicking the eye calls `GET .../envs/reveal?key=NAME`, which returns that one value and logs `env.value_revealed` with the key name; "Reveal all" calls `?all=1` and logs one `env.values_revealed_all` row listing every key name, so the activity log shows exactly which variable someone looked at. On save, any value still holding the mask (or sent with `unchanged: true`) keeps its current value from Coolify; the mask itself is never written, and a mask on a key with no saved value is rejected. Developer mode shows hidden lines as the mask and keeps them unless edited.

Codeva staff can still see values directly in Coolify; the Console can't log that.

### Env version history

Coolify keeps no history, so the Console stores one. Every save in the env drawer stores the full variable list as a version (encrypted with `TOKEN_ENCRYPTION_KEY`, the same key as client tokens) plus a summary of key names. The latest 50 versions per app are kept.

- **Baseline:** the first save on an app stores the list as it was before, labelled "Starting point".
- **Changes outside the Console:** before every save or restore, the Console compares Coolify's current list with the latest version. If they differ, it stores the current list first as "Changed outside the Console". This is caught at the next save or restore, not at the moment of the change.
- **History tab:** per-key "Reveal value" for added or changed keys (audited as `env.value_revealed` with the version id), and "Restore this version" (audited as `env.restored`). Restore writes that version's values back; keys added since then are kept. It does not redeploy; the drawer offers "Redeploy now".
- Routes: `GET .../envs/versions`, `GET .../envs/versions/[id]?key=NAME`, `POST .../envs/versions/[id]/restore`. All need manage access and are scoped to the client and app.
- Rotating `TOKEN_ENCRYPTION_KEY` makes older versions unreadable (restore and reveal fail for them).

### Off-site audit copy (R2)

Anyone with access to the server could edit the SQLite file, so each finished UTC day is also written to Cloudflare R2 as `audit/YYYY/MM/DD.jsonl`, once, and never overwritten (uploads use `If-None-Match: *`). Missed days are caught up hourly. Without the variables below the export is off and a warning is logged at boot.

One-time setup:

1. In Cloudflare R2, create a bucket (e.g. `codeva-console-audit`).
2. Bucket **Settings → Bucket lock rules → Add rule**: prefix `audit/`, retention **1 year**. Objects under `audit/` then can't be deleted or overwritten for a year, by anyone.
3. **R2 → Manage API tokens → Create API token**: permission **Object Read & Write**, scoped to that bucket only. Copy the access key ID and secret.
4. Set on the Console:
   ```
   AUDIT_R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   AUDIT_R2_BUCKET=codeva-console-audit
   AUDIT_R2_ACCESS_KEY_ID=...
   AUDIT_R2_SECRET_ACCESS_KEY=...
   ```
5. Redeploy. About a minute after boot, yesterday's file should appear in the bucket.
