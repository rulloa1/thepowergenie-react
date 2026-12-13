/**
 * Partner portal (/partners/portal): a partner signs in with a one-time code sent to the
 * email or phone they used at /partners, then sees how their page is doing.
 *
 * Everything here is shared by the browser and the website server.
 */

export const PARTNER_PORTAL_PATH = '/partners/portal'

export function isPartnerPortalPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === PARTNER_PORTAL_PATH
}

export type PartnerIdentifier =
  | { kind: 'email'; value: string }
  | { kind: 'phone'; value: string }
  | { kind: 'slug'; value: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Email, a 10 to 15 digit phone number, or the handle in their link (`@jalensolar`, `/p/jalen-smith`). */
export function parsePartnerIdentifier(input: unknown): PartnerIdentifier | null {
  if (typeof input !== 'string') return null
  const raw = input.trim().slice(0, 254)
  if (!raw) return null
  if (raw.includes('@') && EMAIL.test(raw)) return { kind: 'email', value: raw.toLowerCase() }
  const digits = raw.replace(/\D/g, '')
  if (/^[+\d\s().-]+$/.test(raw) && digits.length >= 10 && digits.length <= 15) {
    return { kind: 'phone', value: digits.length === 10 ? `1${digits}` : digits }
  }
  const slug = raw
    .replace(/^.*\/p\//i, '')
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug) ? { kind: 'slug', value: slug } : null
}

/** Digits only, with a leading US 1 when the number has ten digits. Used to match stored phones. */
export function phoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return digits.length === 10 ? `1${digits}` : digits
}

/** "Marcus Vance" -> "Marcus V.". Partners are not staff, so they never see a full name. */
export function maskCustomerName(name: string | null | undefined): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'Homeowner'
  const first = parts[0].slice(0, 24)
  const last = parts.length > 1 ? parts[parts.length - 1] : ''
  return last ? `${first} ${last[0].toUpperCase()}.` : first
}

/** "jalen@royeffect.com" -> "ja•••@royeffect.com"; "+15102417007" -> "•••-•••-7007". */
export function maskDestination(channel: 'email' | 'sms', value: string): string {
  if (channel === 'email') {
    const [user, domain] = value.split('@')
    return `${user.slice(0, 2)}•••@${domain ?? ''}`
  }
  return `•••-•••-${value.replace(/\D/g, '').slice(-4)}`
}

export type ReferralStatus = 'qualified' | 'upcoming' | 'consulted' | 'cancelled'

export const REFERRAL_STATUS_LABELS: Record<ReferralStatus, string> = {
  qualified: 'Home qualified',
  upcoming: 'Consult booked',
  consulted: 'Consult held',
  cancelled: 'Cancelled',
}

export type PartnerReferral = {
  id: string
  homeowner: string
  status: ReferralStatus
  consultAt: string
}

export type PartnerDashboard = {
  partner: {
    slug: string
    displayName: string
    kind: string
    businessName: string | null
    promoCode: string | null
    email: string
    phone: string
    link: string
    qrUrl: string
  }
  stats: {
    consults: number
    upcomingThisWeek: number
    qualifiedHomes: number
    creditsCents: number
  }
  referrals: PartnerReferral[]
}

type AppointmentLike = { id: string; customer_name: string | null; starts_at: string; status: string }

/** Status of one booking from the partner's page, given which ones the owner confirmed as qualified homes. */
export function referralStatus(row: AppointmentLike, qualified: ReadonlySet<string>, now: number): ReferralStatus {
  if (qualified.has(row.id)) return 'qualified'
  if (row.status === 'cancelled') return 'cancelled'
  return Date.parse(row.starts_at) > now ? 'upcoming' : 'consulted'
}

export function summarizeReferrals(
  rows: readonly AppointmentLike[],
  qualifications: readonly { appointment_id: string; rep_credit_cents: number }[],
  now: number,
): { stats: PartnerDashboard['stats']; referrals: PartnerReferral[] } {
  const qualified = new Set(qualifications.map(q => q.appointment_id))
  const weekAhead = now + 7 * 24 * 60 * 60 * 1000
  const referrals = rows
    .map(row => ({
      id: row.id,
      homeowner: maskCustomerName(row.customer_name),
      status: referralStatus(row, qualified, now),
      consultAt: row.starts_at,
    }))
    .sort((a, b) => Date.parse(b.consultAt) - Date.parse(a.consultAt))
  const live = rows.filter(row => row.status !== 'cancelled')
  return {
    stats: {
      consults: live.length,
      upcomingThisWeek: live.filter(row => {
        const at = Date.parse(row.starts_at)
        return at > now && at <= weekAhead
      }).length,
      qualifiedHomes: qualified.size,
      creditsCents: qualifications.reduce((sum, q) => sum + (Number.isFinite(q.rep_credit_cents) ? q.rep_credit_cents : 0), 0),
    },
    referrals,
  }
}
