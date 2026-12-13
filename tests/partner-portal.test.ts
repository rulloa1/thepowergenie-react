import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import {
  isPartnerPortalPath,
  maskCustomerName,
  parsePartnerIdentifier,
  referralList,
  type PartnerDashboard,
} from '../shared/partnerPortal'
import { dashboardKey, handlePartnerPortal, openSession, sealSession } from '../server/partnerPortal'
import { resetRateLimits } from '../server/rate-limit'

const SITE = 'https://thepowergenie.theroyeffect.com'
const NOW = Date.parse('2026-12-13T12:00:00Z')

test('reads emails, phones and handles as sign-in identifiers', () => {
  assert.deepEqual(parsePartnerIdentifier(' Jalen@RoyEffect.com '), { kind: 'email', value: 'jalen@royeffect.com' })
  assert.deepEqual(parsePartnerIdentifier('(555) 234-5678'), { kind: 'phone', value: '15552345678' })
  assert.deepEqual(parsePartnerIdentifier('+1 555 234 5678'), { kind: 'phone', value: '15552345678' })
  assert.deepEqual(parsePartnerIdentifier('@JalenSolar'), { kind: 'slug', value: 'jalensolar' })
  assert.deepEqual(parsePartnerIdentifier(`${SITE}/p/jalen-smith`), { kind: 'slug', value: 'jalen-smith' })
  assert.equal(parsePartnerIdentifier(''), null)
  assert.equal(parsePartnerIdentifier('!!!'), null)
  assert.equal(parsePartnerIdentifier(42), null)
})

test('the portal lives at /partners/portal, apart from the sign-up page', () => {
  assert.ok(isPartnerPortalPath('/partners/portal'))
  assert.ok(isPartnerPortalPath('/partners/portal/'))
  assert.ok(!isPartnerPortalPath('/partners'))
})

test('partners only ever see a first name and last initial', () => {
  assert.equal(maskCustomerName('Marcus Vance'), 'Marcus V.')
  assert.equal(maskCustomerName('  elena  de la rostova '), 'elena R.')
  assert.equal(maskCustomerName('Cher'), 'Cher')
  assert.equal(maskCustomerName(''), 'Homeowner')
})

test('lists bookings newest first with their status', () => {
  const day = 24 * 60 * 60 * 1000
  const rows = [
    { id: 'a', customer_name: 'Marcus Vance', starts_at: new Date(NOW - 10 * day).toISOString(), status: 'booked' },
    { id: 'b', customer_name: 'Elena Rostova', starts_at: new Date(NOW + 2 * day).toISOString(), status: 'booked' },
    { id: 'c', customer_name: 'Devon Brooks', starts_at: new Date(NOW - 3 * day).toISOString(), status: 'booked' },
    { id: 'd', customer_name: 'Priya Nair', starts_at: new Date(NOW - 1 * day).toISOString(), status: 'cancelled' },
  ]
  assert.deepEqual(referralList(rows, new Set(['a']), NOW).map(r => [r.id, r.status, r.homeowner]), [
    ['b', 'upcoming', 'Elena R.'],
    ['d', 'cancelled', 'Priya N.'],
    ['c', 'consulted', 'Devon B.'],
    ['a', 'qualified', 'Marcus V.'],
  ])
})

test('sessions are signed and expire', () => {
  process.env.PARTNER_SESSION_SECRET = 'test-secret'
  const token = sealSession({ pid: 'p1', slug: 'jalen-smith', exp: NOW + 1000 })
  assert.deepEqual(openSession(token, NOW), { pid: 'p1', slug: 'jalen-smith', exp: NOW + 1000 })
  assert.equal(openSession(token, NOW + 2000), null)
  const [payload] = token.split('.')
  const forged = Buffer.from(JSON.stringify({ pid: 'p2', slug: 'someone', exp: NOW + 1000 })).toString('base64url')
  assert.equal(openSession(`${forged}.${token.split('.')[1]}`, NOW), null)
  assert.equal(openSession(`${payload}.bad`, NOW), null)
  assert.equal(openSession('', NOW), null)
})

/* ---------------------------------------------- the full flow, against a fake Supabase */

type Row = Record<string, unknown>
let partners: Row[] = []
let codes: Row[] = []
let appointments: Row[] = []
let qualifications: Row[] = []
let emails: { to: string; subject: string; text: string }[] = []
let texts: { to: string; body: string }[] = []
let profiles: Row[] = []
let authUser: Row | null = null
const realFetch = globalThis.fetch
const A1 = '11111111-1111-4111-8111-111111111111'
const A2 = '22222222-2222-4222-8222-222222222222'

