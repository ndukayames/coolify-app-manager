// Resets two-step sign-in for a user and signs them out everywhere. For when nobody else can do
// it in /admin, e.g. the only admin lost their phone and their backup codes.
//   npm run user:mfa-reset -- --email you@thecodeva.com
import { writeAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { migrate } from "@/lib/migrate";
import { resetUserMfa } from "@/lib/users";
import { parseArgs } from "./prompt";

const main = async () => {
  const { email } = parseArgs(process.argv.slice(2));
  if (!email) throw new Error("Usage: npm run user:mfa-reset -- --email you@thecodeva.com");

  await migrate();
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(email.toLowerCase());
  if (!found) throw new Error(`No user with email ${email}.`);

  await resetUserMfa(found.user.id);
  const tenantId = (found.user as { tenantId?: string | null }).tenantId ?? null;
  writeAudit(
    { userId: null, email: null, role: null, tenantId },
    "admin.user_mfa_reset",
    { type: "user", id: found.user.id, name: found.user.email },
    { via: "server script" },
    null,
  );
  console.log(`Two-step sign-in reset for ${found.user.email}; existing sessions signed out. They set it up again at their next sign-in.`);
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
