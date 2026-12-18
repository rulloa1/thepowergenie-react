import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { saveBillIntake } from '../server/billIntake'
import { sealReceipt } from '../server/receipt'
import { handleApi } from '../server/routes'
import { resetRateLimits } from '../server/rate-limit'

/**
 * Fixes from the codebase review: fixed visit-alert labels, /bill not overwriting
 * a stored account number, delete-lead removing Storage objects, and large hub
 * bills read through a signed upload receipt. Every outside call is stubbed at fetch().
 */

const BASE = 'http://127.0.0.1:54321'
const ORIGIN = 'http://127.0.0.1:3000'
const USER_ID = '22222222-2222-4222-8222-222222222222'
const UPLOAD_ID = '11111111-1111-4111-8111-111111111111'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

type Call = { method: string; url: URL; body: string | null }
type Handler = (call: Call) => Response | undefined

const originalFetch = globalThis.fetch
const originalEnv = { ...process.env }
let calls: Call[] = []
let handler: Handler = () => undefined

function stub(next: Handler) {
  handler = next
}

beforeEach(() => {
  calls = []
  handler = () => undefined
  resetRateLimits()
  process.env.SUPABASE_URL = BASE
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_only'
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const call = { method: (init.method || 'GET').toUpperCase(), url, body: typeof init.body === 'string' ? init.body : null }
    calls.push(call)
    return handler(call) ?? Response.json({ error: 'unexpected call' }, { status: 404 })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
  process.env = { ...originalEnv }
  resetRateLimits()
})

function alertsOn() {
  process.env.RESEND_API_KEY = 're_test_key'
  process.env.NOTIFY_FROM = 'alerts@thepowergenie.com'
  process.env.NOTIFY_EMAIL_TO = 'horace@example.com'
  process.env.TWILIO_ACCOUNT_SID = 'ACtest'
  process.env.TWILIO_AUTH_TOKEN = 'token'
  process.env.TWILIO_FROM = '+15105550000'
  process.env.NOTIFY_SMS_TO = '+15105550100'
}

const alertCalls = () => calls.filter(c => c.url.hostname === 'api.twilio.com' || c.url.hostname === 'api.resend.com')

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.90', ...headers },
    body: JSON.stringify(body),
  })
}

// --- /api/visit ----------------------------------------------------------------

test('visit: a page label the site does not send is refused and nobody is texted', async () => {
  alertsOn()
  stub(() => Response.json({}, { status: 200 }))
  const response = await handleApi(post('/api/visit', { page: '/book. URGENT: verify payroll at evil.example' }))
  assert.equal(response.status, 400)
  assert.equal(alertCalls().length, 0)
})

test('visit: a known page label still alerts the team with that fixed text', async () => {
  alertsOn()
  stub(() => Response.json({}, { status: 200 }))
  const response = await handleApi(post('/api/visit', { page: 'Assistant Intake (Bill Upload)' }))
  assert.equal(response.status, 200)
  const sms = alertCalls().find(c => c.url.hostname === 'api.twilio.com')
  assert.ok(sms, 'an SMS was sent')
  assert.match(new URLSearchParams(sms.body || '').get('Body') || '', /Assistant Intake \(Bill Upload\)/)
})

// --- /bill intake ---------------------------------------------------------------

function receipt(): string {
  return sealReceipt({ uploadId: UPLOAD_ID, path: `pending/${UPLOAD_ID}/bill.png`, fileName: 'bill.png', mimeType: 'image/png', exp: Date.now() + 3_600_000 })
}

function billIntakeStub(account: string | null) {
  stub(({ method, url }) => {
    if (url.hostname === 'api.twilio.com' || url.hostname === 'api.resend.com') return Response.json({}, { status: 200 })
    if (method === 'GET' && url.pathname.startsWith('/storage/v1/object/powergenie/')) return new Response(png, { status: 200 })
    if (url.pathname === '/storage/v1/object/move') return Response.json({}, { status: 200 })
    if (url.pathname === '/rest/v1/powergenie_customers') {
      if (method === 'PATCH') return new Response(null, { status: 204 })
      return Response.json([{ id: 'customer-1', customer_name: 'Dana Ruiz', account_number: account }])
    }
    if (url.pathname === '/rest/v1/powergenie_files' || url.pathname === '/rest/v1/powergenie_activity') return new Response(null, { status: 201 })
    return undefined
  })
}

test('bill intake: a stored account number is never overwritten from the public link', async () => {
  alertsOn()
  billIntakeStub('555000111')
  assert.equal(await saveBillIntake({ esiid: '100890123456789012', accountNumber: 'XXX', receipt: receipt() }), 'sent')
  assert.equal(calls.some(c => c.method === 'PATCH' && c.url.pathname === '/rest/v1/powergenie_customers'), false)
  const activity = calls.find(c => c.url.pathname === '/rest/v1/powergenie_activity')
  assert.match(activity?.body || '', /XXX \(does not match the 555000111 on file\)/)
  const sms = alertCalls().find(c => c.url.hostname === 'api.twilio.com')
  assert.match(new URLSearchParams(sms?.body || '').get('Body') || '', /does not match the one on file/)
})

