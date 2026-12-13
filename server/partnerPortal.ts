import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { siteOrigin } from '../supabase/functions/_shared/notify.js'
import { partnerLink, partnerQrUrl } from '../shared/partner.js'
import {
  parsePartnerIdentifier,
  summarizeReferrals,
  type PartnerDashboard,
  type PartnerIdentifier,
} from '../shared/partnerPortal.js'
import { assertSameOrigin, clientIp, HttpError, isRecord, json, readWebJson } from './http.js'
import { sendCustomEmail, sendCustomSms } from './notify.js'
import { enforceRateLimit } from './rate-limit.js'
import { supabaseConfig, supabaseFetch } from './supabase.js'

/**
 * Partner portal API at /api/partner-portal.
 *
 *   GET                       the signed-in partner's dashboard (401 when signed out)
 *   POST {action:'send'}      email or text a six-digit code to a partner's email or phone
 *   POST {action:'verify'}    trade that code for a session cookie
 *   POST {action:'signout'}   clear the cookie
 *
 * Partners are not Supabase auth users. The session is an HMAC-signed cookie that only this
 * server reads, and every query runs here with the service key, scoped to that partner's slug.
 */

const COOKIE = 'pg_partner'
const SESSION_DAYS = 30
const CODE_MINUTES = 10
const MAX_ATTEMPTS = 5
const RESEND_SECONDS = 60
const CODES_PER_HOUR = 5
const THIRTY_MINUTES = 30 * 60 * 1000
const GENERIC_SENT = 'If that matches a partner page, a sign-in code is on its way. It expires in 10 minutes.'
const BAD_CODE = 'That code is not right or has expired. Request a new one and try again.'

type PartnerRow = {
  id: string
  slug: string
  display_name: string
  kind: string
  business_name: string | null
  promo_code: string | null
  email: string
  phone: string
}

type Session = { pid: string; slug: string; exp: number }

function secret(): string {
  // A dedicated secret when set; otherwise derived from the service key, kept apart from upload receipts.
  return process.env.PARTNER_SESSION_SECRET?.trim() || `partner-session:${supabaseConfig().key}`
}

function sign(value: string): string {
  return createHmac('sha256', secret()).update(value).digest('base64url')
}

export function sealSession(session: Session): string {
  const payload = Buffer.from(JSON.stringify(session)).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export function openSession(token: string | null | undefined, now = Date.now()): Session | null {
  if (!token) return null
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra !== undefined) return null
  const left = Buffer.from(signature)
  const right = Buffer.from(sign(payload))
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Session
    if (typeof parsed.pid !== 'string' || typeof parsed.slug !== 'string' || typeof parsed.exp !== 'number') return null
    return parsed.exp > now ? parsed : null
  } catch {
    return null
  }
}

export function codeHash(partnerId: string, code: string): string {
  return createHmac('sha256', secret()).update(`login-code:${partnerId}:${code}`).digest('hex')
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') || ''
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=') || null
  }
  return null
}

function sessionCookie(value: string, maxAgeSeconds: number): string {
  return `${COOKIE}=${value}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`
}

async function rows<T>(path: string): Promise<T[]> {
  const response = await supabaseFetch(path)
  if (response.status === 404) throw new HttpError(503, 'The partner portal is not switched on yet. Please check back soon.')
  if (!response.ok) {
    console.error('partner_portal_select_failed', response.status)
    throw new HttpError(502, 'We could not load that. Please try again.')
  }
  return (await response.json()) as T[]
}

