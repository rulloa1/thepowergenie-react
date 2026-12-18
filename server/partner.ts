import { siteOrigin } from '../supabase/functions/_shared/notify.js'
import {
  PARTNER_SLUG,
  parsePartnerSignup,
  partnerLink,
  partnerQrUrl,
  partnerSlugCandidates,
  preferredPartnerSlug,
  type PartnerPublic,
  type PartnerSignup,
} from '../shared/partner.js'
import { assertSameOrigin, clientIp, honeypotTripped, HttpError, isRecord, json, readWebJson } from './http.js'
import { sendCustomEmail } from './notify.js'
import { enforceRateLimit } from './rate-limit.js'
import { supabaseFetch } from './supabase.js'
import { dashboardUrl } from './partnerPortal.js'

/**
 * Partner sign-up (POST /api/partner) and the public name lookup for a partner page
 * (GET /api/partner?slug=...).
 *
 * Rows live in public.hub_partners (see supabase/migrations/20261213060000_hub_partners.sql).
 * The table has RLS on and no public policies, so every read and write goes through this
 * server with the service key. The GET returns only what the partner's own page shows to
 * every visitor anyway: display name, business name and promo code.
 */

const THIRTY_MINUTES = 30 * 60 * 1000
const TABLE = '/rest/v1/hub_partners'

type PartnerRow = { slug: string; display_name: string; business_name: string | null; promo_code: string | null }

const PUBLIC_COLUMNS = 'slug,display_name,business_name,promo_code'

export type PartnerLinkResponse = PartnerPublic & {
  link: string
  qrUrl: string
  existing: boolean
  /** Private dashboard link. Only on the screen that created the page, never for a repeat email. */
  dashboardUrl?: string
}

async function newPartnerDashboardUrl(slug: string): Promise<string | undefined> {
  const response = await supabaseFetch(`${TABLE}?select=id,dashboard_key_version&slug=eq.${encodeURIComponent(slug)}&limit=1`)
  if (!response.ok) return undefined
  const [row] = (await response.json().catch(() => [])) as { id: string; dashboard_key_version?: number }[]
  return row?.id ? dashboardUrl(row.id, row.dashboard_key_version ?? 1) : undefined
}

function linkResponse(row: PartnerRow, existing: boolean): PartnerLinkResponse {
  const link = partnerLink(siteOrigin(process.env.SITE_URL), row.slug)
  return { ...publicPartner(row), link, qrUrl: partnerQrUrl(link), existing }
}

function publicPartner(row: PartnerRow): PartnerPublic {
  return {
    slug: row.slug,
    displayName: row.display_name,
    businessName: row.business_name || null,
    promoCode: row.promo_code || null,
  }
}

function notReady(status: number): boolean {
  // PostgREST answers 404 (or 42P01 in the body) until the migration has been applied.
  return status === 404
}

async function selectOne(filter: string, activeOnly = true): Promise<PartnerRow | null> {
  const status = activeOnly ? 'status=eq.active&' : ''
  const response = await supabaseFetch(`${TABLE}?select=${PUBLIC_COLUMNS}&${status}${filter}&limit=1`)
  if (notReady(response.status)) throw new HttpError(503, 'Partner sign-up is not switched on yet. Please check back soon.')
  if (!response.ok) {
    console.error('partner_select_failed', response.status)
    throw new HttpError(502, 'We could not look that up. Please try again.')
  }
  const rows = (await response.json()) as PartnerRow[]
  return rows[0] ?? null
}

async function slugTaken(slug: string): Promise<boolean> {
  const response = await supabaseFetch(`${TABLE}?select=slug&slug=eq.${encodeURIComponent(slug)}&limit=1`)
  if (notReady(response.status)) throw new HttpError(503, 'Partner sign-up is not switched on yet. Please check back soon.')
  if (!response.ok) throw new HttpError(502, 'We could not save that. Please try again.')
  return ((await response.json()) as unknown[]).length > 0
}

type InsertOutcome = 'created' | 'slug_taken' | 'promo_taken' | 'email_taken'

