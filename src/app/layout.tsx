import type { Metadata } from "next";
import { connection } from "next/server";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

// CONSOLE_ENV=staging marks a non-production copy: a fixed label on every page and a tab title
// prefix, so nobody mistakes it for the real Console. Read at request time, not build time.
const isStaging = () => process.env.CONSOLE_ENV === "staging";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return {
    title: isStaging() ? "Staging · Codeva Console" : "Codeva Console",
    description: "Codeva Console — your apps and deployments.",
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        {children}
        {isStaging() ? <div className="env-label" role="note">Staging</div> : null}
      </body>
    </html>
  );
}