/** Same rules as the SQL functions in the migration. */
function fakeRpc(name: string, args: Row): unknown {
  if (name === 'partner_claim_login_code') {
    const now = new Date().toISOString()
    const live = codes
      .filter(c => c.partner_id === args.p_partner && c.used_at == null && String(c.expires_at) > now)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
    if (!live || Number(live.attempts) >= 5) return false
    if (live.code_hash === args.p_hash) { live.used_at = now; return true }
    live.attempts = Number(live.attempts) + 1
    return false
  }
  if (name === 'partner_portal_stats') {
    const slug = String(args.p_slug).toLowerCase()
    const mine = appointments.filter(a => String(a.referral_rep).toLowerCase() === slug && a.status !== 'cancelled')
    const q = qualifications.filter(x => String(x.rep).toLowerCase() === slug)
    const now = Date.now()
    return [{
      consults: mine.length,
      upcoming_week: mine.filter(a => { const t = Date.parse(String(a.starts_at)); return t > now && t <= now + 7 * 864e5 }).length,
      qualified_homes: q.length,
      credits_cents: q.reduce((sum, x) => sum + Number(x.rep_credit_cents), 0),
    }]
  }
  throw new Error(`unexpected rpc ${name}`)
}

function matches(row: Row, url: URL): boolean {
  for (const [key, value] of url.searchParams) {
    if (['select', 'limit', 'order'].includes(key)) continue
    const field = String(row[key] ?? '')
    if (value.startsWith('eq.') && field !== value.slice(3)) return false
    if (value.startsWith('ilike.') && field.toLowerCase() !== value.slice(6).toLowerCase()) return false
    if (value === 'is.null' && row[key] != null) return false
    if (value.startsWith('gt.') && !(field > value.slice(3))) return false
    if (value.startsWith('in.(') && !value.slice(4, -1).split(',').includes(field)) return false
  }
  return true
}

beforeEach(() => {
  resetRateLimits()
  process.env.SUPABASE_URL = 'https://demo.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test'
  process.env.SITE_URL = SITE
  process.env.PARTNER_SESSION_SECRET = 'test-secret'
  process.env.RESEND_API_KEY = 're_test'
  process.env.NOTIFY_FROM = 'Power Genie <hello@example.com>'
  profiles = []
  authUser = null
  partners = [{ id: '7f9c2b1e-3a4d-4e5f-8a6b-1c2d3e4f5a6b', dashboard_key_version: 1, slug: 'jalen-smith', display_name: 'Jalen Smith', kind: 'spokesperson', business_name: 'Roy Effect Media', promo_code: 'JALEN10', email: 'jalen@royeffect.com', phone: '(555) 234-5678', phone_key: '15552345678', status: 'active' }]
  codes = []
  emails = []
  delete process.env.TWILIO_ACCOUNT_SID
  appointments = [
    { id: A1, customer_name: 'Marcus Vance', starts_at: '2026-12-01T16:00:00Z', status: 'booked', referral_rep: 'jalen-smith' },
    { id: A2, customer_name: 'Someone Else', starts_at: '2026-12-02T16:00:00Z', status: 'booked', referral_rep: 'other-rep' },
  ]
  qualifications = [{ appointment_id: A1, rep_credit_cents: 50000, rep: 'jalen-smith' }]
  texts = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = init?.method || 'GET'
    if (url.hostname === 'api.resend.com') {
      const body = JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string }
      emails.push({ to: body.to[0], subject: body.subject, text: body.text })
      return Response.json({ id: 'email' })
    }
    if (url.hostname === 'api.twilio.com') {
      const form = new URLSearchParams(String(init?.body))
      texts.push({ to: form.get('To') || '', body: form.get('Body') || '' })
      return Response.json({ sid: 'SM1' }, { status: 201 })
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      return Response.json(fakeRpc(url.pathname.slice('/rest/v1/rpc/'.length), JSON.parse(String(init?.body))))
    }
    if (url.pathname === '/auth/v1/user') return authUser ? Response.json(authUser) : new Response('{}', { status: 401 })
    const table = url.pathname.replace('/rest/v1/', '')
    if (table === 'hub_profiles') {
      const found = profiles.filter(row => matches(row, url))
      return found.length ? Response.json(found[0]) : new Response('{}', { status: 406 })
    }
    const store = { hub_partners: partners, hub_partner_login_codes: codes, hub_appointments: appointments, hub_referral_qualifications: qualifications }[table]
    assert.ok(store, `unexpected table ${table}`)
    if (method === 'POST') {
      store.push({ id: `c${store.length + 1}`, attempts: 0, used_at: null, created_at: new Date().toISOString(), ...JSON.parse(String(init?.body)) })
      return new Response(null, { status: 201 })
    }
    if (method === 'PATCH') {
      for (const row of store.filter(row => matches(row, url))) Object.assign(row, JSON.parse(String(init?.body)))
      return new Response(null, { status: 204 })
    }
    return Response.json(store.filter(row => matches(row, url)).reverse())
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
})

