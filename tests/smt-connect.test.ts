import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resetRateLimits } from '../server/rate-limit.js'
import { handleSmtConnect, handleSmtConnectStatus, hashStatusToken } from '../server/smt/connect.js'

const ESI = '10089010238148892'
const SITE = 'https://site.test'

function post(route: string, body: unknown, ip = '203.0.113.7'): Request {
  return new Request(`${SITE}/api/assistant?route=${route}`, {
    method: 'POST',
    headers: { origin: SITE, 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
}

function setSupabase() {
  process.env.SUPABASE_URL = 'https://smt-connect.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test'
}

function setSmt() {
  process.env.SMT_USERNAME = 'pg_user'
  process.env.SMT_PASSWORD = 'pg_secret_password'
  process.env.SMT_REQUESTOR_ID = 'PGREQ'
  process.env.SMT_DUNS = '123456789'
  process.env.SMT_API_TOKEN = 'smt-bearer-secret'
  process.env.SMT_API_BASE = 'https://smt.example.test'
}

function clearSmt() {
  for (const name of ['SMT_USERNAME', 'SMT_PASSWORD', 'SMT_REQUESTOR_ID', 'SMT_DUNS', 'SMT_API_TOKEN', 'SMT_API_BASE']) {
    delete process.env[name]
  }
}

function captureConsole(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const before = { error: console.error, log: console.log, warn: console.warn }
  const keep = (...args: unknown[]) => { lines.push(args.map(String).join(' ')) }
  console.error = keep
  console.log = keep
  console.warn = keep
  return { lines, restore: () => Object.assign(console, before) }
}

test('homeowner Smart Meter Texas connect flow', async t => {
  const fetchBefore = globalThis.fetch
  const envBefore = { ...process.env }

  try {
    await t.test('rejects a bad ESI ID before touching Supabase or SMT', async () => {
      resetRateLimits()
      setSupabase()
      let calls = 0
      globalThis.fetch = async () => { calls++; throw new Error('unexpected network') }
      await assert.rejects(
        handleSmtConnect(post('smt-connect', { esiId: '12345', meterNumber: 'M1', email: 'a@example.com', consent: true })),
        /17 to 22 digits/,
      )
      await assert.rejects(
        handleSmtConnect(post('smt-connect', { esiId: ESI, meterNumber: 'M1', email: 'a@example.com', consent: false })),
        /Check the box/,
      )
      assert.equal(calls, 0)
    })

    await t.test('saves as pending_setup and calls no SMT when credentials are blank', async () => {
      resetRateLimits()
      setSupabase()
      clearSmt()
      const inserts: Array<Record<string, unknown>> = []
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        assert.equal(url.hostname.includes('smartmetertexas'), false)
        if (url.pathname.endsWith('/rest/v1/smt_authorizations') && init?.method === 'POST') {
          inserts.push(JSON.parse(String(init.body)) as Record<string, unknown>)
          return new Response('', { status: 201 })
        }
        if (url.pathname.endsWith('/rest/v1/smt_authorizations')) return Response.json([])
        throw new Error(`Unexpected fetch: ${url.href}`)
      }
      const response = await handleSmtConnect(post('smt-connect', {
        esiId: '1008 9010 2381 48892',
        meterNumber: 'MTR-1',
        email: 'Alex@Example.com',
        consent: true,
      }))
      const data = await response.json() as Record<string, unknown>
      assert.equal(response.status, 200)
      assert.equal(data.status, 'pending_setup')
      assert.equal(data.smtConfigured, false)
      assert.equal(data.meterEnding, '8892')
      assert.equal(typeof data.token, 'string')
      assert.equal(JSON.stringify(data).includes(ESI), false, 'ESI ID is not echoed back')
      assert.equal(JSON.stringify(data).toLowerCase().includes('alex@example.com'), false, 'email is not echoed back')
      assert.equal(inserts.length, 1)
      const row = inserts[0]
      assert.equal(row.source, 'homeowner')
      assert.equal(row.appointment_id, null)
      assert.equal(row.esi_id, ESI)
      assert.equal(row.customer_email, 'alex@example.com')
      assert.equal(row.status_token_hash, hashStatusToken(String(data.token)))
      assert.equal(JSON.stringify(row).includes(String(data.token)), false, 'raw token is never stored')
    })

    await t.test('asks SMT for the agreement right away and never logs ESI IDs or emails', async () => {
      resetRateLimits()
      setSupabase()
      setSmt()
      const smtBodies: Array<Record<string, unknown>> = []
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        if (url.origin === 'https://smt.example.test' && url.pathname.includes('NewAgreement')) {
          smtBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
          return Response.json({ trans_id: 'x', agreementNumber: 119098, statusCode: 'ACK', statusReason: 'Success' })
        }
        if (url.pathname.endsWith('/rest/v1/smt_authorizations') && init?.method === 'POST') {
          // Simulate a Supabase failure whose body echoes the values.
          return new Response(JSON.stringify({ message: `duplicate ${ESI} alex@example.com` }), { status: 500 })
        }
        if (url.pathname.endsWith('/rest/v1/smt_authorizations')) return Response.json([])
        throw new Error(`Unexpected fetch: ${url.href}`)
      }
      const logs = captureConsole()
      try {
        await assert.rejects(
          handleSmtConnect(post('smt-connect', { esiId: ESI, meterNumber: 'MTR-1', email: 'alex@example.com', consent: true })),
          /Smart Meter Texas is emailing you/,
        )
      } finally {
        logs.restore()
      }
      assert.equal(smtBodies.length, 1)
      assert.equal(smtBodies[0].retailCustomerEmail, 'alex@example.com')
      assert.deepEqual(smtBodies[0].customerMeterList, [{ ESIID: ESI, meterNumber: 'MTR-1' }])
      const logged = logs.lines.join('\n')
      assert.equal(logged.includes(ESI), false, logged)
      assert.equal(logged.includes('alex@example.com'), false, logged)
    })

    await t.test('refuses a second request for the same meter on the same day', async () => {
      resetRateLimits()
      setSupabase()
      clearSmt()
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/rest/v1/smt_authorizations') && (init?.method || 'GET') === 'GET') {
          return Response.json([{ id: 'existing' }])
        }
        throw new Error(`Unexpected fetch: ${url.href}`)
      }
      await assert.rejects(
        handleSmtConnect(post('smt-connect', { esiId: ESI, meterNumber: 'MTR-1', email: 'alex@example.com', consent: true })),
        /already asked Smart Meter Texas/,
      )
    })

    await t.test('status check turns an approved agreement into 12 saved months', async () => {
      resetRateLimits()
      setSupabase()
      setSmt()
      const token = 'A'.repeat(43)
      const patches: Array<Record<string, unknown>> = []
      const saved: Array<Record<string, unknown>> = []
      const billingData = Array.from({ length: 12 }, (_, idx) => {
        const month = String(idx + 1).padStart(2, '0')
        return { startDate: `${month}/01/2026`, endDate: `${month}/28/2026`, actualkWh: String(1000 + idx) }
      })
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        const method = init?.method || 'GET'
        if (url.origin === 'https://smt.example.test') {
          if (url.pathname.includes('myagreements')) {
            return Response.json({ agreementStatusList: [{ agreementNumber: 119098, status: 'Active' }] })
          }
          if (url.pathname.includes('monthlybillingInformation')) return Response.json({ billingData })
        }
        if (url.pathname.endsWith('/rest/v1/smt_authorizations')) {
          if (method === 'PATCH') {
            patches.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
            return new Response(null, { status: 204 })
          }
          assert.equal(url.searchParams.get('status_token_hash'), `eq.${hashStatusToken(token)}`)
          return Response.json([{
            id: 'auth-1',
            status: 'requested',
            esi_id: ESI,
            smt_agreement_number: '119098',
            last_checked_at: null,
            monthly_synced_at: null,
            created_at: new Date().toISOString(),
          }])
        }
        if (url.pathname.endsWith('/rest/v1/smt_usage_monthly')) {
          if (method === 'POST') {
            saved.push(...JSON.parse(String(init?.body)) as Array<Record<string, unknown>>)
            return new Response('', { status: 201 })
          }
          return Response.json(saved.map(row => ({ period_start: row.period_start, period_end: row.period_end, kwh: row.kwh })))
        }
        throw new Error(`Unexpected fetch: ${url.href}`)
      }
      const response = await handleSmtConnectStatus(post('smt-connect-status', { token }))
      const data = await response.json() as { status: string; monthly: Array<{ kwh: number }>; meterEnding: string }
      assert.equal(data.status, 'approved')
      assert.equal(data.monthly.length, 12)
      assert.equal(data.monthly[0].kwh, 1000)
      assert.equal(data.meterEnding, '8892')
      assert.equal(saved.length, 12)
      assert.equal(saved[0].authorization_id, 'auth-1')
      assert.ok(patches.some(patch => patch.status === 'approved'))
      assert.ok(patches.some(patch => typeof patch.monthly_synced_at === 'string'))
      assert.equal(JSON.stringify(data).includes(ESI), false)
    })

    await t.test('status check rejects malformed tokens and unknown requests', async () => {
      resetRateLimits()
      setSupabase()
      clearSmt()
      globalThis.fetch = async () => Response.json([])
      await assert.rejects(handleSmtConnectStatus(post('smt-connect-status', { token: 'short' })), /not valid/)
      await assert.rejects(handleSmtConnectStatus(post('smt-connect-status', { token: 'B'.repeat(43) })), /could not find/)
    })
  } finally {
    globalThis.fetch = fetchBefore
    process.env = envBefore
    resetRateLimits()
  }
})
