import { redirect } from "next/navigation";
import { AccessGate } from "@/components/access-gate";
import { Dashboard } from "@/components/dashboard";
import { MfaSetup } from "@/components/mfa-setup";
import { getMfaSetupUser, getTenantSession, isAdminSignedIn } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  // Admins have no client view; they work in /admin.
  if (await isAdminSignedIn()) redirect("/admin");
  const session = await getTenantSession();
  if (session) {
    const role = session.user.teamRole === "admin" ? "Team admin" : "Member";
    return <Dashboard user={{ name: session.user.name, email: session.user.email, roleLabel: `${role} · ${session.tenant.name}` }} isTeamAdmin={session.user.teamRole === "admin"} />;
  }

  // Signed in, but two-step sign-in isn't set up yet: nothing else is reachable until it is.
  const setupUser = await getMfaSetupUser();
  if (setupUser) return <MfaSetup email={setupUser.email} />;
  return <AccessGate />;
}
