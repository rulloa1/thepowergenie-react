import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { saveBillIntake } from '../server/billIntake'
import { HttpError } from '../server/http'
import { sealReceipt } from '../server/receipt'

/**
 * /bill intake: ESI ID + account number + file, matched to an existing
 * customer. These tests stub Supabase at fetch() so no project is contacted.
 */

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const UPLOAD_ID = '11111111-1111-4111-8111-111111111111'
const ESIID = '100890123456789012'

type Call = { url: string; method: string; body?: string }

const originalFetch = globalThis.fetch
const originalEnv = { ...process.env }

function receiptFor(name = 'bill.png', mimeType = 'image/png'): string {
  return sealReceipt({
    uploadId: UPLOAD_ID,
    path: `pending/${UPLOAD_ID}/${name}`,
    fileName: name,
    mimeType,
    exp: Date.now() + 60 * 60 * 1000,
  })
}

function stubSupabase(customers: Array<{ id: string }>, lookupStatus = 200): Call[] {
  const calls: Call[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method || 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? init.body : undefined
    calls.push({ url, method, body })

    if (method === 'GET' && url.includes('/storage/v1/object/powergenie/')) {
      return new Response(png, { status: 200 })
    }
    if (url.includes('/storage/v1/object/move')) {
      return Response.json({}, { status: 200 })
    }
    if (method === 'DELETE' && url.includes('/storage/v1/object/powergenie')) {
      return Response.json({}, { status: 200 })
    }
    if (url.includes('/rest/v1/powergenie_customers')) {
      if (method === 'PATCH') return new Response(null, { status: 204 })
      if (lookupStatus !== 200) return Response.json({}, { status: lookupStatus })
      return Response.json(customers, { status: 200 })
    }
    if (url.includes('/rest/v1/powergenie_files')) return Response.json({}, { status: 201 })
    if (url.includes('/rest/v1/powergenie_activity')) return Response.json({}, { status: 201 })
    throw new Error(`unexpected fetch: ${method} ${url}`)
  }) as typeof fetch
  return calls
}

beforeEach(() => {
  process.env.SUPABASE_URL = 'https://test.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_key'
})

afterEach(() => {
  globalThis.fetch = originalFetch
  process.env = { ...originalEnv }
})

const validBody = () => ({ esiid: ESIID, accountNumber: '987654321', receipt: receiptFor() })

test('rejects an ESI ID that is not 17 to 22 digits', async () => {
  const calls = stubSupabase([])
  await assert.rejects(
    () => saveBillIntake({ ...validBody(), esiid: '1008 9012 345' }),
    (error: unknown) => error instanceof HttpError && error.status === 400 && /ESI ID/.test(error.message),
  )
  assert.equal(calls.length, 0, 'nothing is read before the ESI ID validates')
})

test('requires the account number printed on the bill', async () => {
  const calls = stubSupabase([])
  await assert.rejects(
    () => saveBillIntake({ ...validBody(), accountNumber: '  ' }),
    (error: unknown) => error instanceof HttpError && error.status === 400 && /account number/i.test(error.message),
  )
  assert.equal(calls.length, 0)
})

test('requires an attached bill', async () => {
  const calls = stubSupabase([])
  await assert.rejects(
    () => saveBillIntake({ esiid: ESIID, accountNumber: '987654321' }),
    (error: unknown) => error instanceof HttpError && error.status === 400 && /Attach/.test(error.message),
  )
  assert.equal(calls.length, 0)
})

test('a filled honeypot answers quietly and touches nothing', async () => {
  const calls = stubSupabase([{ id: 'customer-1' }])
  assert.equal(await saveBillIntake({ ...validBody(), pg_leave_blank: 'https://spam.example' }), 'honeypot')
  assert.equal(calls.length, 0)
})

test('an ESI ID with no customer is refused and the upload is discarded', async () => {
  const calls = stubSupabase([])
  await assert.rejects(
    () => saveBillIntake(validBody()),
    (error: unknown) => error instanceof HttpError && error.status === 404 && /510-241-7007/.test(error.message),
  )
  assert.ok(
    calls.some((call) => call.method === 'DELETE' && call.url.includes('/storage/v1/object/powergenie')),
    'the pending upload is deleted',
  )
  assert.equal(calls.some((call) => call.url.includes('/rest/v1/powergenie_files')), false, 'no file row is written')
  assert.equal(calls.some((call) => call.method === 'POST' && call.url.includes('powergenie_customers')), false, 'no customer is created')
})

test('a failed customer lookup is an error, not a silent success', async () => {
  stubSupabase([], 500)
  await assert.rejects(
    () => saveBillIntake(validBody()),
    (error: unknown) => error instanceof HttpError && error.status === 502,
  )
})

test('attaches the bill, account number, and note to the matched customer', async () => {
  const calls = stubSupabase([{ id: 'customer-1' }])
  assert.equal(await saveBillIntake(validBody(), new Date('2026-12-01T12:00:00Z')), 'sent')

  const lookup = calls.find((call) => call.method === 'GET' && call.url.includes('/rest/v1/powergenie_customers'))
  assert.ok(lookup, 'the customer lookup happens')
  assert.match(lookup.url, new RegExp(`esiid=eq\\.${ESIID}`))

  const move = calls.find((call) => call.url.includes('/storage/v1/object/move'))
  assert.ok(move?.body)
  const moved = JSON.parse(move.body) as { bucketId: string; sourceKey: string; destinationKey: string }
  assert.equal(moved.bucketId, 'powergenie')
  assert.equal(moved.sourceKey, `pending/${UPLOAD_ID}/bill.png`)
  assert.match(moved.destinationKey, /^customers\/customer-1\/light_bill\/[0-9a-f-]{36}-bill\.png$/)

  const fileRow = calls.find((call) => call.url.includes('/rest/v1/powergenie_files'))
  assert.ok(fileRow?.body)
  const file = JSON.parse(fileRow.body) as Record<string, unknown>
  assert.equal(file.customer_id, 'customer-1')
  assert.equal(file.category, 'light_bill')
  assert.equal(file.uploader_name, 'Shared bill link')
  assert.equal(file.mime_type, 'image/png')
  assert.equal(file.size_bytes, png.length)
  assert.equal(file.storage_path, moved.destinationKey)

  const patch = calls.find((call) => call.method === 'PATCH' && call.url.includes('/rest/v1/powergenie_customers'))
  assert.ok(patch?.body)
  assert.equal((JSON.parse(patch.body) as Record<string, unknown>).account_number, '987654321')

  const activity = calls.find((call) => call.url.includes('/rest/v1/powergenie_activity'))
  assert.ok(activity?.body)
  const note = JSON.parse(activity.body) as Record<string, unknown>
  assert.equal(note.customer_id, 'customer-1')
  assert.equal(note.type, 'bill_upload')
  assert.match(String(note.message), /987654321/)
})