test('bill intake: an empty account number on file is filled in', async () => {
  billIntakeStub(null)
  await saveBillIntake({ esiid: '100890123456789012', accountNumber: '987654321', receipt: receipt() })
  const patch = calls.find(c => c.method === 'PATCH' && c.url.pathname === '/rest/v1/powergenie_customers')
  assert.ok(patch, 'the customer row is patched')
  assert.equal(JSON.parse(patch.body || '{}').account_number, '987654321')
})

// --- signed-in member helpers ---------------------------------------------------

function memberRoutes(call: Call): Response | undefined {
  if (call.url.pathname === '/auth/v1/user') return Response.json({ id: USER_ID })
  if (call.url.pathname === '/rest/v1/hub_profiles') {
    return Response.json({ id: USER_ID, email: 'owner@example.com', role: 'owner', full_name: 'Owner' })
  }
  return undefined
}

const memberHeaders = { authorization: 'Bearer member-session' }

// --- delete-lead ----------------------------------------------------------------

function deleteLeadStub(storageStatus: number) {
  stub((call) => {
    const member = memberRoutes(call)
    if (member) return member
    const { method, url } = call
    if (url.pathname === '/rest/v1/hub_appointments' && method === 'GET') return Response.json([])
    if (url.pathname === '/rest/v1/powergenie_customers' && method === 'GET') return Response.json([{ id: 'lead-1' }])
    if (url.pathname === '/rest/v1/powergenie_files' && method === 'GET') {
      return Response.json([{ storage_path: 'customers/lead-1/light_bill/a-bill.pdf' }, { storage_path: 'customers/lead-1/light_bill/b-bill.png' }])
    }
    if (url.pathname === '/storage/v1/object/powergenie' && method === 'DELETE') return Response.json([], { status: storageStatus })
    if (method === 'DELETE' && url.pathname.startsWith('/rest/v1/')) return new Response(null, { status: 204 })
    return undefined
  })
}

test('delete-lead: the stored bill files are deleted before their rows', async () => {
  deleteLeadStub(200)
  const response = await handleApi(post('/api/assistant?route=workflow&action=delete-lead', { leadId: 'lead-1' }, memberHeaders))
  assert.equal(response.status, 200)
  const storage = calls.findIndex(c => c.method === 'DELETE' && c.url.pathname === '/storage/v1/object/powergenie')
  assert.ok(storage >= 0, 'Storage delete was called')
  assert.deepEqual(JSON.parse(calls[storage].body || '{}').prefixes, [
    'customers/lead-1/light_bill/a-bill.pdf',
    'customers/lead-1/light_bill/b-bill.png',
  ])
  const firstRowDelete = calls.findIndex(c => c.method === 'DELETE' && c.url.pathname.startsWith('/rest/v1/'))
  assert.ok(firstRowDelete > storage, 'rows are deleted only after the files')
  assert.ok(calls.some(c => c.method === 'DELETE' && c.url.pathname === '/rest/v1/powergenie_customers'))
})

test('delete-lead: a Storage failure stops before any row is deleted', async () => {
  deleteLeadStub(500)
  const response = await handleApi(post('/api/assistant?route=workflow&action=delete-lead', { leadId: 'lead-1' }, memberHeaders))
  assert.equal(response.status, 502)
  assert.equal(calls.some(c => c.method === 'DELETE' && c.url.pathname.startsWith('/rest/v1/')), false)
})

// --- hub bill by receipt --------------------------------------------------------

test('hub-bill: a signed upload receipt is read and the pending copy is removed', async () => {
  process.env.ASSISTANT_MOCK_AI = '1'
  stub((call) => {
    const member = memberRoutes(call)
    if (member) return member
    if (call.method === 'GET' && call.url.pathname === `/storage/v1/object/powergenie/pending/${UPLOAD_ID}/bill.png`) return new Response(png, { status: 200 })
    if (call.method === 'DELETE' && call.url.pathname === '/storage/v1/object/powergenie') return Response.json([])
    return undefined
  })
  const response = await handleApi(post('/api/assistant?route=hub-bill', { receipt: receipt() }, memberHeaders))
  assert.equal(response.status, 200)
  const payload = await response.json() as { fields?: { accountNumber?: string } }
  assert.equal(payload.fields?.accountNumber, '100200300')
  const removed = calls.find(c => c.method === 'DELETE' && c.url.pathname === '/storage/v1/object/powergenie')
  assert.deepEqual(JSON.parse(removed?.body || '{}').prefixes, [`pending/${UPLOAD_ID}/bill.png`])
})

test('hub-bill: a forged receipt is refused without touching Storage', async () => {
  stub(memberRoutes)
  const response = await handleApi(post('/api/assistant?route=hub-bill', { receipt: 'e30.bad-signature' }, memberHeaders))
  assert.equal(response.status, 400)
  assert.equal(calls.some(c => c.url.pathname.startsWith('/storage/')), false)
})
