/**
 * Partner links: spokespeople, models and businesses sign up at /partners and get
 * their own landing link (/p/<slug>) plus a QR code for it.
 *
 * The slug doubles as the booking referral tag (`ref`), so a consult booked from a
 * partner's page lands in hub_appointments.referral_rep with that slug, the same way
 * `/?ref=NAME` links already do.
 */

export const PARTNER_KINDS = ['spokesperson', 'model', 'influencer', 'business', 'other'] as const

export type PartnerKind = (typeof PARTNER_KINDS)[number]

export const PARTNER_KIND_LABELS: Record<PartnerKind, string> = {
  spokesperson: 'Spokesperson',
  model: 'Model',
  influencer: 'Creator / influencer',
  business: 'Business',
  other: 'Other',
}

/** Lowercase letters, digits and single hyphens, 1 to 40 characters, no hyphen at either end. */
export const PARTNER_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/

export const PRODUCTION_SITE = 'https://thepowergenie.theroyeffect.com'

/** "Jaylen Carter", "@JaylenC", "Café Sol LLC" -> "jaylen-carter", "jaylenc", "cafe-sol-llc". */
export function partnerSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

/** Promo codes are stored upper case: letters, digits and hyphens, 2 to 24 characters. */
export function normalizePromoCode(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
}

/** `/p/<slug>` (with or without a trailing slash). Anything else is not a partner page. */
export function partnerSlugFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length !== 2 || parts[0] !== 'p') return null
  let slug = parts[1]
  try {
    slug = decodeURIComponent(slug)
  } catch {
    return null
  }
  slug = slug.toLowerCase()
  return PARTNER_SLUG.test(slug) ? slug : null
}

export function isPartnerSignupPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === '/partners'
}

export function partnerLink(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, '')}/p/${slug}`
}

/** PNG of the link as a QR code, same generator the homeowner portal already uses. */
export function partnerQrUrl(link: string, size = 600): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=16&format=png&data=${encodeURIComponent(link)}`
}

export type PartnerSignup = {
  displayName: string
  kind: PartnerKind
  businessName: string | null
  promoCode: string | null
  email: string
  phone: string
}

export type PartnerSignupResult =
  | { ok: true; value: PartnerSignup }
  | { ok: false; error: string }

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function parsePartnerSignup(payload: unknown): PartnerSignupResult {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, error: 'Invalid request.' }
  const body = payload as Record<string, unknown>
  const displayName = text(body.displayName, 80)
  if (!displayName || !partnerSlug(displayName)) {
    return { ok: false, error: 'Enter the name, handle or business you go by.' }
  }
  const kindRaw = text(body.kind, 20)
  const kind: PartnerKind = (PARTNER_KINDS as readonly string[]).includes(kindRaw) ? kindRaw as PartnerKind : 'other'
  const businessName = text(body.businessName, 80)
  const promoRaw = text(body.promoCode, 40)
  const promoCode = promoRaw ? normalizePromoCode(promoRaw) : ''
  if (promoRaw && (promoCode.length < 2 || !partnerSlug(promoCode))) {
    return { ok: false, error: 'Promo codes use letters and numbers, 2 to 24 characters.' }
  }
  const email = text(body.email, 254).toLowerCase()
  if (!EMAIL.test(email)) return { ok: false, error: 'Enter a valid email address.' }
  const phone = text(body.phone, 40)
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) return { ok: false, error: 'Enter a phone number with area code.' }
  return { ok: true, value: { displayName, kind, businessName: businessName || null, promoCode: promoCode || null, email, phone } }
}

/** The promo code wins when there is one, so a partner can hand out `/p/jaylen25`. */
export function preferredPartnerSlug(signup: Pick<PartnerSignup, 'displayName' | 'promoCode'>): string {
  return partnerSlug(signup.promoCode || '') || partnerSlug(signup.displayName)
}

/** Candidates tried in order when the preferred slug is taken: name, name-2 ... name-9. */
export function partnerSlugCandidates(base: string): string[] {
  const stem = base.slice(0, 37).replace(/-+$/g, '')
  return [base, ...Array.from({ length: 8 }, (_, i) => `${stem}-${i + 2}`)]
}

/** What a partner page shows about its partner. All of it is on the page for every visitor. */
export type PartnerPublic = {
  slug: string
  displayName: string
  businessName: string | null
  promoCode: string | null
}
