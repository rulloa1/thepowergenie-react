import { randomUUID } from 'node:crypto'
import { HttpError, honeypotTripped, isRecord } from './http.js'
import { insertRow, supabaseFetch } from './supabase.js'
import { sendCustomEmail, sendCustomSms } from './notify.js'
import { siteOrigin } from '../supabase/functions/_shared/notify.js'

/**
 * A partner is a spokesperson, model, creator or business with their own
 * personified page at /p/<slug>. The sign-up saves the partner, then emails and
 * texts the link and a QR code image. The browser also shows both at once.
 *
 * Only the public fields leave the server: email and phone stay in the table.
 */

const KINDS = ['spokesperson', 'model', 'business', 'creator'] as const
export type PartnerKind = (typeof KINDS)[number]

export type PublicPartner = {
  /** URL slug of the landing page, also the referral value saved on leads. */
  ref: string
  displayName: string
  businessName: string | null
  promoCode: string
}

export type PartnerSignup = PublicPartner & { kind: PartnerKind; email: string; phone: string }

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Handle to URL slug: "Jalen Smith" -> "jalen-smith", "Rory & Co." -> "rory-and-co". */
function partnerSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

/** The landing link. `/p/<slug>` opens the site with the partner's name on top. */
export function partnerLink(slug: string): string {
  return `${siteOrigin(process.env.SITE_URL)}/p/${slug}`
}

/** QR image for the landing link. Same public generator the homeowner portal uses. */
export function partnerQr(link: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=640x640&margin=16&data=${encodeURIComponent(link)}`
}

export function parsePartnerSignup(body: unknown): PartnerSignup {
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.')
  if (honeypotTripped(body.pg_leave_blank)) throw new HttpError(400, 'Please try that again.')

  const displayName = text(body.displayName, 80)
  if (displayName.length < 2) throw new HttpError(400, 'Please enter your name or handle.')

  const kindRaw = text(body.kind, 20) as PartnerKind
  const kind: PartnerKind = KINDS.includes(kindRaw) ? kindRaw : 'spokesperson'

  const businessName = text(body.businessName, 120) || null
  const promoCode = text(body.promoCode, 40).toUpperCase().replace(/[^A-Z0-9-]/g, '').replace(/^[-]+|[-]+$/g, '')
  if (promoCode.length < 2) throw new HttpError(400, 'Please add a promo code. Letters and numbers only.')

  const email = text(body.email, 254).toLowerCase()
  if (!EMAIL.test(email)) throw new HttpError(400, 'Please enter an email address.')

  const phone = text(body.phone, 40)
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) throw new HttpError(400, 'Please enter a phone number.')

  return { ref: partnerSlug(displayName) || partnerSlug(promoCode) || 'partner', displayName, businessName, promoCode, kind, email, phone }
}

/**
 * Saves the partner. A taken handle gets a number on the end ("jalen-smith-2")
 * instead of an error, so a repeat sign-up still gets a working page.
 */
export async function createPartner(input: PartnerSignup): Promise<PublicPartner> {
  const base = input.ref.length >= 2 ? input.ref : 'partner'
  const createdAt = new Date().toISOString()
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const slug = attempt === 1 ? base : `${base.slice(0, 36).replace(/-+$/g, '')}-${attempt}`
    const result = await insertRow('hub_partners', {
      id: randomUUID(),
      slug,
      display_name: input.displayName,
      kind: input.kind,
      business_name: input.businessName,
      promo_code: input.promoCode,
      email: input.email,
      phone: input.phone,
      created_at: createdAt,
    })
    if (result === 'created') {
      return {
        ref: slug,
        displayName: input.displayName,
        businessName: input.businessName,
        promoCode: input.promoCode,
      }
    }
  }
  throw new HttpError(409, 'That handle is already in use. Add a number to your name and try again.')
}

type PartnerColumns = {
  slug: string
  display_name: string
  business_name: string | null
  promo_code: string
}

/** Public view of one partner page. Email and phone are never returned. */
export async function findPartner(slug: string): Promise<PublicPartner | null> {
  if (!SLUG.test(slug)) return null
  const params = new URLSearchParams({
    select: 'slug,display_name,business_name,promo_code',
    slug: `eq.${slug}`,
    limit: '1',
  })
  const response = await supabaseFetch(`/rest/v1/hub_partners?${params.toString()}`)
  if (!response.ok) {
    console.error('partner_lookup_failed', response.status)
    throw new HttpError(503, 'Those partner pages are not available right now.')
  }
  const row = ((await response.json()) as PartnerColumns[])[0]
  if (!row) return null
  return {
    ref: row.slug,
    displayName: row.display_name,
    businessName: row.business_name || null,
    promoCode: row.promo_code,
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => (
    char === '&' ? '&amp;' : char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '"' ? '&quot;' : '&#39;'
  ))
}

/** Link and QR code to the partner, by email and text. A failure never throws. */
export async function sendPartnerPage(partner: PartnerSignup, link: string, qr: string): Promise<{ emailed: boolean; texted: boolean }> {
  const name = partner.displayName
  const lines = [
    `${name}, your PowerGenie page is live.`,
    '',
    `Your link: ${link}`,
    `Your promo code: ${partner.promoCode}`,
    `Your QR code image: ${qr}`,
    '',
    'Share the link or the QR code. Anyone who opens it sees the PowerGenie Experience with your name at the top, and can book a free solar consult with your code already attached.',
    '',
    'The Power Genie',
  ]
  const html = [
    `<p><strong>${escapeHtml(name)}</strong>, your PowerGenie page is live.</p>`,
    `<p>Your link: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a><br />Your promo code: <strong>${escapeHtml(partner.promoCode)}</strong></p>`,
    `<p><img src="${escapeHtml(qr)}" alt="QR code for your PowerGenie page" width="240" height="240" /></p>`,
    '<p>Share the link or the QR code. Anyone who opens it sees the PowerGenie Experience with your name at the top, and can book a free solar consult with your code already attached.</p>',
    '<p>The Power Genie</p>',
  ].join('\n')

  const [emailed, texted] = await Promise.all([
    sendCustomEmail(partner.email, `${name}, your PowerGenie page is ready`, lines.join('\n'), html).catch(() => false),
    sendCustomSms(partner.phone, `${name}, your PowerGenie page is live: ${link} (QR: ${qr})`).catch(() => false),
  ])
  return { emailed, texted }
}
