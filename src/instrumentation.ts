export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { migrate } = await import("@/lib/migrate");
  await migrate();

  const { startAuditExport } = await import("@/lib/audit-export");
  startAuditExport();
}
