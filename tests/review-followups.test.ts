import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { inviteDashboardMember } from '../server/admin-invite'
import { saveLead } from '../server/lead'
import { handleSequenceStart } from '../server/sequence'
import { listSlots } from '../server/slots'
import { loadSlotRules } from '../server/slot-rules'
import { HttpError } from '../server/http'

type Handler = (url: URL, init: RequestInit) => Response | undefined
type Call = { method: string; path: string; body: unknown }

const BASE = 'http://supa.test'
const originalFetch = globalThis.fetch
const originalEnv = { ...process.env }
let handler: Handler = () => undefined
let calls: Call[] = []

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

before(() => {
  for (const name of Object.keys(process.env)) {
    if (/^(GOOGLE|RESEND|TWILIO|NOTIFY)/.test(name)) delete process.env[name]
  }
  process.env.SUPABASE_URL = BASE
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_only'
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const raw = typeof init.body === 'string' ? init.body : null
    calls.push({ method: init.method || 'GET', path: `${url.pathname}${url.search}`, body: raw ? JSON.parse(raw) : null })
    return handler(url, init) ?? jsonResponse(404, { error: 'unexpected call', path: url.pathname })
  }) as typeof fetch
})

after(() => {
  globalThis.fetch = originalFetch
  process.env = { ...originalEnv }
})

beforeEach(() => {
  calls = []
  handler = () => undefined
})

// --- admin invite -----------------------------------------------------------

function inviteHandler(createStatus: number, createBody: unknown): Handler {
  return (url) => {
    if (url.pathname === '/rest/v1/hub_allowlist') return new Response(null, { status: 201 })
    if (url.pathname === '/auth/v1/admin/users') return jsonResponse(createStatus, createBody)
    return undefined
  }
}