function post(body: Row, cookie?: string): Request {
  return new Request(`${SITE}/api/partner-portal`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: SITE, 'x-forwarded-for': '203.0.113.9', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })
}

test('a partner signs in with an emailed code and sees only their own referrals', async () => {
  await assert.rejects(handlePartnerPortal(new Request(`${SITE}/api/partner-portal`)), (e: Error & { status?: number }) => e.status === 401)

  const sent = await handlePartnerPortal(post({ action: 'send', identifier: '(555) 234-5678', channel: 'email' }))
  assert.equal(sent.status, 200)
  assert.equal(emails.length, 1)
  assert.equal(emails[0].to, 'jalen@royeffect.com')
  const code = emails[0].subject.slice(0, 6)
  assert.match(code, /^\d{6}$/)
  assert.ok(!JSON.stringify(codes).includes(`"${code}"`), 'the code itself is never stored')

  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0')
  await assert.rejects(handlePartnerPortal(post({ action: 'verify', identifier: '@jalen-smith', code: wrong })), (e: Error & { status?: number }) => e.status === 401)
  assert.equal(codes[0].attempts, 1)

  const verified = await handlePartnerPortal(post({ action: 'verify', identifier: '@jalen-smith', code }))
  assert.equal(verified.status, 200)
  const setCookie = verified.headers.get('set-cookie') || ''
  assert.match(setCookie, /^pg_partner=[^;]+; Path=\/api; HttpOnly; Secure; SameSite=Lax/)
  assert.ok(codes[0].used_at, 'a used code cannot be reused')
  await assert.rejects(handlePartnerPortal(post({ action: 'verify', identifier: '@jalen-smith', code })), (e: Error & { status?: number }) => e.status === 401)

  const cookie = setCookie.split(';')[0]
  const response = await handlePartnerPortal(new Request(`${SITE}/api/partner-portal`, { headers: { cookie } }))
  assert.equal(response.status, 200)
  const data = await response.json() as PartnerDashboard
  assert.equal(data.partner.link, `${SITE}/p/jalen-smith`)
  assert.equal(data.partner.promoCode, 'JALEN10')
  assert.deepEqual(data.stats, { consults: 1, upcomingThisWeek: 0, qualifiedHomes: 1, creditsCents: 50000 })
  assert.deepEqual(data.referrals.map(r => r.homeowner), ['Marcus V.'])
  assert.ok(!JSON.stringify(data).includes('Vance'))

  partners[0].status = 'paused'
  const paused = await handlePartnerPortal(new Request(`${SITE}/api/partner-portal`, { headers: { cookie } }))
  assert.equal(paused.status, 401)
})

test('an unknown email gets the same answer and no code', async () => {
  const response = await handlePartnerPortal(post({ action: 'send', identifier: 'nobody@example.com', channel: 'email' }))
  assert.equal(response.status, 200)
  const known = await handlePartnerPortal(post({ action: 'send', identifier: 'jalen@royeffect.com', channel: 'email' }))
  assert.deepEqual(await response.json(), await known.json())
  assert.equal(emails.length, 1)
  assert.equal(codes.length, 1)
})

test('a second code within a minute is not sent', async () => {
  await handlePartnerPortal(post({ action: 'send', identifier: 'jalen@royeffect.com', channel: 'email' }))
  await handlePartnerPortal(post({ action: 'send', identifier: 'jalen@royeffect.com', channel: 'email' }))
  assert.equal(codes.length, 1)
  assert.equal(emails.length, 1)
})

