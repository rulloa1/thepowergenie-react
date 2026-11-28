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
        if (!val.includes('[SENSITIVE]')) {
          env[match[1]] = val;
        }
      }
    }
  }
}

const SUPABASE_URL = env.SUPABASE_URL || env.VITE_SUPABASE_URL || 'https://ogwiopxnjpwwzleqwobq.supabase.co';
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const DASHBOARD_URL = 'https://thepowergenie.com/dashboard';

const headers = {
  apikey: SERVICE_KEY,
  authorization: `Bearer ${SERVICE_KEY}`,
  'content-type': 'application/json',
  'user-agent': 'PowerGenieNotifier/1.0',
};

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sendNotification(email, name, role) {
  console.log(`\n----------------------------------------------------`);
  console.log(`Processing notification for ${name} <${email}> [${role}]...`);

  // 1. Generate direct magic link with explicit redirect_to dashboard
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

  let actionLink = null;
  let otpCode = null;

  if (genRes.ok) {
    const genData = await genRes.json();
    actionLink = genData.action_link;
    otpCode = genData.email_otp;
    // Ensure redirect_to is explicitly the Power Genie dashboard
    if (actionLink && actionLink.includes('redirect_to=')) {
      actionLink = actionLink.replace(/redirect_to=[^&]+/, `redirect_to=${encodeURIComponent(DASHBOARD_URL)}`);
    } else if (actionLink) {
      actionLink += `&redirect_to=${encodeURIComponent(DASHBOARD_URL)}`;
    }
    console.log(`✓ Direct Magic Link generated:`);
    console.log(`  ${actionLink}`);
    console.log(`  OTP Code: ${otpCode}`);
  } else {
    console.error(`✗ Generate link failed:`, await genRes.text());
  }

  // 2. Dispatch the magic link email to their inbox via Supabase Auth
  console.log(`Dispatching sign-in email to ${email}...`);
  const otpRes = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: DASHBOARD_URL,
      },
    }),
  });

  const otpStatus = otpRes.status;
  if (otpRes.ok) {
    console.log(`✓ Sign-in link successfully delivered to ${email}! (HTTP ${otpStatus})`);
  } else {
    const errText = await otpRes.text();
    console.log(`⚠ OTP email trigger returned HTTP ${otpStatus}: ${errText}`);
  }

  return {
    email,
    name,
    role,
    actionLink,
    otpCode,
    emailDelivered: otpRes.ok,
    status: otpStatus,
  };
}

async function main() {
  console.log('====================================================');
  console.log('   The Power Genie - Member Sign-In Notifications   ');
  console.log('====================================================');

  const targets = [
    { email: 'horace.lawrence@sunrun.com', name: 'Horace Lawrence', role: 'owner' },
    { email: 'powergeniesunrun@gmail.com', name: 'Horace Lawrence', role: 'owner' },
    { email: 'michaelechandler67@gmail.com', name: 'Michael Chandler', role: 'admin' },
  ];

  const results = [];
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const res = await sendNotification(t.email, t.name, t.role);
    results.push(res);
    // Respect rate limits between emails
    if (i < targets.length - 1) {
      console.log('Waiting 5 seconds before next notification...');
      await sleep(5000);
    }
  }

  fs.writeFileSync('scripts/sent_notifications.json', JSON.stringify(results, null, 2), 'utf8');
  console.log('\n====================================================');
  console.log('All notifications processed. Summary saved to scripts/sent_notifications.json');
  console.log('====================================================\n');
}

main().catch(console.error);
