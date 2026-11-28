import fs from 'node:fs';

const envFiles = ['.env.production.pulled', '.env.local', '.env.development.local'];
const env = {};
for (const file of envFiles) {
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const line of text.split('\n')) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !env[match[1]]) {
        const val = match[2].trim().replace(/^['"]+|['"]+$/g, '');
        if (!val.includes('[SENSITIVE]')) env[match[1]] = val;
      }
    }
  }
}

const RESEND_KEY = process.env.RESEND_API_KEY || env.RESEND_API_KEY;
const FROM = process.env.NOTIFY_FROM || env.NOTIFY_FROM || 'The Power Genie <notifications@theroyeffect.com>';
const SUPABASE_URL = env.SUPABASE_URL || env.VITE_SUPABASE_URL || 'https://ogwiopxnjpwwzleqwobq.supabase.co';
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const DASHBOARD_URL = env.SITE_URL ? `${env.SITE_URL.replace(/\/+$/, '')}/dashboard` : 'https://thepowergenie.theroyeffect.com/dashboard';

const headers = {
  apikey: SERVICE_KEY,
  authorization: `Bearer ${SERVICE_KEY}`,
  'content-type': 'application/json',
  'user-agent': 'PowerGenieNotifier/1.0',
};

async function getDirectMagicLink(email) {
  const genRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type: 'magiclink',
      email: email.trim().toLowerCase(),
      options: {
        redirectTo: DASHBOARD_URL,
      },
    }),
  });

  if (!genRes.ok) {
    console.error(`Failed to generate magic link for ${email}:`, await genRes.text());
    return null;
  }

  const data = await genRes.json();
  let link = data.action_link;
  if (link && link.includes('redirect_to=')) {
    link = link.replace(/redirect_to=[^&]+/, `redirect_to=${encodeURIComponent(DASHBOARD_URL)}`);
  } else if (link) {
    link += `&redirect_to=${encodeURIComponent(DASHBOARD_URL)}`;
  }
  return link;
}

