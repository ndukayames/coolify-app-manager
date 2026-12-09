import type { Metadata } from "next";
import { SetPassword } from "@/components/set-password";

export const dynamic = "force-dynamic";

// The token is in the URL: never send it on to another site, and keep the page out of search.
export const metadata: Metadata = {
  title: "Set your password · Codeva Console",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return <SetPassword token={typeof token === "string" && token ? token : null} />;
}
