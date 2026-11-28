import fs from 'fs';

const env = {};
const envFile = fs.existsSync('.env.production.pulled') ? '.env.production.pulled' : '.env.local';
fs.readFileSync(envFile, 'utf8').split('\n').forEach(line => {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match) {
    env[match[1]] = match[2].trim().replace(/^['"]+|['"]+$/g, '');
  }
});

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;

console.log('Using URL:', url);
console.log('Key exists:', !!key, 'Length:', key ? key.length : 0);

if (!url || !key) {
  console.error('Missing url or key');
  process.exit(1);
}

async function run() {
  try {
    const res = await fetch(`${url}/rest/v1/hub_profiles?select=id,email,full_name,role`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'user-agent': 'PowerGenieWebsite/1.0',
      },
    });
    console.log('Status:', res.status);
    const data = await res.json();
    console.log('Hub Profiles:', data);

    const usersRes = await fetch(`${url}/auth/v1/admin/users`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
      },
    });
    console.log('Auth Users Status:', usersRes.status);
    if (usersRes.ok) {
      const usersData = await usersRes.json();
      console.log('Auth Users:', usersData.users ? usersData.users.map(u => ({ id: u.id, email: u.email, confirmed_at: u.confirmed_at })) : usersData);
    }

    const linkRes = await fetch(`${url}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        type: 'magiclink',
        email: 'powergeniesunrun@gmail.com',
      }),
    });
    console.log('Generate Link Status:', linkRes.status);
    if (linkRes.ok) {
      const linkData = await linkRes.json();
      console.log('Link data properties:', Object.keys(linkData));
      console.log('Action link preview:', linkData.action_link ? linkData.action_link.slice(0, 80) : 'none');
    } else {
      console.log('Generate link failed:', await linkRes.text());
    }

    const otpRes = await fetch(`${url}/auth/v1/otp`, {
      method: 'POST',
      headers: {
        apikey: key,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: 'powergeniesunrun@gmail.com',
        options: {
          emailRedirectTo: 'https://thepowergenie.com/dashboard',
        },
      }),
    });
    console.log('OTP Send Status:', otpRes.status);
    if (!otpRes.ok) {
      console.log('OTP Error:', await otpRes.text());
    } else {
      console.log('OTP sent successfully via Supabase Auth email service!');
    }

    const credsRes = await fetch(`${url}/rest/v1/hub_google_credentials?select=*`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'user-agent': 'PowerGenieWebsite/1.0',
      },
    });
    console.log('Credentials Status:', credsRes.status);
    if (credsRes.ok) {
      console.log('Legacy Hub Google Credentials:', await credsRes.json());
    }

    const allowRes = await fetch(`${url}/rest/v1/hub_allowlist?select=*`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'user-agent': 'PowerGenieWebsite/1.0',
      },
    });
    console.log('Allowlist Status:', allowRes.status);
    if (allowRes.ok) {
      console.log('Hub Allowlist:', await allowRes.json());
    }

    const calRes = await fetch(`${url}/rest/v1/hub_google_accounts?select=*`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'user-agent': 'PowerGenieWebsite/1.0',
      },
    });
    console.log('Google Accounts Status:', calRes.status);
    if (calRes.ok) {
      const calData = await calRes.json();
      console.log('Google Accounts:', calData);
    }
  } catch (err) {
    console.error('Error:', err);
  }
}

run();
