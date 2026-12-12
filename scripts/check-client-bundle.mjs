// Fails the build if any file a browser can download names the platform underneath the Console.
// Clients see "Codeva"; the tools we run on (and our internal hostnames) stay out of every
// static chunk and prerendered page, including the admin screens: their chunks are public URLs.
//   node scripts/check-client-bundle.mjs   (runs after `next build` in `npm run build`)
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const terms = [
  "coolify", "pgbouncer", "grafana", "loki", "prometheus", "traefik", "nixpacks", "railpack",
  "railwayapp", "hetzner", "vultr", "tailscale", "pgbackrest", "db-agent", "dbagent", "pg_lsclusters",
  "registry.thecodeva", "server.thecodeva", "reel-traffic",
];
const pattern = new RegExp(terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");

// Static chunks and CSS, plus pages rendered at build time.
const roots = [".next/static", ".next/server/app"];
const shipped = (path) => path.startsWith(".next/static/") || /\.(html|rsc|meta|body)$/.test(path);

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (shipped(path) && !path.endsWith(".map")) files.push(path);
  }
};
for (const root of roots) if (existsSync(root)) walk(root);
if (!files.length) {
  console.error("check-client-bundle: no build output found. Run `next build` first.");
  process.exit(1);
}

const hits = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(pattern)) {
    const start = Math.max(0, match.index - 40);
    hits.push(`${file}: …${text.slice(start, match.index + match[0].length + 40).replace(/\s+/g, " ")}…`);
  }
}

if (hits.length) {
  console.error(`check-client-bundle: ${hits.length} platform name(s) in browser-delivered files:`);
  for (const hit of hits.slice(0, 50)) console.error(`  ${hit}`);
  process.exit(1);
}
console.log(`check-client-bundle: ${files.length} browser-delivered files, no platform names.`);
