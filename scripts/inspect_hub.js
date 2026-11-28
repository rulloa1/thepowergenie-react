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
