import nodemailer from "nodemailer";

// Outgoing email over SMTP (Codeva's Zoho mailbox in production). Settings come from the
// environment only:
//   SMTP_HOST, SMTP_PORT (465 = TLS from the start, 587 = STARTTLS), SMTP_USER, SMTP_PASSWORD,
//   MAIL_FROM, e.g. "Codeva <console@thecodeva.com>".
// Mail is always encrypted, except to a server on this machine (the tests' local SMTP catcher).

export class MailError extends Error {}

export type MailMessage = { to: string; subject: string; html: string; text: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);

const settings = () => {
  const { SMTP_HOST: host, SMTP_PORT: port, SMTP_USER: user, SMTP_PASSWORD: pass, MAIL_FROM: from } = process.env;
  if (!host || !port || !from) throw new MailError("Email isn't set up on the Console yet.");
  return { host, port: Number(port), user, pass, from };
};

export const sendMail = async (message: MailMessage): Promise<void> => {
  const { host, port, user, pass, from } = settings();
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465 && !LOOPBACK.has(host),
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from, ...message });
  } catch (error) {
    // The SMTP error can name the server and account; it stays in the server log.
    console.error("Sending email failed:", error instanceof Error ? error.message : error);
    throw new MailError("The email couldn't be sent.");
  } finally {
    transport.close();
  }
};