test('invite: a weak-password 422 fails instead of claiming the user exists', async () => {
  handler = inviteHandler(422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 6 characters.' })
  const result = await inviteDashboardMember({ email: 'new@example.com', name: 'New Person', temporaryPassword: 'abc' })
  assert.equal(result.ok, false)
  assert.match(result.message, /Could not create the dashboard login/)
})

test('invite: an email_exists 422 keeps the existing password', async () => {
  handler = inviteHandler(422, { code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' })
  const result = await inviteDashboardMember({ email: 'old@example.com', name: 'Old Person' })
  assert.equal(result.ok, true)
})

test('invite: an older GoTrue "already registered" message still counts as existing', async () => {
  handler = inviteHandler(422, { code: 422, msg: 'A user with this email address has already been registered' })
  const result = await inviteDashboardMember({ email: 'old@example.com', name: 'Old Person' })
  assert.equal(result.ok, true)
})

// --- website booking --------------------------------------------------------

const rules = loadSlotRules({})
const now = new Date('2026-10-22T15:00:00.000Z')
const slot = listSlots(rules, now, new Set()).find(item => item.start === '2026-10-23T09:00:00-05:00')
if (!slot) throw new Error('expected a Friday slot')

function leadBody() {
  return {
    clientRequestId: '44444444-4444-4444-8444-444444444444',
    consent: true,
    name: 'Pat Example',
    phone: '713-555-0100',
    email: 'pat@example.com',
    serviceAddress: '100 Main St, Spring, TX',
    utility: 'CenterPoint',
    slotStart: slot!.start,
  }
}

type LeadDb = {
  customerInsert: number
  appointmentInsert: number
  customerById: Response | (() => Response)
}

function leadHandler(db: LeadDb): Handler {
  return (url, init) => {
    const method = init.method || 'GET'
    const table = url.pathname.replace('/rest/v1/', '')
    if (table === 'powergenie_customers' && method === 'GET') {
      if (url.searchParams.get('id')) return typeof db.customerById === 'function' ? db.customerById() : db.customerById
      return jsonResponse(200, [])
    }
    if (table === 'hub_appointments' && method === 'GET') return jsonResponse(200, [])
    if (table === 'powergenie_customers' && method === 'POST') {
      return db.customerInsert === 409 ? jsonResponse(409, { code: '23505' }) : new Response(null, { status: db.customerInsert })
    }
    if (table === 'powergenie_customers' && method === 'DELETE') return new Response(null, { status: 204 })
    if (table === 'hub_appointments' && method === 'POST') {
      return db.appointmentInsert === 409
        ? jsonResponse(409, { code: '23P01', message: 'conflicting key value violates exclusion constraint' })
        : new Response(null, { status: db.appointmentInsert })
    }
    if ((table === 'powergenie_files' || table === 'powergenie_activity') && method === 'POST') return new Response(null, { status: 201 })
    if (table === 'hub_sequences' && method === 'PATCH') return new Response(null, { status: 204 })
    return undefined
  }
}

async function expectHttpError(promise: Promise<unknown>, status: number): Promise<void> {
  await assert.rejects(promise, (error: unknown) => error instanceof HttpError && error.status === status)
}

test('booking: an appointment taken since the busy check undoes the consult and returns 409', async () => {
  handler = leadHandler({ customerInsert: 201, appointmentInsert: 409, customerById: jsonResponse(200, []) })
  await expectHttpError(saveLead(leadBody(), now), 409)
  const deleted = calls.find(call => call.method === 'DELETE' && call.path.startsWith('/rest/v1/powergenie_customers'))
  assert.ok(deleted, 'the consult row is removed')
  assert.match(deleted.path, /id=eq\.44444444-4444-4444-8444-444444444444/)
  assert.equal(calls.some(call => call.method === 'POST' && call.path === '/rest/v1/powergenie_activity'), false)
})

test('booking: a slot-index 409 for someone else is reported as taken', async () => {
  handler = leadHandler({ customerInsert: 409, appointmentInsert: 201, customerById: jsonResponse(200, []) })
  await expectHttpError(saveLead(leadBody(), now), 409)
})

test('booking: a retry of a saved request is confirmed, not reported as taken', async () => {
  handler = leadHandler({
    customerInsert: 409,
    appointmentInsert: 201,
    customerById: jsonResponse(200, [{ appointment_date: slot!.start }]),
  })
  const confirmation = await saveLead(leadBody(), now)
  assert.notEqual(confirmation, 'honeypot')
})

test('booking: a failed read while checking a retry is a 502, not "taken"', async () => {
  handler = leadHandler({ customerInsert: 409, appointmentInsert: 201, customerById: () => jsonResponse(503, {}) })
  await expectHttpError(saveLead(leadBody(), now), 502)
})

// --- sequence start ---------------------------------------------------------

const memberId = '55555555-5555-4555-8555-555555555555'
const leadId = '66666666-6666-4666-8666-666666666666'

function sequenceHandler(insert: Response): Handler {
  return (url, init) => {
    const method = init.method || 'GET'
    if (url.pathname === '/auth/v1/user') return jsonResponse(200, { id: memberId })
    if (url.pathname === '/rest/v1/hub_profiles') return jsonResponse(200, { id: memberId, email: 'a@example.com', role: 'admin', full_name: 'A' })
    if (url.pathname === '/rest/v1/hub_sequences' && method === 'GET') return jsonResponse(200, [])
    if (url.pathname === '/rest/v1/hub_sequence_templates') return jsonResponse(200, [{ delay_hours: 1 }])
    if (url.pathname === '/rest/v1/hub_sequences' && method === 'POST') return insert
    return undefined
  }
}

function startRequest(): Request {
  return new Request('http://127.0.0.1/api/sequence/start', {
    method: 'POST',
    headers: { authorization: 'Bearer member-token', 'content-type': 'application/json' },
    body: JSON.stringify({ leadId }),
  })
}

test('sequence: a unique violation reports already_exists', async () => {
  handler = sequenceHandler(jsonResponse(409, { code: '23505' }))
  const response = await handleSequenceStart(startRequest())
  assert.deepEqual(await response.json(), { ok: false, reason: 'already_exists' })
})

test('sequence: a deleted lead (foreign-key 409) is a 404, not already_exists', async () => {
  handler = sequenceHandler(jsonResponse(409, { code: '23503' }))
  await expectHttpError(handleSequenceStart(startRequest()), 404)
})
