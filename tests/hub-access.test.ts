import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleHubAccess } from '../server/hub-access.js'

test('dashboard access requires a valid Supabase session and an existing hub profile', async (t) => {
  process.env.SUPABASE_URL = 'https://access.test'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test'
  const id = '00000000-0000-4000-8000-000000000001'
  const email = 'powergenie@example.com'
  const profile = { id, email, full_name: 'Hub Member', role: 'admin' }
  let validSession = false
  let invited = false
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    assert.equal(init?.body, undefined)
    if (String(url).endsWith('/auth/v1/user')) {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-session')
      return validSession ? Response.json({ id, email }) : new Response(null, { status: 401 })
    }
    assert.equal(String(url), `https://access.test/rest/v1/hub_profiles?id=eq.${id}&select=id,email,role,full_name`)
    return invited ? Response.json(profile) : new Response(null, { status: 406 })
  })

  const request = (authorization?: string) => new Request('https://site.test/api/assistant?route=hub-access', {
    method: 'POST',
    headers: authorization ? { authorization } : undefined,
    body: JSON.stringify({ email }),
  })

  await assert.rejects(handleHubAccess(request()), { status: 401 })
  await assert.rejects(handleHubAccess(request('test-session')), { status: 401 })
  assert.equal(fetchMock.mock.callCount(), 0)

  await assert.rejects(handleHubAccess(request('Bearer test-session')), { status: 401 })
  assert.equal(fetchMock.mock.callCount(), 1)

  validSession = true
  await assert.rejects(handleHubAccess(request('Bearer test-session')), { status: 403 })
  assert.equal(fetchMock.mock.callCount(), 3)

  invited = true
  const response = await handleHubAccess(request('Bearer test-session'))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), profile)
})