function buildHtmlEmail(name, email, role, magicLink) {
  const firstName = name.split(' ')[0] || 'there';
  const roleTitle = role === 'owner' ? 'Sunrun Representative & Owner' : 'Dashboard Administrator';

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Access to The Power Genie Dashboard</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b1120; color: #f8fafc; margin: 0; padding: 24px;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.5);">
    <tr>
      <td style="padding: 32px 32px 24px; background: linear-gradient(135deg, #1e293b, #0f172a); border-bottom: 1px solid rgba(255,255,255,0.08);">
        <div style="font-size: 13px; font-weight: 700; color: #f59e0b; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 6px;">
          THE POWER GENIE · DASHBOARD
        </div>
        <h1 style="margin: 0; font-size: 24px; font-weight: 800; color: #ffffff;">
          Welcome to Your Dashboard, ${firstName}
        </h1>
        <p style="margin: 8px 0 0; font-size: 14px; color: #94a3b8;">
          Your account is active as <strong>${roleTitle}</strong>.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding: 32px;">
        <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.6; color: #cbd5e1;">
          Here is your access to <strong>The Power Genie Dashboard</strong> on <strong>theroyeffect.com</strong>, where all our solar leads, light bills, customer proposals, tasks, and Smart Meter Texas live.
        </p>

        <table width="100%" cellpadding="0" cellspacing="0" style="margin: 28px 0;">
          <tr>
            <td align="center">
              <a href="${magicLink}" style="display: inline-block; background: linear-gradient(135deg, #f59e0b, #d97706); color: #000000; font-weight: 700; font-size: 16px; text-decoration: none; padding: 14px 32px; border-radius: 9999px; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.4);">
                ⚡ Sign In with 1-Click
              </a>
            </td>
          </tr>
        </table>

        <div style="background: rgba(30, 41, 59, 0.7); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 20px; margin: 24px 0;">
          <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #38bdf8; text-transform: uppercase; letter-spacing: 0.5px;">
            How to Sign In (Any Device):
          </h3>
          <ol style="margin: 0; padding-left: 20px; color: #94a3b8; font-size: 14px; line-height: 1.8;">
            <li>Tap the button above on your phone or computer.</li>
            <li>Or open <a href="${DASHBOARD_URL}" style="color: #38bdf8; text-decoration: underline;">${DASHBOARD_URL}</a> anytime.</li>
            <li>Enter your registered email: <strong style="color: #ffffff;">${email}</strong></li>
            <li>Tap <em>"Email me a sign-in link"</em> and you will be signed right in.</li>
          </ol>
        </div>

        <div style="margin: 24px 0;">
          <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #cbd5e1;">
            What you can do inside:
          </h3>
          <ul style="margin: 0; padding-left: 20px; color: #94a3b8; font-size: 14px; line-height: 1.8;">
            <li><strong style="color: #f1f5f9;">Active Leads & Tasks:</strong> See what needs attention next on every customer in one clean list.</li>
            <li><strong style="color: #f1f5f9;">Sales Workflow:</strong> Instant savings calculation, system sizing, and 1-click draft proposals.</li>
            <li><strong style="color: #f1f5f9;">Google Calendar Sync:</strong> Synchronize your appointments and available slots directly with your phone.</li>
          </ul>
        </div>

        <p style="margin: 32px 0 0; font-size: 14px; color: #94a3b8; line-height: 1.6;">
          Let's power up Texas,<br>
          <strong style="color: #ffffff;">Rory Ulloa</strong><br>
          The Power Genie<br>
          <a href="tel:2813230450" style="color: #38bdf8; text-decoration: none;">(281) 323-0450</a>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding: 20px 32px; background: #070d19; border-top: 1px solid rgba(255,255,255,0.06); text-align: center;">
        <p style="margin: 0; font-size: 12px; color: #64748b;">
          The Power Genie · Sunrun Certified Partner · theroyeffect.com
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

function buildTextEmail(name, email, magicLink) {
  const firstName = name.split(' ')[0] || 'there';
  return [
    `Hi ${firstName},`,
    '',
    "Here's your access to The Power Genie dashboard on theroyeffect.com, where our solar leads, light bills, customer proposals, tasks and Smart Meter Texas info live.",
    '',
    `Instant 1-Click Sign-In Link:`,
    magicLink,
    '',
    `Dashboard Home: ${DASHBOARD_URL}`,
    '',
    'How to sign in:',
    '1. Open the 1-click link above on your phone or computer.',
    `2. Or enter your email (${email}) at ${DASHBOARD_URL} and tap "Email me a sign-in link".`,
    '',
    "What's inside:",
    '- Tasks at the top of the Leads tab show what is due next on each lead.',
    '- Each lead has a Sales workflow with savings estimates, system sizing and draft proposals.',
    '- Connect your Google Calendar in the schedule tab to sync consultations directly to your phone.',
    '',
    'Rory Ulloa',
    'The Power Genie',
    '(281) 323-0450',
  ].join('\n');
}

export async function sendResendEmail(to, name, role, magicLink) {
  const subject = `⚡ Your Access to The Power Genie Dashboard (${name.split(' ')[0]})`;
  const html = buildHtmlEmail(name, to, role, magicLink);
  const text = buildTextEmail(name, to, magicLink);

  console.log(`Sending email to ${name} <${to}> via Resend...`);

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${RESEND_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: FROM,
      to: [to],
      subject,
      html,
      text,
    }),
  });

  const body = await res.json();
  if (res.ok) {
    console.log(`✓ Email sent successfully to ${to}! Resend ID: ${body.id}`);
  } else {
    console.error(`✗ Resend failed for ${to} (${res.status}):`, body);
  }
  return { ok: res.ok, status: res.status, id: body.id, error: body };
}

async function main() {
  console.log('====================================================');
  console.log('   The Power Genie - Member Sign-In Notifications   ');
  console.log('====================================================\n');

  const recipients = [
    { email: 'powergeniesunrun@gmail.com', name: 'Horace Lawrence', role: 'owner' },
    { email: 'michaelechandler67@gmail.com', name: 'Michael Chandler', role: 'admin' },
    { email: 'roryulloa@gmail.com', name: 'Rory Ulloa', role: 'admin' },
  ];

  for (const r of recipients) {
    const magicLink = await getDirectMagicLink(r.email);
    if (!magicLink) {
      console.error(`Could not generate magic link for ${r.email}, skipping.`);
      continue;
    }
    await sendResendEmail(r.email, r.name, r.role, magicLink);
  }

  console.log('\n====================================================');
  console.log('All notifications processed via Resend.');
}

if (process.argv[1]?.endsWith('send_login_notifications.js')) {
  main().catch(console.error);
}
