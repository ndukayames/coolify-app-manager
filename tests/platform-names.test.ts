// Clients must never see the names of the tools underneath the Console. These run the real
// deployment-log sanitiser and app-details mapping on input shaped like the platform's own output
// (taken from a real auto-detected Node build). Nothing is mocked.
//   npm test
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { toAppDetails } from "../src/lib/app-details";
import { sanitizeDeploymentLogs } from "../src/lib/deployment-logs";

const platformNames = /coolify|nixpacks|railpack|railwayapp|traefik|hetzner|tailscale|thecodeva/i;

const buildOutput = [
  "#0 building with \"default\" instance using docker driver",
  "#2 [internal] load metadata for ghcr.io/railwayapp/nixpacks:ubuntu-1745885067",
  `#3 [stage-0  1/11] FROM ghcr.io/railwayapp/nixpacks:ubuntu-1745885067@sha256:${"a".repeat(64)}`,
  "#7 [stage-0  3/11] COPY .nixpacks/nixpkgs-31fb2146.nix .nixpacks/nixpkgs-31fb2146.nix",
  "#8 [stage-0  4/11] RUN nix-env -if .nixpacks/nixpkgs-31fb2146.nix && nix-collect-garbage -d",
  "#8 36.06 unpacking 'https://github.com/railwayapp/nix-npm-overlay/archive/main.tar.gz' into the Git cache...",
  "#16 [stage-0  9/11] RUN bun run build",
  "#16 0.122 $ tsc -p tsconfig.json",
  "#19 naming to registry.thecodeva.com/gm9qerrre9qkz45006n6qmex:e9bddac done",
  " - UndefinedVar: Usage of undefined variable '$NIXPACKS_PATH' (line 18)",
  " - SecretsUsedInArgOrEnv: Do not use ARG or ENV instructions for sensitive data (ARG \"COOLIFY_URL\") (line 11)",
].join("\n");

const rawLog = JSON.stringify([
  { output: "Starting deployment of Acme/api:main to app-server-3-h.", type: "stdout", timestamp: "2026-12-07T08:24:01Z", hidden: false },
  { output: "Found application type: node.", type: "stdout", timestamp: "2026-12-07T08:24:03Z", hidden: false },
  { command: "docker exec abc bash -c 'bash /artifacts/build.sh'", output: buildOutput, type: "stdout", timestamp: "2026-12-07T08:25:00Z", hidden: true },
  { output: "Rolling update completed.", type: "stdout", timestamp: "2026-12-07T08:26:40Z", hidden: false },
]);

describe("deployment logs", () => {
  const lines = sanitizeDeploymentLogs(rawLog);

  test("keep the client's own build output", () => {
    assert.ok(lines.some((line) => line.message.includes("bun run build")));
    assert.ok(lines.some((line) => line.message.includes("tsc -p tsconfig.json")));
    assert.ok(lines.some((line) => line.message === "Release completed."));
  });

  test("never name the platform's tools or hosts", () => {
    const leaks = lines.filter((line) => platformNames.test(line.message)).map((line) => line.message);
    assert.deepEqual(leaks, []);
  });
});

describe("app details", () => {
  const raw = (buildPack: string) => toAppDetails({ uuid: "u1", name: "api", build_pack: buildPack, settings: {} });

  test("build types are neutral ids", () => {
    assert.equal(raw("nixpacks").buildPack, "auto");
    assert.equal(raw("railpack").buildPack, "auto");
    assert.equal(raw("dockerfile").buildPack, "dockerfile");
    assert.equal(raw("dockerimage").buildPack, "image");
    assert.equal(raw("dockercompose").buildPack, "compose");
    assert.equal(raw("static").buildPack, "static");
  });

  test("nothing in the details names the platform", () => {
    assert.doesNotMatch(JSON.stringify(raw("nixpacks")), platformNames);
  });
});