test('cross-site posts are refused', async () => {
  const request = new Request(`${SITE}/api/partner-portal`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ action: 'send', identifier: 'jalen@royeffect.com' }),
  })
  await assert.rejects(handlePartnerPortal(request), (e: Error & { status?: number }) => e.status === 403)
})

const PID = '7f9c2b1e-3a4d-4e5f-8a6b-1c2d3e4f5a6b'

test('a private dashboard link signs the partner in with no email or SMS provider', async () => {
  delete process.env.RESEND_API_KEY
  const status = await handlePartnerPortal(post({ action: 'status' }))
  assert.deepEqual(await status.json(), { email: false, sms: false })
  await assert.rejects(handlePartnerPortal(post({ action: 'send', identifier: 'jalen@royeffect.com', channel: 'email' })), (e: Error & { status?: number }) => e.status === 503)
  assert.equal(codes.length, 0)

  const response = await handlePartnerPortal(post({ action: 'link', key: dashboardKey(PID, 1) }))
  assert.equal(response.status, 200)
  const cookie = (response.headers.get('set-cookie') || '').split(';')[0]
  const dashboard = await handlePartnerPortal(new Request(`${SITE}/api/partner-portal`, { headers: { cookie } }))
  assert.equal(((await dashboard.json()) as PartnerDashboard).partner.slug, 'jalen-smith')
})

test('a tampered or retired dashboard link is refused', async () => {
  const key = dashboardKey(PID, 1)
  const tampered = key.slice(0, -2) + (key.endsWith('AA') ? 'BB' : 'AA')
  await assert.rejects(handlePartnerPortal(post({ action: 'link', key: tampered })), (e: Error & { status?: number }) => e.status === 401)
  await assert.rejects(handlePartnerPortal(post({ action: 'link', key: 'not-a-key' })), (e: Error & { status?: number }) => e.status === 401)
  partners[0].dashboard_key_version = 2
  await assert.rejects(handlePartnerPortal(post({ action: 'link', key })), (e: Error & { status?: number }) => e.status === 401)
  assert.equal((await handlePartnerPortal(post({ action: 'link', key: dashboardKey(PID, 2) }))).status, 200)
})

test('only a hub owner or admin can copy a partner\'s dashboard link', async () => {
  const ask = (token?: string) => new Request(`${SITE}/api/partner-portal`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: SITE, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action: 'owner-link', slug: 'jalen-smith' }),
  })
  await assert.rejects(handlePartnerPortal(ask()), (e: Error & { status?: number }) => e.status === 401)
  authUser = { id: '0b3c6a52-6f1e-4c3b-9d2a-5e8f7a6b4c3d' }
  await assert.rejects(handlePartnerPortal(ask('user-token')), (e: Error & { status?: number }) => e.status === 403)
  profiles = [{ id: '0b3c6a52-6f1e-4c3b-9d2a-5e8f7a6b4c3d', email: 'horace@example.com', role: 'owner', full_name: 'Horace' }]
  const response = await handlePartnerPortal(ask('owner-token'))
  const { url } = await response.json() as { url: string }
  assert.equal(url, `${SITE}/partners/portal#key=${dashboardKey(PID, 1)}`)
})

test('texted codes go to a full international number, whatever format the partner typed', async () => {
  process.env.TWILIO_ACCOUNT_SID = 'AC1'
  process.env.TWILIO_AUTH_TOKEN = 'token'
  process.env.TWILIO_FROM = '+15550000000'
  partners[0].phone = '15552345678'
  await handlePartnerPortal(post({ action: 'send', identifier: 'jalen@royeffect.com', channel: 'sms' }))
  assert.equal(texts.length, 1)
  assert.equal(texts[0].to, '+15552345678')
  delete process.env.TWILIO_ACCOUNT_SID
})

test('a used-up code stays used, and five wrong guesses lock it', async () => {
  await handlePartnerPortal(post({ action: 'send', identifier: 'jalen@royeffect.com', channel: 'email' }))
  const code = emails[0].subject.slice(0, 6)
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0')
  for (let i = 0; i < 5; i++) {
    await assert.rejects(handlePartnerPortal(post({ action: 'verify', identifier: 'jalen@royeffect.com', code: wrong })), (e: Error & { status?: number }) => e.status === 401)
  }
  // The right code no longer works after five misses.
  await assert.rejects(handlePartnerPortal(post({ action: 'verify', identifier: 'jalen@royeffect.com', code })), (e: Error & { status?: number }) => e.status === 401)
})
