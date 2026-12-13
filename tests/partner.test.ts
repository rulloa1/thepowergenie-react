import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import {
  normalizePromoCode,
  parsePartnerSignup,
  partnerQrUrl,
  partnerSlug,
  partnerSlugCandidates,
  partnerSlugFromPath,
  preferredPartnerSlug,
} from '../shared/partner'
import { handlePartnerLookup, handlePartnerSignup } from '../server/partner'
import { resetRateLimits } from '../server/rate-limit'

test('turns names, handles and businesses into link slugs', () => {
  assert.equal(partnerSlug('Jaylen Carter'), 'jaylen-carter')
  assert.equal(partnerSlug('@JaylenC'), 'jaylenc')
  assert.equal(partnerSlug('Café Sol & Co.'), 'cafe-sol-and-co')
  assert.equal(partnerSlug('!!!'), '')
  assert.ok(partnerSlug('a'.repeat(60)).length <= 40)
  assert.equal(normalizePromoCode(' jaylen 25! '), 'JAYLEN25')
})

test('reads only /p/<slug> as a partner page', () => {
  assert.equal(partnerSlugFromPath('/p/jaylen25'), 'jaylen25')
  assert.equal(partnerSlugFromPath('/p/Jaylen25/'), 'jaylen25')
  assert.equal(partnerSlugFromPath('/p/'), null)
  assert.equal(partnerSlugFromPath('/p/a/b'), null)
  assert.equal(partnerSlugFromPath('/p/-bad'), null)
  assert.equal(partnerSlugFromPath('/partners'), null)
})

test('validates the sign-up and prefers the promo code for the link', () => {
  const parsed = parsePartnerSignup({ displayName: ' Jaylen  Carter ', kind: 'model', promoCode: 'jaylen25', email: 'Jay@Example.com', phone: '(713) 555-0100' })
  assert.ok(parsed.ok)
  if (!parsed.ok) return
  assert.deepEqual(parsed.value, { displayName: 'Jaylen Carter', kind: 'model', businessName: null, promoCode: 'JAYLEN25', email: 'jay@example.com', phone: '(713) 555-0100' })
  assert.equal(preferredPartnerSlug(parsed.value), 'jaylen25')
  assert.equal(preferredPartnerSlug({ displayName: 'Sol Café', promoCode: null }), 'sol-cafe')
  assert.equal(parsePartnerSignup({ displayName: 'X', email: 'nope', phone: '7135550100' }).ok, false)
  assert.equal(parsePartnerSignup({ displayName: 'X', email: 'x@example.com', phone: '555' }).ok, false)
  assert.equal(parsePartnerSignup({ displayName: '', email: 'x@example.com', phone: '7135550100' }).ok, false)
  const odd = parsePartnerSignup({ displayName: 'X', kind: 'admin', email: 'x@example.com', phone: '7135550100' })
  assert.ok(odd.ok && odd.value.kind === 'other')
  assert.deepEqual(partnerSlugCandidates('sol-cafe').slice(0, 3), ['sol-cafe', 'sol-cafe-2', 'sol-cafe-3'])
  assert.match(partnerQrUrl('https://example.com/p/x'), /data=https%3A%2F%2Fexample\.com%2Fp%2Fx$/)
})

type Row = Record<string, unknown>
let rows: Row[] = []
let posts: Row[] = []
const realFetch = globalThis.fetch

function filterRows(url: URL): Row[] {
  return rows.filter(row => {
    for (const [key, value] of url.searchParams) {
      if (['select', 'limit'].includes(key)) continue
      if (value.startsWith('eq.') && String(row[key]) !== value.slice(3)) return false
    }
    return true
  })
}

beforeEach(() => {
  resetRateLimits()
  rows = []
  posts = []
  process.env.SUPABASE_URL = 'https://demo.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test'
  process.env.SITE_URL = 'https://thepowergenie.theroyeffect.com'
  delete process.env.PARTNER_WELCOME_EMAIL
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    assert.equal(url.pathname, '/rest/v1/hub_partners')
    if ((init?.method || 'GET') === 'POST') {
      const row = JSON.parse(String(init?.body)) as Row
      posts.push(row)
      const clash = rows.find(existing => existing.slug === row.slug || existing.email === row.email || (row.promo_code && existing.promo_code === row.promo_code))
      if (clash) return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "hub_partners_slug_key"' }), { status: 409 })
      rows.push({ status: 'active', id: `p-${rows.length + 1}`, dashboard_key_version: 1, ...row })
      return new Response(null, { status: 201 })
    }
    return Response.json(filterRows(url))
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
})

