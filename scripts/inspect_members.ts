import { config } from 'dotenv';
import { readFileSync, existsSync } from 'fs';
import { createClient } from '@supabase/supabase-js';

// Load env files
for (const envPath of ['.env.production.local', '.env.local', '.env']) {
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, 'utf8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        const k = trimmed.slice(0, idx).trim();
        const v = trimmed.slice(idx + 1).trim().replace(/^['"]+|['"]+$/g, '');
        if (!process.env[k]) process.env[k] = v;
      }
    }
  }
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

console.log('Supabase URL present:', Boolean(supabaseUrl), 'length:', supabaseUrl.length, 'starts:', supabaseUrl.slice(0, 10));
console.log('Service Key present:', Boolean(serviceKey));
console.log('Resend Key present:', Boolean(process.env.RESEND_API_KEY));
console.log('Notify From present:', Boolean(process.env.NOTIFY_FROM));

if (!supabaseUrl || !serviceKey) {
  console.error('Missing Supabase configuration');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function run() {
  const { data: profiles, error: pErr } = await supabase.from('hub_profiles').select('*');
  if (pErr) console.error('Profiles error:', pErr);
  else console.log('Profiles found:', profiles);

  const { data: accounts, error: aErr } = await supabase.from('hub_google_accounts').select('*');
  if (aErr) console.error('Google accounts error:', aErr);
  else console.log('Google accounts found:', accounts);
}

run().catch(console.error);
