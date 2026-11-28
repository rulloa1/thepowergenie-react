import fs from 'fs';

const envFile = fs.existsSync('.env.production.pulled') ? '.env.production.pulled' : '.env.local';
const env = {};
fs.readFileSync(envFile, 'utf8').split('\n').forEach(line => {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^['"]+|['"]+$/g, '');
});

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Missing Supabase URL or Service Role Key');
  process.exit(1);
}

const headers = {
  apikey: key,
  authorization: `Bearer ${key}`,
  'content-type': 'application/json',
  'user-agent': 'PowerGenieWebsite/1.0',
};

async function main() {
  console.log('=== Step 1: Updating hub_allowlist ===');
  const allowlistMembers = [
    { email: 'horace.lawrence@sunrun.com', role: 'owner', full_name: 'Horace Lawrence' },
    { email: 'powergeniesunrun@gmail.com', role: 'owner', full_name: 'Horace Lawrence' },
    { email: 'michaelechandler67@gmail.com', role: 'admin', full_name: 'Michael Chandler' },
    { email: 'mike.rcccon@yahoo.com', role: 'admin', full_name: 'Michael Chandler' },
    { email: 'roryulloa@gmail.com', role: 'admin', full_name: 'Rory Ulloa' },
  ];

  for (const m of allowlistMembers) {
    const res = await fetch(`${url}/rest/v1/hub_allowlist?on_conflict=email`, {
      method: 'POST',
      headers: { ...headers, prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(m),
    });
    console.log(`Allowlist ${m.email}: status ${res.status}`);
  }

  console.log('\n=== Step 2: Checking Auth Users ===');
  const usersRes = await fetch(`${url}/auth/v1/admin/users`, { headers });
  const usersData = await usersRes.json();
  const existingUsers = usersData.users || [];
  const existingEmails = new Set(existingUsers.map(u => (u.email || '').toLowerCase()));
  console.log('Existing auth users:', [...existingEmails]);

  // Ensure Horace's sunrun email exists in auth.users
  const targetEmails = [
    { email: 'horace.lawrence@sunrun.com', name: 'Horace Lawrence' },
    { email: 'michaelechandler67@gmail.com', name: 'Michael Chandler' },
  ];

  for (const target of targetEmails) {
    if (!existingEmails.has(target.email.toLowerCase())) {
      console.log(`Creating auth user for ${target.email}...`);
      const createRes = await fetch(`${url}/auth/v1/admin/users`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: target.email,
          email_confirm: true,
          user_metadata: { full_name: target.name },
        }),
      });
      console.log(`Create user ${target.email}: status ${createRes.status}`);
      if (createRes.ok) {
        const newUser = await createRes.json();
        existingUsers.push(newUser);
        existingEmails.add(target.email.toLowerCase());
      }
    } else {
      console.log(`Auth user already exists for ${target.email}`);
    }
  }

  console.log('\n=== Step 3: Checking and Syncing hub_profiles ===');
  const profilesRes = await fetch(`${url}/rest/v1/hub_profiles?select=*`, { headers });
  const profiles = await profilesRes.json();
  console.log('Current profiles count:', Array.isArray(profiles) ? profiles.length : 0);

  // Sync users into hub_profiles if missing
  for (const user of existingUsers) {
    const email = (user.email || '').toLowerCase();
    const matchedAllow = allowlistMembers.find(a => a.email.toLowerCase() === email);
    if (matchedAllow) {
      const existingProfile = Array.isArray(profiles) && profiles.find(p => p.id === user.id || p.email.toLowerCase() === email);
      if (!existingProfile) {
        console.log(`Inserting hub_profile for ${email} (${user.id})...`);
        const pRes = await fetch(`${url}/rest/v1/hub_profiles`, {
          method: 'POST',
          headers: { ...headers, prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify({
            id: user.id,
            email: email,
            full_name: matchedAllow.full_name,
            role: matchedAllow.role,
          }),
        });
        console.log(`Profile insert status for ${email}: ${pRes.status}`);
      }
    }
  }

  console.log('\n=== Step 4: Generating Magic Sign-In Links & Sending Notifications ===');
  const recipients = [
    { email: 'horace.lawrence@sunrun.com', name: 'Horace Lawrence', role: 'owner' },
    { email: 'powergeniesunrun@gmail.com', name: 'Horace Lawrence', role: 'owner' },
    { email: 'michaelechandler67@gmail.com', name: 'Michael Chandler', role: 'admin' },
  ];

  const results = [];
  for (const r of recipients) {
    // 1. Generate direct magic link
    const linkRes = await fetch(`${url}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'magiclink',
        email: r.email,
        options: {
          redirectTo: 'https://thepowergenie.com/dashboard',
        },
      }),
    });

    let actionLink = null;
    let otpCode = null;
    if (linkRes.ok) {
      const linkData = await linkRes.json();
      actionLink = linkData.action_link;
      otpCode = linkData.email_otp;
      console.log(`Generated direct magic link for ${r.email}:`);
      console.log(`  -> ${actionLink}`);
    } else {
      console.error(`Failed to generate magic link for ${r.email}:`, await linkRes.text());
    }

    // 2. Trigger Supabase Auth OTP / magic link email
    const otpRes = await fetch(`${url}/auth/v1/otp`, {
      method: 'POST',
      headers: {
        apikey: key,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: r.email,
        options: {
          emailRedirectTo: 'https://thepowergenie.com/dashboard',
        },
      }),
    });
    console.log(`OTP email trigger for ${r.email}: status ${otpRes.status}`);

    results.push({
      email: r.email,
      name: r.name,
      role: r.role,
      actionLink,
      otpCode,
      otpEmailStatus: otpRes.status,
    });
  }

  console.log('\n=== Summary of Generated Links ===');
  console.log(JSON.stringify(results, null, 2));

  fs.writeFileSync('scripts/login_links.json', JSON.stringify(results, null, 2), 'utf8');
  console.log('\nWrote generated sign-in links to scripts/login_links.json');
}

main().catch(console.error);
