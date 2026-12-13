import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePartnerSignup, partnerLink, partnerQr } from '../server/partners'

const good = () => ({
  displayName: 'Jalen Smith',
  kind: 'spokesperson',
  businessName: '  Roy   Effect Media ',
  promoCode: 'jalen 10!',
  email: ' Jalen@Example.COM ',
  phone: '832-555-0199',
})

test('accepts a partner sign-up and cleans each field', () => {
  const partner = parsePartnerSignup(good())
  assert.equal(partner.displayName, 'Jalen Smith')
  assert.equal(partner.ref, 'jalen-smith')
  assert.equal(partner.businessName, 'Roy Effect Media')
  // Letters and numbers only, upper case.
  assert.equal(partner.promoCode, 'JALEN10')
  assert.equal(partner.email, 'jalen@example.com')
  assert.equal(partner.kind, 'spokesperson')
})

test('a handle becomes the slug, including at-signs and accents', () => {
  assert.equal(parsePartnerSignup({ ...good(), displayName: '@jalensolar' }).ref, 'jalensolar')
  assert.equal(parsePartnerSignup({ ...good(), displayName: 'Rory & Co.' }).ref, 'rory-and-co')
  assert.equal(parsePartnerSignup({ ...good(), displayName: 'José Núñez' }).ref, 'jose-nunez')
  // A name with no slug letters falls back to the promo code.
  assert.equal(parsePartnerSignup({ ...good(), displayName: '###', promoCode: 'JALEN10' }).ref, 'jalen10')
})

test('an unknown kind falls back to spokesperson, and a known one is kept', () => {
  assert.equal(parsePartnerSignup({ ...good(), kind: 'astronaut' }).kind, 'spokesperson')
  assert.equal(parsePartnerSignup({ ...good(), kind: 'model' }).kind, 'model')
  assert.equal(parsePartnerSignup({ ...good(), kind: 'business' }).kind, 'business')
  assert.equal(parsePartnerSignup({ ...good(), kind: 'creator' }).kind, 'creator')
  assert.equal(parsePartnerSignup({ ...good(), kind: undefined }).kind, 'spokesperson')
  assert.equal(parsePartnerSignup(good()).businessName, 'Roy Effect Media')
})

test('a business name is optional and phone digits may carry a country code', () => {
  const partner = parsePartnerSignup({ ...good(), businessName: '', phone: '+1 (832) 555-0199' })
  assert.equal(partner.businessName, null)
  assert.equal(partner.phone, '+1 (832) 555-0199')
})

test('rejects a missing or short name', () => {
  assert.throws(() => parsePartnerSignup({ ...good(), displayName: '' }), /name or handle/i)
  assert.throws(() => parsePartnerSignup({ ...good(), displayName: 'J' }), /name or handle/i)
  assert.throws(() => parsePartnerSignup({ ...good(), displayName: 42 }), /name or handle/i)
})

test('rejects a missing or unusable promo code', () => {
  assert.throws(() => parsePartnerSignup({ ...good(), promoCode: '' }), /promo code/i)
  assert.throws(() => parsePartnerSignup({ ...good(), promoCode: 'X' }), /promo code/i)
  assert.throws(() => parsePartnerSignup({ ...good(), promoCode: '!!!' }), /promo code/i)
})

test('rejects a bad email and a short phone number', () => {
  assert.throws(() => parsePartnerSignup({ ...good(), email: 'not-an-email' }), /email/i)
  assert.throws(() => parsePartnerSignup({ ...good(), email: '' }), /email/i)
  assert.throws(() => parsePartnerSignup({ ...good(), phone: '555-0199' }), /phone/i)
  assert.throws(() => parsePartnerSignup({ ...good(), phone: '' }), /phone/i)
})

test('rejects a bot that fills the hidden field, and a body that is not an object', () => {
  assert.throws(() => parsePartnerSignup({ ...good(), pg_leave_blank: 'http://spam.example' }), /try that again/i)
  assert.throws(() => parsePartnerSignup('Jalen'), /Invalid request/i)
  assert.throws(() => parsePartnerSignup(null), /Invalid request/i)
})

test('builds the /p/<slug> link and the QR image from the site origin', () => {
  const previous = process.env.SITE_URL
  process.env.SITE_URL = 'https://genie.example.test/'
  try {
    const link = partnerLink('jalen-smith')
    assert.equal(link, 'https://genie.example.test/p/jalen-smith')
    const qr = partnerQr(link)
    assert.match(qr, /^https:\/\/api\.qrserver\.com\/v1\/create-qr-code\/\?/)
    assert.ok(qr.includes(`data=${encodeURIComponent(link)}`))
  } finally {
    if (previous === undefined) delete process.env.SITE_URL
    else process.env.SITE_URL = previous
  }
})
