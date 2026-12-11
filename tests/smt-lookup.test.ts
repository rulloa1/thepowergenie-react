import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { handleSmtLookup } from '../server/smt/lookup.js'

function mockAuthFetch(routes: (url: URL, init?: RequestInit) => Response | null | Promise<Response | null>): typeof fetch {
  const id = '00000000-0000-4000-8000-000000000099'
  return async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/auth/v1/user')) return Response.json({ id })
    if (url.pathname.includes('hub_profiles')) {
      return Response.json({ id, role: 'owner', email: 'horace@example.com', full_name: 'Horace' })
    }
    const handled = await routes(url, init)
    if (handled) return handled
    throw new Error(`Unexpected fetch: ${url.href} (${init?.method || 'GET'})`)
  }
}

test('Smart Meter Texas ESI ID lookup enforces auth, validates ESI IDs, and fetches 12-month usage', async t => {
  const fetchBefore = globalThis.fetch
  const envBefore = { ...process.env }

  try {
    await t.test('anonymous callers cannot trigger SMT lookup', async () => {
      let calls = 0
      globalThis.fetch = async () => { calls++; throw new Error('unexpected network') }
      const req = new Request('https://site.test/api/assistant?route=smt', {
        method: 'POST',
        headers: { origin: 'https://site.test', 'content-type': 'application/json' },
        body: JSON.stringify({ esiId: '10089010238148892' }),
      })
      await assert.rejects(handleSmtLookup(req, new URL(req.url)), /sign in/)
      assert.equal(calls, 0)
    })

    process.env.SUPABASE_URL = 'https://smt-test.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test'
    process.env.SITE_URL = 'https://site.test'

    await t.test('rejects invalid ESI IDs', async () => {
      globalThis.fetch = mockAuthFetch(() => null)
      const req = new Request('https://site.test/api/assistant?route=smt', {
        method: 'POST',
        headers: { authorization: 'Bearer tok', origin: 'https://site.test', 'content-type': 'application/json' },
        body: JSON.stringify({ esiId: '12345' }),
      })
      await assert.rejects(handleSmtLookup(req, new URL(req.url)), /17 to 22 digits/)
    })

    await t.test('fetches 12 months from Smart Meter Texas and syncs customer usage_history', async () => {
      process.env.SMT_USERNAME = 'pg_user'
      process.env.SMT_PASSWORD = 'pg_secret_password'
      process.env.SMT_REQUESTOR_ID = 'PGREQ'
      process.env.SMT_DUNS = '123456789'
      process.env.SMT_API_TOKEN = 'smt-bearer-secret'
      process.env.SMT_API_BASE = 'https://smt.example.test'

      const customerPatches: Array<Record<string, unknown>> = []
      const monthlyUpserts: Array<Record<string, unknown>> = []

      const billingData = Array.from({ length: 12 }, (_, idx) => {
        const month = String(idx + 1).padStart(2, '0')
        return {
          startDate: `${month}/01/2026`,
          endDate: `${month}/28/2026`,
          actualkWh: 1200,
        }
      })

      globalThis.fetch = mockAuthFetch(async (url, init) => {
        const method = init?.method || 'GET'
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null

        if (url.origin === 'https://smt.example.test') {
          if (url.pathname.includes('monthlybillingInformation')) {
            assert.deepEqual(body?.esiid, ['10089010238148892'])
            return Response.json({ billingData })
          }
          if (url.pathname.includes('myagreements')) {
            return Response.json({ agreementStatusList: [{ status: 'Active' }] })
          }
        }

        if (url.pathname.includes('/rest/v1/powergenie_customers')) {
          if (method === 'PATCH' && body) {
            customerPatches.push(body)
            return Response.json([{ id: 'cust-1' }])
          }
          return Response.json([{
            id: 'cust-1',
            customer_name: 'Alex Morgan',
            service_address: '123 Solar Ln, Houston, TX',
            phone: null,
            email: 'alex@example.com',
            notes: null,
            kwh_this_period: null,
            days: null,
            avg_monthly_kwh: null,
            usage_history: null,
            total_due: null,
            current_charges: null,
            stage: 'bill_received',
            esiid: null,
            meter_number: 'MTR-1',
            archived_at: null,
          }])
        }
        if (url.pathname.includes('/rest/v1/smt_authorizations')) {
          if (method === 'PATCH') return Response.json([])
          return Response.json([{
            id: 'auth-1',
            status: 'approved',
            esi_id: '10089010238148892',
            smt_agreement_number: '9901',
            meter_number: 'MTR-1',
            customer_email: 'alex@example.com',
            sync_note: null,
            last_error: null,
            last_checked_at: null,
          }])
        }
        if (url.pathname.includes('/rest/v1/smt_usage_monthly')) {
          if (method === 'POST' && body) {
            monthlyUpserts.push(body)
            return new Response('', { status: 201 })
          }
          return Response.json([])
        }
        // Workflow helper endpoints called by runLead(customerId)
        if (url.pathname.includes('/rest/v1/hub_settings')) return Response.json([])
        if (url.pathname.includes('/rest/v1/hub_lead_workflow')) {
          if (method === 'PATCH') return Response.json([])
          return Response.json([{ lead_id: 'cust-1', overrides: {}, design: null, design_status: 'no_key', design_note: null, design_fetched_at: null, last_stage: 'bill_received', opted_out_at: null }])
        }
        if (url.pathname.includes('/rest/v1/hub_proposals') || url.pathname.includes('/rest/v1/hub_tasks') || url.pathname.includes('/rest/v1/hub_followups')) {
          return Response.json([])
        }
        return null
      })

      const req = new Request('https://site.test/api/assistant?route=smt', {
        method: 'POST',
        headers: { authorization: 'Bearer tok', origin: 'https://site.test', 'content-type': 'application/json' },
        body: JSON.stringify({ esiId: '1008-9010-2381-48892', customerId: 'cust-1' }),
      })
      const response = await handleSmtLookup(req, new URL(req.url))
      assert.equal(response.status, 200)
      const data = await response.json() as {
        esiId: string
        source: string
        totalKwh: number
        monthly: Array<{ periodStart: string; kwh: number }>
        usageHistory: Array<{ month: string; kwh: number }>
      }
      assert.equal(data.esiId, '10089010238148892')
      assert.equal(data.source, 'smt')
      assert.equal(data.monthly.length, 12)
      assert.equal(data.usageHistory.length, 12)
      assert.equal(data.totalKwh, 14400)
      assert.equal(monthlyUpserts.length, 12)
      assert.ok(customerPatches.some((patch) => Array.isArray(patch.usage_history) && patch.usage_history.length === 12))
    })

    await t.test('requests a new agreement when SMT returns no usage and consent + meter + email are provided', async () => {
      process.env.SMT_USERNAME = 'pg_user'
      process.env.SMT_PASSWORD = 'pg_secret_password'
      process.env.SMT_REQUESTOR_ID = 'PGREQ'
      process.env.SMT_DUNS = '123456789'
      process.env.SMT_API_TOKEN = 'smt-bearer-secret'
      process.env.SMT_API_BASE = 'https://smt.example.test'

      let agreementRequested = false

      globalThis.fetch = mockAuthFetch(async (url, init) => {
        const method = init?.method || 'GET'
        if (url.origin === 'https://smt.example.test') {
          if (url.pathname.includes('monthlybillingInformation')) {
            return Response.json({ statusReason: 'No active agreement' }, { status: 400 })
          }
          if (url.pathname.includes('NewAgreement')) {
            agreementRequested = true
            return Response.json({ agreementNumber: '445566' })
          }
        }
        if (url.pathname.includes('/rest/v1/smt_authorizations')) {
          return Response.json([])
        }
        if (url.pathname.includes('/rest/v1/smt_usage_monthly') || url.pathname.includes('/rest/v1/hub_appointments') || url.pathname.includes('/rest/v1/powergenie_customers')) {
          return method === 'GET' ? Response.json([]) : Response.json([])
        }
        return null
      })

      const req = new Request('https://site.test/api/assistant?route=smt', {
        method: 'POST',
        headers: { authorization: 'Bearer tok', origin: 'https://site.test', 'content-type': 'application/json' },
        body: JSON.stringify({
          esiId: '10089010238148892',
          meterNumber: 'MTR-99',
          email: 'homeowner@example.com',
          consent: true,
        }),
      })
      const response = await handleSmtLookup(req, new URL(req.url))
      assert.equal(response.status, 200)
      const data = await response.json() as { authorization: { status: string; agreementNumber: string | null } | null; message: string }
      assert.equal(agreementRequested, true)
      assert.equal(data.authorization?.status, 'requested')
      assert.equal(data.authorization?.agreementNumber, '445566')
      assert.match(data.message, /445566/)
    })

    await t.test('returns cached months without inventing data when SMT env vars are absent', async () => {
      delete process.env.SMT_USERNAME
      delete process.env.SMT_PASSWORD
      delete process.env.SMT_API_TOKEN

      globalThis.fetch = mockAuthFetch(async (url) => {
        if (url.pathname.includes('/rest/v1/smt_authorizations')) return Response.json([])
        if (url.pathname.includes('/rest/v1/smt_usage_monthly')) {
          return Response.json([{ period_start: '2026-06-01', period_end: '2026-06-30', kwh: 1850 }])
        }
        if (url.pathname.includes('/rest/v1/powergenie_customers')) return Response.json([])
        return null
      })

      const req = new Request('https://site.test/api/assistant?route=smt&esiId=10089010238148892', {
        method: 'GET',
        headers: { authorization: 'Bearer tok' },
      })
      const response = await handleSmtLookup(req, new URL(req.url))
      assert.equal(response.status, 200)
      const data = await response.json() as { smtConfigured: boolean; monthly: Array<{ kwh: number }>; source: string }
      assert.equal(data.smtConfigured, false)
      assert.equal(data.source, 'smt')
      assert.equal(data.monthly.length, 1)
      assert.equal(data.monthly[0].kwh, 1850)
    })

    await t.test('UI surfaces wire ESI ID lookup and keep SMT credentials out of browser code', () => {
      const browserFiles = [
        'src/hub/ConferenceRoom.tsx',
        'src/hub/LeadsTab.tsx',
        'src/hub/LeadForm.tsx',
        'src/hub/smtApi.ts',
        'src/components/dashboard/EsiIdUsageLookup.tsx',
      ].map((file) => readFileSync(file, 'utf8')).join('\n')
      assert.equal(browserFiles.includes('EsiIdUsageLookup'), true)
      assert.equal(browserFiles.includes('SMT_API_TOKEN'), false)
      assert.equal(browserFiles.includes('SMT_PASSWORD'), false)
      assert.equal(browserFiles.includes('SMT_CLIENT_KEY'), false)
    })

    await t.test('server-shared SMT modules use explicit .js extensions for Node ESM', () => {
      const serverShared = [
        'src/lib/esiId.ts',
        'src/lib/usage.ts',
        'src/lib/smt.ts',
        'server/smt/lookup.ts',
      ]
      for (const file of serverShared) {
        const text = readFileSync(file, 'utf8')
        const matches = text.match(/from\s+['"]\.\.?\/[^'"]+['"]/g) ?? []
        for (const imp of matches) {
          assert.match(imp, /\.js['"]$/, `${file} relative import must end in .js: ${imp}`)
        }
      }
    })
  } finally {
    globalThis.fetch = fetchBefore
    for (const name of Object.keys(process.env)) if (!(name in envBefore)) delete process.env[name]
    Object.assign(process.env, envBefore)
  }
})
