"use client";

// Walkthroughs for client users, one per screen. Button and field names here must match the
// screens exactly; update this file in the same change as any UI wording. Never name the
// platform underneath: everything is "Codeva".

type Section = { id: string; title: string; adminOnly?: boolean; body: React.ReactNode };

const Steps = ({ children }: { children: React.ReactNode }) => <ol className="help-steps">{children}</ol>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="help-note">{children}</p>;
const B = ({ children }: { children: React.ReactNode }) => <strong>{children}</strong>;

const sections: Section[] = [
  {
    id: "getting-in",
    title: "Getting in",
    body: (
      <>
        <h3>Your first sign-in</h3>
        <Steps>
          <li>Open the welcome email from Codeva and click <B>Set your password</B>. The link works once and expires after 48 hours.</li>
          <li>Choose a password of at least 12 characters, then click <B>Sign in</B>.</li>
          <li>Sign in with your email and new password.</li>
          <li>Set up two-step sign-in: confirm your password, scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or similar) and enter the 6-digit code.</li>
          <li>Save the backup codes somewhere safe, like a password manager. Each one works once if you lose your phone.</li>
        </Steps>
        <p>From then on, every sign-in asks for your password and a 6-digit code from the app.</p>
        <Note>Link expired? Ask your team admin to click <B>Resend welcome email</B> for you. Only the newest link works.</Note>

        <h3>Forgot your password</h3>
        <Steps>
          <li>On the sign-in page, click <B>Forgot password?</B>.</li>
          <li>Enter your email and click <B>Send reset link</B>.</li>
          <li>Open the email and click <B>Choose a new password</B>. This link expires after 1 hour.</li>
        </Steps>
        <p>Setting a new password signs you out on every device. You still need your authenticator code to sign in.</p>

        <h3>Change your password</h3>
        <Steps>
          <li>Click your name at the bottom of the sidebar, then <B>Change password</B>.</li>
          <li>Enter your current password and the new one twice, then click <B>Change</B>.</li>
        </Steps>
        <p>You stay signed in here. Your other devices are signed out.</p>

        <h3>Lost your phone</h3>
        <p>On the code screen, click <B>Lost your phone? Use a backup code</B>. If you have no backup codes left, contact Codeva. We check it&apos;s really you, then reset your two-step sign-in so you can set it up again.</p>

        <Note>Sessions last seven days. Sign out from the menu under your name.</Note>
      </>
    ),
  },
  {
    id: "overview",
    title: "Overview and applications",
    body: (
      <>
        <p><B>Overview</B> shows your projects, how many apps are running, and your latest deploys. <B>Applications</B> lists every app you can see. Use <B>Search applications</B> to find one, or pick a project and environment in the sidebar.</p>
        <h3>What the statuses mean</h3>
        <ul>
          <li><B>Running</B>: the app is up.</li>
          <li><B>Needs attention</B>: it is up, but something is wrong, such as a failing health check or a container restarting.</li>
          <li><B>Stopped</B>: the app is not running.</li>
          <li><B>Deploying</B>, <B>Queued</B>: a deployment is in progress or waiting its turn.</li>
          <li><B>Successful</B>, <B>Failed</B>, <B>Cancelled</B>: how a deployment ended.</li>
        </ul>
        <Note>Seeing <B>View only</B> on an app? You can read everything, but can&apos;t deploy or change it. Ask a team admin for manage access.</Note>
      </>
    ),
  },
  {
    id: "deploying",
    title: "Deploying an app",
    body: (
      <>
        <p>With <B>Auto deploy</B> on, every push to the app&apos;s branch deploys it. You can also deploy by hand:</p>
        <Steps>
          <li>Open the app and click <B>Deploy</B>.</li>
          <li>Open the <B>Deployments</B> tab and click the new deployment to watch its build output. It refreshes every 3 seconds.</li>
          <li>When it shows <B>Successful</B>, the new version is live.</li>
        </Steps>
        <p>If a deployment shows <B>Failed</B>, open it and read the build output from the bottom up. The cause is usually in the last few lines. Use <B>Copy logs</B> to send them to us.</p>
        <h3>Roll back</h3>
        <Steps>
          <li>Open the app&apos;s <B>Deployments</B> tab.</li>
          <li>Find the earlier version in the list and click <B>Roll back</B>.</li>
        </Steps>
        <p>This redeploys that earlier build as it was, without building again. <B>Versions to keep</B> in Settings decides how many earlier builds you can roll back to.</p>
      </>
    ),
  },
  {
    id: "environment",
    title: "Environment variables",
    body: (
      <>
        <p>Click <B>Environment</B> at the top of an app. Values are hidden until you click <B>Show value</B> or <B>Reveal all</B>. Revealing a value is recorded in Activity.</p>
        <h3>Change a variable</h3>
        <Steps>
          <li>Edit a value, or add a new key, under <B>Variables</B>. Prefer to paste a whole file? Switch to <B>Developer mode</B> and edit it as <code>KEY=value</code> lines.</li>
          <li>Click <B>Update &amp; redeploy</B> to apply the change straight away, or <B>Save changes</B> to apply it on the next deployment.</li>
        </Steps>
        <Note>Deleting a variable isn&apos;t possible here yet. Ask Codeva if you need one removed.</Note>
        <h3>Undo a change</h3>
        <Steps>
          <li>Open the <B>History</B> tab in the same panel. Each save is kept as a version, up to 50 per app.</li>
          <li>Pick the version you want and click <B>Restore this version</B>. Keys added since then are kept.</li>
          <li>Click <B>Redeploy now</B>. The app keeps its current values until it redeploys.</li>
        </Steps>
      </>
    ),
  },
  {
    id: "logs-settings",
    title: "Logs and settings",
    body: (
      <>
        <h3>Logs</h3>
        <p>The <B>Logs</B> tab shows what your app writes to its output. New lines appear live at the top. Pick a time range (1h, 6h and so on), type in <B>Search logs</B> and press Enter to filter.</p>
        <h3>Settings</h3>
        <p>The <B>Settings</B> tab holds the app&apos;s build and run options: branch, auto deploy, build and start commands, ports, domains, health check and deploy commands. Change what you need and click <B>Save settings</B>. Most changes apply on the next deployment.</p>
        <ul>
          <li><B>Pre-deployment command</B> runs in the new container before it gets traffic, which suits database migrations.</li>
          <li><B>Domains</B>: one per line. Point the domain&apos;s DNS to Codeva first. Ask us for the record to add.</li>
          <li><B>Watch paths</B>: only deploy when files matching these patterns change.</li>
        </ul>
        <Note>The repository and git source are managed by Codeva. Ask us to change them.</Note>
      </>
    ),
  },
  {
    id: "databases",
    title: "Databases and usage",
    body: (
      <>
        <p><B>Databases</B> lists the databases Codeva runs for you. Open one to see:</p>
        <ul>
          <li><B>Storage</B>, <B>Connections</B>, <B>CPU</B> and <B>Memory</B>, against your plan.</li>
          <li>The list of databases inside it, with their sizes.</li>
          <li><B>Settings</B>: its current configuration, and whether a change is waiting for a restart.</li>
        </ul>
        <p><B>Usage</B> shows CPU and memory for each app and storage for each database, averaged over the last 5 minutes, next to your plan.</p>
        <Note>Need a new database, more storage or a bigger plan? Contact Codeva.</Note>
      </>
    ),
  },
  {
    id: "team",
    title: "Managing your team",
    adminOnly: true,
    body: (
      <>
        <p>Team admins see <B>Team</B> and <B>Activity</B> in the sidebar.</p>
        <h3>Add someone</h3>
        <Steps>
          <li>Open <B>Team</B> and click <B>Add member</B>.</li>
          <li>Enter their email and, if you like, their name.</li>
          <li>Pick a role. A <B>Team admin</B> sees every app and database and manages the team. A <B>Member</B> only sees what you choose: for each app or database, pick <B>View</B> or <B>Manage</B>.</li>
          <li>Click <B>Add member</B>. They get the welcome email straight away.</li>
        </Steps>
        <h3>Look after someone&apos;s account</h3>
        <ul>
          <li><B>Edit</B>: change their role or access.</li>
          <li><B>Resend welcome email</B>: shown until they finish setting up. Older links stop working.</li>
          <li><B>Reset password</B>: their password stops working, they are signed out, and they get an email to choose a new one.</li>
          <li><B>Sign out</B>: ends their sessions on every device.</li>
          <li><B>Remove</B>: they lose access immediately.</li>
        </ul>
        <Note>Lost phone and no backup codes? Only Codeva can reset someone&apos;s two-step sign-in, after checking it&apos;s really them.</Note>
        <h3>Activity</h3>
        <p><B>Activity</B> records who did what: sign-ins, deployments, rollbacks, settings and environment changes, and revealed values. Values themselves are never recorded. Records are kept for one year.</p>
      </>
    ),
  },
  {
    id: "help",
    title: "Getting help from Codeva",
    body: (
      <>
        <p>Contact Codeva for anything you can&apos;t do here: new apps or databases, domains and DNS, plan changes, repository access, or a two-step reset.</p>
        <p>When something breaks, send us the app name, roughly when it started, and the deployment logs or the lines from <B>Logs</B> that show the error. It saves a round trip.</p>
      </>
    ),
  },
];

export function HelpView({ isTeamAdmin }: { isTeamAdmin: boolean }) {
  const visible = sections.filter((section) => !section.adminOnly || isTeamAdmin);
  return (
    <section className="panel page-panel help-panel">
      <nav className="help-toc" aria-label="Help topics">
        {visible.map((section) => <a href={`#${section.id}`} key={section.id}>{section.title}</a>)}
      </nav>
      <div className="help-body">
        {visible.map((section) => (
          <article className="help-section" id={section.id} key={section.id}>
            <h2>{section.title}</h2>
            {section.body}
          </article>
        ))}
      </div>
    </section>
  );
}
