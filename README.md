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
```

## Access control

The Coolify token and dashboard key remain on the server and are never sent to the browser. A valid dashboard key creates an HttpOnly, same-site session cookie for seven days. Changing `DASHBOARD_ACCESS_KEY` invalidates all existing sessions.

Every Coolify API route verifies the session independently. For a public deployment, use HTTPS and consider adding rate limiting at the reverse proxy or hosting layer.

## Security

### Audit log

Every action taken through the Console is recorded in the `audit_event` table and kept for one year:

- sign-in (and failed sign-in), sign-out, password change;
- opening environment variables, changing them (key names only), deploys, redeploys, rollbacks and app settings changes (field names only);
- every Codeva admin change: clients, users, admins, databases and app plans.

Clients see their own account's events under **Activity**, with Codeva staff actions shown as "Codeva". Admins see everything under **Activity** in `/admin`, filterable by client.

**Never recorded:** env values, passwords, tokens, MFA secrets or backup codes. `recordAudit` drops any detail key that looks like one (`value`, `password`, `token`, `secret`, `code`).

**Client IP** is taken from `CF-Connecting-IP` (set by Cloudflare), then `X-Real-IP`, then the first `X-Forwarded-For` entry.

**Not covered:** changes made directly in Coolify by Codeva staff.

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
