import { createHash, createHmac } from "node:crypto";
import { db } from "@/lib/db";

// Off-site copy of the audit log. Each finished UTC day is written once to Cloudflare R2 as
// audit/YYYY/MM/DD.jsonl (one event per line, oldest first). The bucket has a lock rule, and the
// upload refuses to overwrite (If-None-Match: *), so a day can't be changed afterwards even by
// someone with full access to the Console. audit_export records which days are done, so missed
// days are caught up on the next run.

type R2Config = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

const readConfig = (): R2Config | null => {
  const endpoint = process.env.AUDIT_R2_ENDPOINT?.replace(/\/+$/, "");
  const bucket = process.env.AUDIT_R2_BUCKET;
  const accessKeyId = process.env.AUDIT_R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AUDIT_R2_SECRET_ACCESS_KEY;
  return endpoint && bucket && accessKeyId && secretAccessKey ? { endpoint, bucket, accessKeyId, secretAccessKey } : null;
};

const sha256Hex = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string): Buffer => createHmac("sha256", key).update(data).digest();

// AWS Signature V4 for one S3 PUT. R2 uses region "auto" and path-style URLs.
const putObject = async (config: R2Config, key: string, body: string): Promise<Response> => {
  const url = new URL(`${config.endpoint}/${config.bucket}/${key}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const headers: Record<string, string> = {
    "content-type": "application/x-ndjson",
    host: url.host,
    "if-none-match": "*",
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalRequest = [
    "PUT",
    url.pathname.split("/").map(encodeURIComponent).join("/"),
    "",
    ...Object.keys(headers).sort().map((name) => `${name}:${headers[name]}`),
    "",
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${day}/auto/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, day), "auto"), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");

  const { host: _host, ...sendHeaders } = headers;
  void _host;
  return fetch(url, {
    method: "PUT",
    headers: {
      ...sendHeaders,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    body,
    cache: "no-store",
  });
};

const nextDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

// Days that still need exporting, oldest first: from the day after the last export (or the first
// event), up to yesterday. At most `limit` per run, so a long catch-up is spread out.
const pendingDays = (limit: number): string[] => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const last = (db.prepare("SELECT MAX(day) AS day FROM audit_export").get() as { day: string | null }).day;
  const first = (db.prepare("SELECT substr(MIN(at), 1, 10) AS day FROM audit_event").get() as { day: string | null }).day;
  let day = last ? nextDay(last) : first;
  const days: string[] = [];
  while (day && day <= yesterday && days.length < limit) {
    days.push(day);
    day = nextDay(day);
  }
  return days;
};

const recordExport = db.prepare("INSERT OR IGNORE INTO audit_export (day, rows, sha256) VALUES (?, ?, ?)");

export const exportAuditDays = async (limit = 31): Promise<void> => {
  const config = readConfig();
  if (!config) return;

  for (const day of pendingDays(limit)) {
    const rows = db
      .prepare("SELECT * FROM audit_event WHERE at >= ? AND at < ? ORDER BY seq")
      .all(`${day}T00:00:00.000Z`, `${nextDay(day)}T00:00:00.000Z`) as Record<string, unknown>[];
    // Days with no events are still written, so a missing file always means a gap.
    const body = rows.map((row) => JSON.stringify({ ...row, detail: row.detail ? JSON.parse(row.detail as string) : null })).join("\n");
    const key = `audit/${day.replaceAll("-", "/")}.jsonl`;
    const hash = sha256Hex(body);

    const response = await putObject(config, key, body);
    if (response.status === 412) {
      // Already there (e.g. the Console DB was restored from a backup). Never overwrite; move on.
      console.error(`Audit export: ${key} already exists in R2, left unchanged.`);
    } else if (!response.ok) {
      throw new Error(`Audit export of ${key} failed: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
    }
    recordExport.run(day, rows.length, hash);
  }
};

const globalForExport = globalThis as unknown as { auditExportTimer?: NodeJS.Timeout };

// Runs shortly after boot and then hourly; each run only does days not yet exported.
export const startAuditExport = (): void => {
  if (globalForExport.auditExportTimer) return;
  if (!readConfig()) {
    console.warn("Audit export to R2 is off: set AUDIT_R2_ENDPOINT, AUDIT_R2_BUCKET, AUDIT_R2_ACCESS_KEY_ID and AUDIT_R2_SECRET_ACCESS_KEY.");
    return;
  }
  const run = () => exportAuditDays().catch((error: unknown) => console.error("Audit export failed:", error));
  setTimeout(run, 60_000).unref();
  globalForExport.auditExportTimer = setInterval(run, 60 * 60_000);
  globalForExport.auditExportTimer.unref();
};
