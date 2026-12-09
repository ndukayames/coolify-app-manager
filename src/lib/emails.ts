import type { MailMessage } from "@/lib/mail";

// Codeva's branded email layout (from WORK/email-templates/codeva-base-template.html): table layout
// and inline styles only, so it survives Gmail and Outlook. Every value placed in it is escaped.

const SANS = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";

const escape = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

type Email = {
  subject: string;
  headline: string;
  greeting: string;
  paragraphs: string[];
  button: { label: string; url: string };
  note: string;
  footnote: string;
};

const paragraph = (text: string, last = false) =>
  `<p style="margin:0 0 ${last ? 0 : 14}px 0;font-family:${SANS};font-size:15px;line-height:1.62;color:#43565B;">${escape(text)}</p>`;

const render = (email: Email): MailMessage & { to: "" } => {
  const url = escape(email.button.url);
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(email.subject)}</title></head>
<body style="margin:0;padding:0;background:#EDF1F0;">
<div style="padding:32px 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;margin:0 auto;background:#FFFFFF;border-collapse:collapse;border:1px solid #DDE7E5;">
  <tr>
    <td style="background:#12262B;padding:28px 40px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
        <tr>
          <td style="font-family:${SANS};font-size:19px;font-weight:700;color:#FFFFFF;letter-spacing:1.5px;">CODEVA<span style="color:#4FB3A9;">&nbsp;LTD</span></td>
          <td align="right" style="font-family:${SANS};font-size:10px;font-weight:600;color:#8FB5B3;letter-spacing:1.6px;text-transform:uppercase;">Codeva Console</td>
        </tr>
      </table>
    </td>
  </tr>
  <tr><td style="height:3px;background:#0E7C7B;font-size:0;line-height:0;">&nbsp;</td></tr>
  <tr>
    <td style="padding:36px 40px 8px 40px;">
      <h1 style="margin:0 0 18px 0;font-family:${SANS};font-size:24px;line-height:1.25;font-weight:700;color:#12262B;letter-spacing:-0.4px;">${escape(email.headline)}</h1>
      ${paragraph(email.greeting)}
      ${email.paragraphs.map((text, index) => paragraph(text, index === email.paragraphs.length - 1)).join("\n      ")}
    </td>
  </tr>
  <tr>
    <td style="padding:28px 40px 0 40px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="background:#0E7C7B;">
          <a href="${url}" style="display:inline-block;padding:13px 26px;font-family:${SANS};font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;">${escape(email.button.label)}</a>
        </td></tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="padding:28px 40px 0 40px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
        <tr>
          <td style="width:4px;background:#0E7C7B;font-size:0;line-height:0;">&nbsp;</td>
          <td style="background:#F5FAF9;padding:18px 22px;font-family:${SANS};font-size:14px;line-height:1.6;color:#43565B;">${escape(email.note)}</td>
        </tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="padding:22px 40px 0 40px;font-family:${SANS};font-size:13px;line-height:1.6;color:#7C8F94;">
      If the button doesn't work, copy this link into your browser:<br><a href="${url}" style="color:#0E7C7B;word-break:break-all;">${url}</a>
    </td>
  </tr>
  <tr>
    <td style="padding:28px 40px 36px 40px;">
      <p style="margin:0 0 4px 0;font-family:${SANS};font-size:14.5px;line-height:1.6;color:#43565B;">Best regards,</p>
      <p style="margin:0;font-family:${SANS};font-size:14.5px;line-height:1.6;font-weight:700;color:#12262B;">Codeva LTD</p>
    </td>
  </tr>
  <tr>
    <td style="background:#F5FAF9;border-top:1px solid #DDE7E5;padding:20px 40px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
        <tr>
          <td style="font-family:${SANS};font-size:12px;line-height:1.5;color:#7C8F94;">${escape(email.footnote)}</td>
          <td align="right" style="font-family:${SANS};font-size:12px;"><a href="https://thecodeva.com/" style="color:#0E7C7B;text-decoration:none;font-weight:600;">thecodeva.com</a></td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</div>
</body></html>`;

  const text = [
    email.headline,
    "",
    email.greeting,
    "",
    ...email.paragraphs.flatMap((line) => [line, ""]),
    `${email.button.label}: ${email.button.url}`,
    "",
    email.note,
    "",
    "Best regards,",
    "Codeva LTD",
    "",
    email.footnote,
  ].join("\n");

  return { to: "", subject: email.subject, html, text };
};

// A generated account has its email as its name; greet those without one.
const greeting = (name: string | null | undefined) => {
  const clean = name?.trim();
  return clean && !clean.includes("@") ? `Hello ${clean},` : "Hello,";
};

export const welcomeEmail = (input: { to: string; name?: string | null; team: string | null; url: string; hours: number }): MailMessage => ({
  ...render({
    subject: "You've been added to Codeva Console",
    headline: "Welcome to Codeva Console",
    greeting: greeting(input.name),
    paragraphs: [
      input.team
        ? `You've been added to the ${input.team} team on Codeva Console. It's where you see your apps and databases, their deployments, logs and usage.`
        : "You've been added as a Codeva admin on Codeva Console.",
      `Your sign-in email is ${input.to}. Set a password to get started.`,
    ],
    button: { label: "Set your password", url: input.url },
    note: `This link works once and expires in ${input.hours} hours. After you set your password, you'll set up two-step sign-in with an authenticator app on your phone.`,
    footnote: "If you weren't expecting this, you can ignore this email.",
  }),
  to: input.to,
});

export const resetEmail = (input: { to: string; name?: string | null; url: string; hours: number; byAdmin: boolean }): MailMessage => {
  const expiry = input.hours === 1 ? "1 hour" : `${input.hours} hours`;
  return {
    ...render({
      subject: "Reset your Codeva Console password",
      headline: "Reset your password",
      greeting: greeting(input.name),
      paragraphs: input.byAdmin
        ? [`An admin reset the password for ${input.to} on Codeva Console. Your old password no longer works, and you were signed out.`, "Choose a new password to sign in again."]
        : [`We received a request to reset the password for ${input.to} on Codeva Console.`, "Choose a new password below."],
      button: { label: "Choose a new password", url: input.url },
      note: `This link works once and expires in ${expiry}. You'll still need the code from your authenticator app to sign in.`,
      footnote: input.byAdmin
        ? "If you don't know why this happened, contact your team admin."
        : "If you didn't ask for this, ignore this email. Your password won't change.",
    }),
    to: input.to,
  };
};
