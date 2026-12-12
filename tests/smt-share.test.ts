import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleSmtShare, hashShareToken, shareStatus } from '../server/smt/share.js'
import { resetRateLimits } from '../server/rate-limit.js'

const ESI = '10089010238148892'

function post(body: Record<string, unknown>, ip = '203.0.113.10'): Request {
  return new Request('https://site.test/api/assistant?route=smt-share', {
    method: 'POST',
    headers: { origin: 'https://site.test', 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
}

function get(token: string): Request {
  return new Request(`https://site.test/api/assistant?route=smt-share&token=${token}`, {
    headers: { 'x-forwarded-for': '203.0.113.20' },
  })
}

function setSmtEnv() {
  process.env.SUPABASE_URL = 'https://smt-share.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test'
  process.env.SITE_URL = 'https://site.test'
  process.env.SMT_USERNAME = 'pg_user'
  process.env.SMT_PASSWORD = 'pg_secret_password'
  process.env.SMT_REQUESTOR_ID = 'PGREQ'
  process.env.SMT_DUNS = '123456789'
  process.env.SMT_API_TOKEN = 'smt-bearer-secret'
  process.env.SMT_API_BASE = 'https://smt.example.test'
}

test('maps stored SMT status to what the homeowner sees', () => {
  assert.equal(shareStatus('pending_setup'), 'waiting')
  assert.equal(shareStatus('requested'), 'check_email')
  assert.equal(shareStatus('approved'), 'approved')
  assert.equal(shareStatus('expired'), 'expired')
  assert.equal(shareStatus('failed'), 'failed')
  assert.match(hashShareToken('abc'), /^[0-9a-f]{64}$/)
})

test('homeowner usage sharing: request, approve, then 12 months of usage', async t => {
  const fetchBefore = globalThis.fetch
  const envBefore = { ...process.env }
  resetRateLimits()

  try {
    await t.test('rejects a request without consent before touching the network', async () => {
      let calls = 0
      globalThis.fetch = async () => { calls++; throw new Error('unexpected network') }
      const req = post({ esiId: ESI, meterNumber: '123456789LG', email: 'home@example.com', consent: false })
      await assert.rejects(handleSmtShare(req, new URL(req.url)), /agree to share/)
      assert.equal(calls, 0)
    })

    await t.test('rejects a bad ESI ID', async () => {
      globalThis.fetch = async () => { throw new Error('unexpected network') }
      const req = post({ esiId: '12345', meterNumber: '1', email: 'home@example.com', consent: true }, '203.0.113.11')
      await assert.rejects(handleSmtShare(req, new URL(req.url)), /17 to 22 digits/)
    })

    setSmtEnv()
    const row: Record<string, unknown> = {}
    const patches: Array<Record<string, unknown>> = []
    const upserts: Array<Record<string, unknown>> = []
    const sent: { agreement: Record<string, unknown> | null } = { agreement: null }
    let agreementStatus = 'PEN'
    let token = ''

    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      const method = init?.method || 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null
      if (url.origin === 'https://smt.example.test') {
        if (url.pathname === '/NewAgreement/') {
          sent.agreement = body as Record<string, unknown>
          return Response.json({ trans_id: 'x', agreementNumber: 4242, statusCode: 'ACK' })
        }
        if (url.pathname === '/myagreements/') {
          return Response.json({ agreementStatusList: [{ agreementNumber: 4242, status: agreementStatus }] })
        }
        if (url.pathname === '/monthlybillingInformation/') {
          const billingData = Array.from({ length: 12 }, (_, idx) => {
            const month = String(idx + 1).padStart(2, '0')
            return { startDate: `${month}/01/2026`, endDate: `${month}/28/2026`, actualkWh: 1000 + idx }
          })
          return Response.json({ billingData })
        }
      }
      if (url.pathname === '/rest/v1/smt_authorizations') {
        if (method === 'POST') {
          Object.assign(row, body as Record<string, unknown>)
          return Response.json([{ ...row, smt_agreement_number: null, last_checked_at: null, sync_note: null }], { status: 201 })
        }
        if (method === 'PATCH') {
          patches.push(body as Record<string, unknown>)
          Object.assign(row, body as Record<string, unknown>)
          return new Response(null, { status: 204 })
        }
        if (method === 'GET') {
          const wanted = url.searchParams.get('status_token_hash')
          if (wanted !== `eq.${row.status_token_hash}`) return Response.json([])
          return Response.json([{ ...row }])
        }
      }
      if (url.pathname === '/rest/v1/smt_usage_monthly') {
        if (method === 'POST') {
          upserts.push(body as Record<string, unknown>)
          return new Response(null, { status: 201 })
        }
        return Response.json([])
      }
      throw new Error(`Unexpected fetch: ${method} ${url.href}`)
    }

    await t.test('saves consent, sends the SMT agreement, and returns a private link', async () => {
      const req = post({ esiId: ESI, meterNumber: '123456789LG', email: 'Home@Example.com', consent: true }, '203.0.113.12')
      const res = await handleSmtShare(req, new URL(req.url))
      assert.equal(res.status, 200)
      const data = await res.json() as Record<string, unknown>
      assert.equal(data.status, 'check_email')
      assert.equal(data.esiLast4, '8892')
      assert.equal(typeof data.token, 'string')
      token = data.token as string
      assert.match(token, /^[A-Za-z0-9_-]{32}$/)
      assert.equal(JSON.stringify(data).includes('home@example.com'), false)

      assert.equal(row.source, 'homeowner')
      assert.equal(row.status_token_hash, hashShareToken(token))
      assert.equal(JSON.stringify(row).includes(token), false)
      assert.equal(row.customer_email, 'home@example.com')

      const agreement = sent.agreement ?? {}
      assert.equal(agreement.retailCustomerEmail, 'home@example.com')
      assert.deepEqual(agreement.customerMeterList, [{ ESIID: ESI, meterNumber: '123456789LG' }])
      assert.equal(row.status, 'requested')
      assert.equal(row.smt_agreement_number, '4242')
    })

    await t.test('still waiting while SMT shows the agreement as pending', async () => {
      row.last_checked_at = null
      const res = await handleSmtShare(get(token), new URL(get(token).url))
      const data = await res.json() as Record<string, unknown>
      assert.equal(data.status, 'check_email')
      assert.deepEqual(data.monthly, [])
    })

    await t.test('once approved, pulls and saves 12 months of usage', async () => {
      agreementStatus = 'ACT'
      row.last_checked_at = null
      const res = await handleSmtShare(get(token), new URL(get(token).url))
      const data = await res.json() as Record<string, unknown>
      assert.equal(data.status, 'approved')
      assert.equal((data.monthly as unknown[]).length, 12)
      assert.equal(data.totalKwh, 12066)
      assert.equal(upserts.length, 12)
      assert.equal(upserts[0].authorization_id, row.id)
      assert.equal(row.status, 'approved')
    })

    await t.test('an unknown link is a 404', async () => {
      const bad = 'A'.repeat(32)
      await assert.rejects(handleSmtShare(get(bad), new URL(get(bad).url)), /not valid/)
    })
  } finally {
    globalThis.fetch = fetchBefore
    process.env = envBefore
    resetRateLimits()
  }
})

