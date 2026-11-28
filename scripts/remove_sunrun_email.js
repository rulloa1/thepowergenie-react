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

const headers = {
  apikey: SERVICE_KEY,
  authorization: `Bearer ${SERVICE_KEY}`,
  'content-type': 'application/json',
  'user-agent': 'PowerGenieCleanup/1.0',
};

async function main() {
  const targetEmail = 'horace.lawrence@sunrun.com';
  console.log(`Starting removal for ${targetEmail}...`);

  // 1. Find profile ID for horace.lawrence@sunrun.com
  const pRes = await fetch(`${SUPABASE_URL}/rest/v1/hub_profiles?email=eq.${encodeURIComponent(targetEmail)}&select=id,email`, { headers });
  const profiles = pRes.ok ? await pRes.json() : [];
  console.log('Found profiles to remove:', profiles);

  for (const p of profiles) {
    // Delete any linked google accounts
    const gRes = await fetch(`${SUPABASE_URL}/rest/v1/hub_google_accounts?user_id=eq.${p.id}`, {
      method: 'DELETE',
      headers,
    });
    console.log(`Deleted hub_google_accounts for user ${p.id}: status ${gRes.status}`);

    // Delete hub_profiles row
    const dpRes = await fetch(`${SUPABASE_URL}/rest/v1/hub_profiles?id=eq.${p.id}`, {
      method: 'DELETE',
      headers,
    });
    console.log(`Deleted hub_profiles for user ${p.id}: status ${dpRes.status}`);

    // Delete auth.users user
    const duRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${p.id}`, {
      method: 'DELETE',
      headers,
    });
    console.log(`Deleted auth user ${p.id}: status ${duRes.status}`);
  }

  // Also check auth.users directly in case ID differed
  const uRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, { headers });
  if (uRes.ok) {
    const uData = await uRes.json();
    const matchingUsers = (uData.users || []).filter(u => (u.email || '').toLowerCase() === targetEmail);
    for (const mu of matchingUsers) {
      console.log(`Removing auth user ${mu.id} (${mu.email})...`);
      const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${mu.id}`, {
        method: 'DELETE',
        headers,
      });
      console.log(`Deleted auth user ${mu.id}: status ${r.status}`);
    }
  }

  // 2. Remove from hub_allowlist
  const aRes = await fetch(`${SUPABASE_URL}/rest/v1/hub_allowlist?email=eq.${encodeURIComponent(targetEmail)}`, {
    method: 'DELETE',
    headers,
  });
  console.log(`Deleted from hub_allowlist (${targetEmail}): status ${aRes.status}`);

  console.log('\n=== Verifying Remaining Hub Profiles ===');
  const checkProfiles = await fetch(`${SUPABASE_URL}/rest/v1/hub_profiles?select=id,email,full_name,role`, { headers });
  console.log(await checkProfiles.json());

  console.log('\n=== Verifying Remaining Hub Allowlist ===');
  const checkAllow = await fetch(`${SUPABASE_URL}/rest/v1/hub_allowlist?select=*`, { headers });
  console.log(await checkAllow.json());

  console.log(`\nSuccessfully removed ${targetEmail} from database.`);
}

main().catch(console.error);