function signup(body: Row): Request {
  return new Request('https://thepowergenie.theroyeffect.com/api/partner', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://thepowergenie.theroyeffect.com', 'x-forwarded-for': '203.0.113.9' },
    body: JSON.stringify(body),
  })
}

test('creates a partner and returns the link and QR code', async () => {
  const response = await handlePartnerSignup(signup({ displayName: 'Jaylen Carter', kind: 'model', businessName: 'Carter Media', promoCode: 'JAYLEN25', email: 'jay@example.com', phone: '7135550100' }))
  assert.equal(response.status, 200)
  const data = await response.json() as { partner: { slug: string; businessName: string | null; promoCode: string | null; link: string; qrUrl: string; existing: boolean }; emailed: boolean }
  assert.equal(data.partner.slug, 'jaylen25')
  assert.equal(data.partner.businessName, 'Carter Media')
  assert.equal(data.partner.promoCode, 'JAYLEN25')
  assert.equal(data.partner.link, 'https://thepowergenie.theroyeffect.com/p/jaylen25')
  assert.match(data.partner.qrUrl, /^https:\/\/api\.qrserver\.com\//)
  assert.equal(data.partner.existing, false)
  assert.match((data.partner as { dashboardUrl?: string }).dashboardUrl || '', /^https:\/\/thepowergenie\.theroyeffect\.com\/partners\/portal#key=p-1\./)
  assert.equal(data.emailed, false)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].promo_code, 'JAYLEN25')
  assert.equal(posts[0].business_name, 'Carter Media')
})

test('a second business with the same name gets the next free slug', async () => {
  rows.push({ slug: 'sol-cafe', display_name: 'Sol Cafe', email: 'a@example.com', status: 'active' })
  const response = await handlePartnerSignup(signup({ displayName: 'Sol Café', kind: 'business', email: 'b@example.com', phone: '7135550101' }))
  const data = await response.json() as { partner: { slug: string } }
  assert.equal(data.partner.slug, 'sol-cafe-2')
})

test('the same email gets its existing link back instead of a second one', async () => {
  rows.push({ slug: 'jaylen25', display_name: 'Jaylen Carter', email: 'jay@example.com', status: 'active' })
  const response = await handlePartnerSignup(signup({ displayName: 'Jaylen', email: 'JAY@example.com', phone: '7135550100' }))
  const data = await response.json() as { partner: { slug: string; existing: boolean } }
  assert.equal(data.partner.slug, 'jaylen25')
  assert.equal(data.partner.existing, true)
  assert.equal((data.partner as { dashboardUrl?: string }).dashboardUrl, undefined)
  assert.equal(posts.length, 0)
})

test('a taken promo code asks for another one', async () => {
  rows.push({ slug: 'solar1', display_name: 'Someone', email: 'a@example.com', status: 'active' })
  await assert.rejects(
    handlePartnerSignup(signup({ displayName: 'Jaylen', promoCode: 'SOLAR1', email: 'b@example.com', phone: '7135550100' })),
    (error: Error & { status?: number }) => error.status === 409 && /promo code/.test(error.message),
  )
})

test('the honeypot saves nothing', async () => {
  const response = await handlePartnerSignup(signup({ displayName: 'Bot', email: 'bot@example.com', phone: '7135550100', pg_leave_blank: 'x' }))
  assert.equal(response.status, 200)
  assert.equal(posts.length, 0)
})

test('the public lookup returns only what the page shows, never email or phone', async () => {
  rows.push({ slug: 'jaylen25', display_name: 'Jaylen Carter', business_name: 'Carter Media', promo_code: 'JAYLEN25', email: 'jay@example.com', phone: '7135550100', status: 'active' })
  const url = new URL('https://thepowergenie.theroyeffect.com/api/assistant?route=partner&slug=jaylen25')
  const response = await handlePartnerLookup(new Request(url), url)
  assert.deepEqual(await response.json(), { slug: 'jaylen25', displayName: 'Jaylen Carter', businessName: 'Carter Media', promoCode: 'JAYLEN25' })
  const missing = new URL('https://thepowergenie.theroyeffect.com/api/partner?slug=nobody')
  await assert.rejects(handlePartnerLookup(new Request(missing), missing), (error: Error & { status?: number }) => error.status === 404)
})