async function write(path: string, method: 'POST' | 'PATCH', body: Record<string, unknown>): Promise<void> {
  const response = await supabaseFetch(path, {
    method,
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    console.error('partner_portal_write_failed', response.status)
    throw new HttpError(502, 'We could not do that. Please try again.')
  }
}

const PARTNER_COLUMNS = 'id,slug,display_name,kind,business_name,promo_code,email,phone'

async function findPartner(identifier: PartnerIdentifier): Promise<PartnerRow | null> {
  const column = identifier.kind === 'email' ? 'email' : identifier.kind === 'phone' ? 'phone_key' : 'slug'
  const found = await rows<PartnerRow>(
    `/rest/v1/hub_partners?select=${PARTNER_COLUMNS}&status=eq.active&${column}=eq.${encodeURIComponent(identifier.value)}&limit=1`,
  )
  return found[0] ?? null
}

async function sendCode(request: Request, body: Record<string, unknown>): Promise<Response> {
  const identifier = parsePartnerIdentifier(body.identifier)
  if (!identifier) throw new HttpError(400, 'Enter the email, phone number or handle you used for your page.')
  const channel = body.channel === 'sms' ? 'sms' : 'email'
  enforceRateLimit(`partner-code:${identifier.value}`, 3, THIRTY_MINUTES)

  const partner = await findPartner(identifier)
  // Same answer whether or not the partner exists, so the form never reveals who has a page.
  if (!partner) return json({ ok: true, message: GENERIC_SENT })

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const recent = await rows<{ created_at: string }>(
    `/rest/v1/hub_partner_login_codes?select=created_at&partner_id=eq.${partner.id}&created_at=gt.${encodeURIComponent(since)}&order=created_at.desc`,
  )
  const lastAt = recent[0] ? Date.parse(recent[0].created_at) : 0
  if (recent.length >= CODES_PER_HOUR || Date.now() - lastAt < RESEND_SECONDS * 1000) {
    return json({ ok: true, message: GENERIC_SENT })
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await write('/rest/v1/hub_partner_login_codes', 'POST', {
    partner_id: partner.id,
    code_hash: codeHash(partner.id, code),
    channel,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60 * 1000).toISOString(),
  })

  const text = `${code} is your PowerGenie partner sign-in code. It expires in ${CODE_MINUTES} minutes. If you did not ask for it, ignore this message.`
  const delivered = channel === 'sms'
    ? await sendCustomSms(partner.phone, text)
    : await sendCustomEmail(partner.email, `${code} is your PowerGenie partner sign-in code`, text)
  if (!delivered) console.error('partner_portal_code_not_delivered', channel)
  return json({ ok: true, message: GENERIC_SENT })
}

async function verifyCode(request: Request, body: Record<string, unknown>): Promise<Response> {
  const identifier = parsePartnerIdentifier(body.identifier)
  const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : ''
  if (!identifier || code.length !== 6) throw new HttpError(400, 'Enter the six-digit code we sent you.')
  enforceRateLimit(`partner-verify:${clientIp(request)}`, 20, THIRTY_MINUTES)

  const partner = await findPartner(identifier)
  if (!partner) throw new HttpError(401, BAD_CODE)
  const now = new Date().toISOString()
  const [latest] = await rows<{ id: string; code_hash: string; attempts: number }>(
    `/rest/v1/hub_partner_login_codes?select=id,code_hash,attempts&partner_id=eq.${partner.id}&used_at=is.null&expires_at=gt.${encodeURIComponent(now)}&order=created_at.desc&limit=1`,
  )
  if (!latest || latest.attempts >= MAX_ATTEMPTS) throw new HttpError(401, BAD_CODE)

  const expected = Buffer.from(latest.code_hash)
  const given = Buffer.from(codeHash(partner.id, code))
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await write(`/rest/v1/hub_partner_login_codes?id=eq.${latest.id}`, 'PATCH', { attempts: latest.attempts + 1 })
    throw new HttpError(401, BAD_CODE)
  }
  await write(`/rest/v1/hub_partner_login_codes?id=eq.${latest.id}`, 'PATCH', { used_at: now })

  const maxAge = SESSION_DAYS * 24 * 60 * 60
  const token = sealSession({ pid: partner.id, slug: partner.slug, exp: Date.now() + maxAge * 1000 })
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, maxAge), 'cache-control': 'no-store' })
}

async function dashboard(request: Request): Promise<Response> {
  const session = openSession(readCookie(request, COOKIE))
  if (!session) throw new HttpError(401, 'Please sign in.')
  enforceRateLimit(`partner-dashboard:${session.pid}`, 60, 10 * 60 * 1000)

  const [partner] = await rows<PartnerRow>(
    `/rest/v1/hub_partners?select=${PARTNER_COLUMNS}&status=eq.active&id=eq.${encodeURIComponent(session.pid)}&limit=1`,
  )
  // A paused partner, or a slug that changed, ends the session.
  if (!partner || partner.slug !== session.slug) {
    return json({ error: 'Please sign in.' }, 401, { 'set-cookie': sessionCookie('', 0) })
  }
  const slug = encodeURIComponent(partner.slug)
  const [appointments, qualifications] = await Promise.all([
    rows<{ id: string; customer_name: string | null; starts_at: string; status: string }>(
      `/rest/v1/hub_appointments?select=id,customer_name,starts_at,status&referral_rep=ilike.${slug}&order=starts_at.desc&limit=500`,
    ),
    rows<{ appointment_id: string; rep_credit_cents: number }>(
      `/rest/v1/hub_referral_qualifications?select=appointment_id,rep_credit_cents&rep=ilike.${slug}&limit=500`,
    ),
  ])
  const link = partnerLink(siteOrigin(process.env.SITE_URL), partner.slug)
  const { stats, referrals } = summarizeReferrals(appointments, qualifications, Date.now())
  const result: PartnerDashboard = {
    partner: {
      slug: partner.slug,
      displayName: partner.display_name,
      kind: partner.kind,
      businessName: partner.business_name,
      promoCode: partner.promo_code,
      email: partner.email,
      phone: partner.phone,
      link,
      qrUrl: partnerQrUrl(link),
    },
    stats,
    referrals: referrals.slice(0, 100),
  }
  return json(result, 200, { 'cache-control': 'no-store' })
}

export async function handlePartnerPortal(request: Request): Promise<Response> {
  if (request.method === 'GET') return dashboard(request)
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.')
  assertSameOrigin(request)
  enforceRateLimit(`partner-portal:${clientIp(request)}`, 30, THIRTY_MINUTES)
  const body = await readWebJson(request, 4_000)
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.')
  if (body.action === 'send') return sendCode(request, body)
  if (body.action === 'verify') return verifyCode(request, body)
  if (body.action === 'signout') return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) })
  throw new HttpError(400, 'Invalid request.')
}
