import { notFound } from "next/navigation";
import { AccessGate } from "@/components/access-gate";
import { AdminConsole } from "@/components/admin/admin-console";
import { MfaSetup } from "@/components/mfa-setup";
import { getAdminSession, getMfaSetupUser, getTenantSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const admin = await getAdminSession();
  if (admin) return <AdminConsole user={{ name: admin.user.name, email: admin.user.email, roleLabel: "Codeva admin" }} />;

  const setupUser = await getMfaSetupUser();
  if (setupUser?.role === "admin") return <MfaSetup email={setupUser.email} variant="admin" />;

  // A signed-in client user gets a plain 404: /admin isn't advertised to them.
  if (setupUser || (await getTenantSession())) notFound();
  return <AccessGate variant="admin" />;
}
