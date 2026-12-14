"use client";

import { useState } from "react";

// Walkthroughs for client users, one tab per topic, styled like the rest of the Console.
// Button and field names here must match the screens exactly: change this file in the same
// change as any UI wording. Never name the platform underneath: everything is "Codeva".

type Topic = { id: string; title: string; summary: string; adminOnly?: boolean; body: React.ReactNode };

// A button or field name, as it appears on screen.
const Q = ({ children }: { children: React.ReactNode }) => <span className="help-ui">“{children}”</span>;
const Steps = ({ children }: { children: React.ReactNode }) => <ol>{children}</ol>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="help-note">{children}</p>;

const topics: Topic[] = [
  {
    id: "getting-in",
    title: "Getting in",
    summary: "First sign-in, two-step sign-in and passwords",
    body: (
      <>
        <h3>Your first sign-in</h3>
        <Steps>
          <li>Open the welcome email from Codeva and click <Q>Set your password</Q>. The link works once and expires after 48 hours.</li>
          <li>Choose a password of at least 12 characters, type it again and click <Q>Set password</Q>.</li>
          <li>Click <Q>Sign in</Q> and sign in with your email and new password.</li>
          <li>Confirm your password and click <Q>Continue</Q>.</li>
          <li>Scan the QR code with an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password. If you can&apos;t scan it, click <Q>Can&apos;t scan? Enter the key by hand</Q>.</li>
          <li>Enter the 6-digit code from the app and click <Q>Turn on two-step sign-in</Q>.</li>
          <li>Save the backup codes somewhere safe, for example with <Q>Copy all</Q> into a password manager. Then click <Q>Continue to the Console</Q>.</li>
        </Steps>
        <p>From then on, every sign-in asks for your password and a 6-digit code from the app.</p>
        <Note>Welcome link expired? Ask a team admin to resend it. Only the newest link works.</Note>

        <h3>Forgot your password</h3>
        <Steps>
          <li>On the sign-in page, click <Q>Forgot password?</Q>.</li>
          <li>Enter your email and click <Q>Send reset link</Q>.</li>
          <li>In the email, click <Q>Choose a new password</Q>. This link expires after 1 hour.</li>
          <li>Set the new password, then sign in.</li>
        </Steps>
        <p>A new password signs you out on every device. You still need your authenticator code to sign in.</p>

        <h3>Change your password</h3>
        <Steps>
          <li>Click your name at the bottom of the sidebar, then <Q>Change password</Q>.</li>
          <li>Enter your current password and the new one twice, then click <Q>Change</Q>.</li>
        </Steps>
        <p>You stay signed in here. Your other devices are signed out.</p>

        <h3>Lost your phone</h3>
        <p>On the code screen, click <Q>Lost your phone? Use a backup code</Q>. Each backup code works once. If you have none left, contact Codeva: we check it&apos;s really you, then reset your two-step sign-in so you can set it up again.</p>
        <Note>Sessions last seven days. To sign out, click your name at the bottom of the sidebar.</Note>
      </>
    ),
  },
  {
    id: "apps",
    title: "Apps",
    summary: "Finding apps, statuses and deployments",
    body: (
      <>
        <h3>Finding your apps</h3>
        <p><Q>Overview</Q> shows how many apps are running, the latest deploys and recent activity. <Q>Applications</Q> lists every app you can see; type in <Q>Search applications</Q> to find one. Your projects and their environments are in the sidebar under <Q>Projects</Q>.</p>
        <p><Q>Deployments</Q> lists recent deployments across all apps. Filter them by project or service.</p>

        <h3>What the statuses mean</h3>
        <ul>
          <li><Q>Running</Q>: the app is up.</li>
          <li><Q>Needs attention</Q>: it is up but unhealthy, for example a failing health check.</li>
          <li><Q>Stopped</Q>: the app isn&apos;t running.</li>
          <li><Q>Queued</Q> and <Q>Deploying</Q>: a deployment is waiting or in progress.</li>
          <li><Q>Successful</Q>, <Q>Failed</Q> and <Q>Cancelled</Q>: how a deployment ended.</li>
        </ul>
        <Note>An app marked “View only” can be read but not deployed or changed. Ask a team admin for manage access.</Note>

        <h3>Deploy</h3>
        <p>With auto deploy on, every push to the app&apos;s branch deploys it. To deploy by hand:</p>
        <Steps>
          <li>Open the app and click <Q>Deploy</Q>.</li>
          <li>Open the <Q>Deployments</Q> tab and click the newest deployment to see its build output. It refreshes every 3 seconds.</li>
          <li>When it shows <Q>Successful</Q>, the new version is live.</li>
        </Steps>
        <p>If it shows <Q>Failed</Q>, read the build output from the bottom up; the cause is usually in the last lines. <Q>Copy logs</Q> copies it to send to us.</p>

        <h3>Roll back</h3>
        <Steps>
          <li>Open the app&apos;s <Q>Deployments</Q> tab.</li>
          <li>Find the earlier version and click <Q>Roll back</Q>.</li>
        </Steps>
        <p>That earlier build is redeployed as it was, without building again. <Q>Versions to keep</Q> in the app&apos;s settings decides how many earlier builds you can roll back to.</p>
      </>
    ),
  },
  {
    id: "environment",
    title: "Environment variables",
    summary: "Viewing, changing and restoring an app's variables",
    body: (
      <>
        <p>Open an app and click <Q>Environment</Q>. Values stay hidden until you click <Q>Show value</Q> or <Q>Reveal all</Q>. Revealing values is recorded in Activity.</p>
        <h3>Change variables</h3>
        <Steps>
          <li>Under <Q>Variables</Q>, edit a value or add a new key. To paste a whole file instead, switch to <Q>Developer mode</Q> and edit <code>KEY=value</code> lines.</li>
          <li>Click <Q>Update &amp; redeploy</Q> to apply the change now, or <Q>Save changes</Q> to apply it on the next deployment.</li>
        </Steps>
        <Note>Existing variables can&apos;t be deleted here yet. Ask Codeva to remove one.</Note>
        <h3>Undo a change</h3>
        <Steps>
          <li>Open the <Q>History</Q> tab in the same panel. Each save is kept as a version, up to 50 per app.</li>
          <li>Pick a version and click <Q>Restore this version</Q>. Keys added since then are kept.</li>
          <li>Click <Q>Redeploy now</Q>. Until the app redeploys, it keeps its current values.</li>
        </Steps>
      </>
    ),
  },
  {
    id: "logs-settings",
    title: "Logs and settings",
    summary: "Reading app logs and changing how an app builds and runs",
    body: (
      <>
        <h3>Logs</h3>
        <p>The app&apos;s <Q>Logs</Q> tab shows what it writes to its output. New lines appear live at the top. Pick a time range (1h, 6h and so on), type in <Q>Search logs</Q> and press Enter to filter.</p>
        <h3>Settings</h3>
        <Steps>
          <li>Open the app&apos;s <Q>Settings</Q> tab and change what you need: branch, auto deploy, build and start commands, ports, domains, health check or deploy commands.</li>
          <li>Click <Q>Save settings</Q>.</li>
          <li>Click <Q>Deploy</Q>. Build and runtime changes only apply after a redeploy.</li>
        </Steps>
        <ul>
          <li><Q>Pre-deployment command</Q> runs in the new container before it receives traffic, e.g. database migrations.</li>
          <li><Q>Domains</Q>: one per line. The domain&apos;s DNS must point to Codeva; ask us for the record.</li>
          <li><Q>Watch paths</Q>: only deploy when files matching these patterns change.</li>
        </ul>
        <Note>The repository and git source are managed by Codeva. Ask us to change them.</Note>
      </>
    ),
  },
  {
    id: "databases",
    title: "Databases and usage",
    summary: "Your managed databases and resource use",
    body: (
      <>
        <p><Q>Databases</Q> lists the databases Codeva runs for you. Open one to see:</p>
        <ul>
          <li>Storage, connections, CPU and memory, against your plan.</li>
          <li>The databases inside it, with their sizes.</li>
          <li>The <Q>Settings</Q> tab: its configuration, and any change waiting for a restart.</li>
        </ul>
        <p><Q>Usage</Q> shows CPU and memory for each app, and storage and open connections for each database, averaged over the last 5 minutes.</p>
        <Note>For a new database, more storage or a bigger plan, contact Codeva.</Note>
      </>
    ),
  },
  {
    id: "team",
    title: "Team",
    summary: "Adding people and looking after their accounts",
    adminOnly: true,
    body: (
      <>
        <p>Team admins see <Q>Team</Q> and <Q>Activity</Q> in the sidebar.</p>
        <h3>Add someone</h3>
        <Steps>
          <li>Open <Q>Team</Q> and click <Q>Add member</Q>.</li>
          <li>Enter their email and, optionally, their name.</li>
          <li>Pick a role. A <Q>Team admin</Q> sees every app and database and manages the team. A <Q>Member</Q> only sees what you choose: for each app or database, pick <Q>View</Q> or <Q>Manage</Q>.</li>
          <li>Click <Q>Add member</Q>. They get the welcome email straight away.</li>
        </Steps>
        <h3>Look after someone&apos;s account</h3>
        <ul>
          <li><Q>Edit</Q>: change their role or access.</li>
          <li><Q>Resend welcome email</Q>: shown until they finish setting up. Older links stop working.</li>
          <li><Q>Reset password</Q>: their password stops working, they are signed out, and they get an email to choose a new one.</li>
          <li><Q>Sign out</Q>: ends their sessions on every device.</li>
          <li><Q>Remove</Q>: they lose access immediately.</li>
        </ul>
        <Note>Only Codeva can reset someone&apos;s two-step sign-in, after checking it&apos;s really them.</Note>
        <h3>Activity</h3>
        <p><Q>Activity</Q> records who did what: sign-ins, deployments, rollbacks, settings and environment changes, and revealed values. Values themselves are never recorded. Records are kept for one year.</p>
      </>
    ),
  },
  {
    id: "contact",
    title: "Contact Codeva",
    summary: "What we handle, and what to send us",
    body: (
      <>
        <p>Contact Codeva for anything you can&apos;t do here: new apps or databases, domains and DNS, plan changes, repository access, or a two-step reset.</p>
        <p>When something breaks, send the app name, roughly when it started, and the deployment output or the log lines that show the error.</p>
      </>
    ),
  },
];

export function HelpView({ isTeamAdmin }: { isTeamAdmin: boolean }) {
  const visible = topics.filter((topic) => !topic.adminOnly || isTeamAdmin);
  const [active, setActive] = useState(visible[0].id);
  const topic = visible.find((item) => item.id === active) ?? visible[0];

  return (
    <section className="panel page-panel">
      <nav className="tab-bar" aria-label="Help topics">
        {visible.map((item) => (
          <button className={item.id === topic.id ? "active" : ""} onClick={() => setActive(item.id)} key={item.id}>{item.title}</button>
        ))}
      </nav>
      <div className="panel-heading"><div><h2>{topic.title}</h2><p>{topic.summary}</p></div></div>
      <div className="help-body">{topic.body}</div>
    </section>
  );
}
