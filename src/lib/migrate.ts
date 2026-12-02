import { getMigrations } from "better-auth/db/migration";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

// Creates or updates Better Auth's tables (user, session, account, verification).
// The tenant table is created in lib/db.ts. Safe to run on every boot.
export const migrate = async (): Promise<void> => {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  // Client users from before team roles existed become team admins, so nobody loses access.
  db.prepare("UPDATE user SET teamRole = 'admin' WHERE COALESCE(role, 'client') = 'client' AND teamRole IS NULL").run();
};
