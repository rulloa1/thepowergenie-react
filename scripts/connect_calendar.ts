/**
 * Script to inspect, connect, and automate Google Calendar integration for dashboard members,
 * especially Horace Lawrence (horace.lawrence@sunrun.com / powergeniesunrun@gmail.com).
 *
 * Usage:
 *   npx tsx scripts/connect_calendar.ts                 # Show current status and OAuth links
 *   npx tsx scripts/connect_calendar.ts --status        # Show connected accounts
 *   npx tsx scripts/connect_calendar.ts --horace        # Connect or generate OAuth URL for Horace
 *   npx tsx scripts/connect_calendar.ts --token=<tok>   # Directly set refresh token for Horace
 */

import fs from 'node:fs';
import { createHmac, randomUUID } from 'node:crypto';

// Load environment variables
const envFiles = ['.env.production.pulled', '.env.local', '.env.development.local'];
const env: Record<string, string> = {};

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
const GOOGLE_CLIENT_ID = env.GOOGLE_CLIENT_ID || '49958707693-01u9v808s4t9u5eue4l7751j6iknhevi.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_REDIRECT_URI = env.GOOGLE_REDIRECT_URI || `${SUPABASE_URL}/functions/v1/google-oauth`;

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.freebusy',
];

const headers = {
  apikey: SERVICE_KEY || '',
  authorization: `Bearer ${SERVICE_KEY || ''}`,
  'content-type': 'application/json',
  'user-agent': 'PowerGenieCalendarSync/1.0',
};

function b64url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Signs state HMAC with Google Client Secret or fallback secret so google-oauth verifies it */
function createSignedState(userId: string): string {
  const secret = GOOGLE_CLIENT_SECRET || SERVICE_KEY || 'sunrun-oauth-secret';
  const payload = b64url(JSON.stringify({ u: userId, e: Date.now() + 24 * 3600_000, n: randomUUID() }));
  const sig = createHmac('sha256', secret).update(payload).digest();
  return `${payload}.${b64url(sig)}`;
}

export function generateGoogleOAuthUrl(userId: string): string {
  const state = createSignedState(userId);
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function fetchHubData() {
  const [profilesRes, accountsRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/hub_profiles?select=id,email,full_name,role`, { headers }),
    fetch(`${SUPABASE_URL}/rest/v1/hub_google_accounts?select=*`, { headers }),
  ]);

  const profiles = profilesRes.ok ? await profilesRes.json() : [];
  const accounts = accountsRes.ok ? await accountsRes.json() : [];
  return { profiles, accounts };
}

export async function connectCalendarAccount(options: {
  userId: string;
  email: string;
  refreshToken: string;
  requiredForAvailability?: boolean;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const payload = {
    user_id: options.userId,
    google_email: options.email,
    calendar_id: 'primary',
    refresh_token: options.refreshToken,
    scope: GOOGLE_SCOPES.join(' '),
    required_for_availability: options.requiredForAvailability ?? true,
    connected_at: now,
    updated_at: now,
  };

  const res = await fetch(`${SUPABASE_URL}/rest/v1/hub_google_accounts?on_conflict=user_id`, {
    method: 'POST',
    headers: { ...headers, prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(payload),
  });

  return res.ok;
}

async function main() {
  const args = process.argv.slice(2);
  const tokenArg = args.find(a => a.startsWith('--token='));
  const token = tokenArg ? tokenArg.split('=')[1] : null;

  console.log('====================================================');
  console.log('     The Power Genie - Google Calendar Connector    ');
  console.log('====================================================\n');

  if (!SERVICE_KEY) {
    console.error('Error: SUPABASE_SERVICE_ROLE_KEY is required to manage calendar credentials.');
    process.exit(1);
  }

  const { profiles, accounts } = await fetchHubData();

  console.log(`Found ${profiles.length} team members and ${accounts.length} connected Google calendars:\n`);

  for (const p of profiles) {
    const acc = accounts.find((a: any) => a.user_id === p.id);
    const status = acc ? `Connected (${acc.google_email})` : 'Not connected';
    console.log(`• ${p.full_name || 'Member'} <${p.email}> [${p.role}]`);
    console.log(`  User ID: ${p.id}`);
    console.log(`  Calendar: ${status}`);
    if (acc) {
      console.log(`  Required for booking: ${acc.required_for_availability}`);
      console.log(`  Connected at: ${acc.connected_at}`);
    } else {
      const oauthUrl = generateGoogleOAuthUrl(p.id);
      console.log(`  One-Click Connect URL: ${oauthUrl}`);
    }
    console.log('');
  }

  // Horace Lawrence auto-connect logic
  const horaceProfiles = profiles.filter((p: any) =>
    p.email.includes('horace.lawrence') || p.email.includes('powergeniesunrun')
  );

  if (horaceProfiles.length === 0) {
    console.log('No Horace Lawrence profile found in database.');
    return;
  }

  console.log('----------------------------------------------------');
  console.log('Horace Lawrence Calendar Setup:');

  for (const horace of horaceProfiles) {
    const existing = accounts.find((a: any) => a.user_id === horace.id);

    if (token) {
      console.log(`\nConnecting calendar for ${horace.email} with provided token...`);
      const ok = await connectCalendarAccount({
        userId: horace.id,
        email: horace.email,
        refreshToken: token,
        requiredForAvailability: true,
      });
      console.log(`Result: ${ok ? 'Successfully connected!' : 'Failed to connect.'}`);
    } else if (existing) {
      console.log(`\n${horace.email} already has Google Calendar connected to ${existing.google_email}`);
    } else {
      console.log(`\nDirect OAuth Connect Link for Horace (${horace.email}):`);
      const oauthUrl = generateGoogleOAuthUrl(horace.id);
      console.log(oauthUrl);
      console.log('\nHorace can open this link on his computer or phone to authorize calendar sync.');
    }
  }

  console.log('\n====================================================');
}

// Run directly when called from command line
if (process.argv[1]?.endsWith('connect_calendar.ts') || process.argv[1]?.endsWith('connect_calendar.js')) {
  main().catch(console.error);
}