async function insertPartner(signup: PartnerSignup, slug: string): Promise<InsertOutcome> {
  const response = await supabaseFetch(TABLE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify({
      slug,
      display_name: signup.displayName,
      kind: signup.kind,
      business_name: signup.businessName,
      promo_code: signup.promoCode,
      email: signup.email,
      phone: signup.phone,
    }),
  })
  if (response.ok) return 'created'
  if (notReady(response.status)) throw new HttpError(503, 'Partner sign-up is not switched on yet. Please check back soon.')
  if (response.status === 409) {
    const detail = await response.text().catch(() => '')
    if (detail.includes('hub_partners_email')) return 'email_taken'
    if (detail.includes('hub_partners_promo_code')) return 'promo_taken'
    return 'slug_taken'
  }
  console.error('partner_insert_failed', response.status)
  throw new HttpError(502, 'We could not save that. Please try again.')
}

function rowFor(signup: PartnerSignup, slug: string): PartnerRow {
  return { slug, display_name: signup.displayName, business_name: signup.businessName, promo_code: signup.promoCode }
}

/** Picks the first free slug, inserts, and retries once on a race. */
async function createPartner(signup: PartnerSignup): Promise<PartnerRow> {
  const preferred = preferredPartnerSlug(signup)
  // A promo code is the partner's chosen link, so a clash asks for another code.
  const candidates = signup.promoCode ? [preferred] : partnerSlugCandidates(preferred)
  for (const slug of candidates) {
    if (await slugTaken(slug)) continue
    const outcome = await insertPartner(signup, slug)
    if (outcome === 'created') return rowFor(signup, slug)
    if (outcome === 'email_taken') {
      const existing = await selectOne(`email=eq.${encodeURIComponent(signup.email)}`, false)
      if (existing) return existing
    }
    if (outcome === 'promo_taken') break
  }
  if (signup.promoCode) throw new HttpError(409, 'That promo code is already taken. Try a different one.')
  throw new HttpError(409, 'That name is already taken. Add a word or your city and try again.')
}

async function sendWelcome(signup: PartnerSignup, result: PartnerLinkResponse): Promise<boolean> {
  // Off unless PARTNER_WELCOME_EMAIL=1, so a deploy alone never emails anyone.
  if (process.env.PARTNER_WELCOME_EMAIL !== '1') return false
  const body = [
    `Hi ${signup.displayName},`,
    '',
    'Here is your personal PowerGenie link. Everyone who opens it sees',
    `"${signup.displayName} presents the PowerGenie Experience", and consults booked from it are credited to you.`,
    '',
    `Your link: ${result.link}`,
    `Your QR code: ${result.qrUrl}`,
    ...(result.dashboardUrl ? ['', 'Your private dashboard (keep this to yourself, it signs you in):', result.dashboardUrl] : []),
    '',
    'The Power Genie team',
  ].join('\n')
  try {
    return await sendCustomEmail(signup.email, 'Your PowerGenie partner link and QR code', body)
  } catch {
    return false
  }
}

export async function handlePartnerSignup(request: Request): Promise<Response> {
  assertSameOrigin(request)
  enforceRateLimit(`partner:${clientIp(request)}`, 6, THIRTY_MINUTES)
  const body = await readWebJson(request, 8_000)
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.')
  const parsed = parsePartnerSignup(body)
  if (!parsed.ok) throw new HttpError(400, parsed.error)
  if (honeypotTripped(body.pg_leave_blank)) {
    // Bots get a believable answer and nothing is saved.
    const slug = preferredPartnerSlug(parsed.value)
    return json({ ok: true, partner: linkResponse(rowFor(parsed.value, slug), false), emailed: false })
  }

  const existing = await selectOne(`email=eq.${encodeURIComponent(parsed.value.email)}`, false)
  const row = existing ?? await createPartner(parsed.value)
  const partner = linkResponse(row, !!existing)
  // Someone typing a partner's email again gets the public link back, never the private one.
  if (!existing) partner.dashboardUrl = await newPartnerDashboardUrl(row.slug)
  const emailed = await sendWelcome(parsed.value, partner)
  return json({ ok: true, partner, emailed })
}

export async function handlePartnerLookup(request: Request, url: URL): Promise<Response> {
  enforceRateLimit(`partner-lookup:${clientIp(request)}`, 120, 10 * 60 * 1000)
  const slug = (url.searchParams.get('slug') || '').toLowerCase()
  if (!PARTNER_SLUG.test(slug)) throw new HttpError(404, 'Partner not found.')
  const row = await selectOne(`slug=eq.${encodeURIComponent(slug)}`)
  if (!row) throw new HttpError(404, 'Partner not found.')
  return json(publicPartner(row), 200, { 'cache-control': 'public, max-age=300' })
}
