import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runCheck } from '../src/checks.mjs'
import { syncAlerts, issueTitle } from '../src/alerts.mjs'

const response = (status, body) => ({ status, ok: status < 400, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body) })
const http = { id: 'site', check: { type: 'http', url: 'https://x/help', expectText: 'How can we help?' } }
const health = { id: 'api', check: { type: 'health', url: 'https://x/health' } }
const opts = (fetchImpl, env = {}) => ({ fetchImpl, env, retryDelayMs: 0 })

test('http: up when the page has the expected text', async () => {
  const r = await runCheck(http, opts(async () => response(200, '<h1>How can we help?</h1>')))
  assert.equal(r.state, 'operational')
})

test('http: wrong content or status is an outage, after one retry', async () => {
  let calls = 0
  const r = await runCheck(http, opts(async () => { calls += 1; return response(200, 'Site Not Found') }))
  assert.equal(r.state, 'outage')
  assert.equal(calls, 2)
  assert.equal((await runCheck(http, opts(async () => response(404, '')))).detail, 'HTTP 404')
})

test('a failure that passes on retry is not an outage', async () => {
  let calls = 0
  const r = await runCheck(http, opts(async () => { calls += 1; if (calls === 1) throw new Error('ECONNRESET'); return response(200, 'How can we help?') }))
  assert.equal(r.state, 'operational')
})

test('health: maps ok, degraded and 503', async () => {
  assert.equal((await runCheck(health, opts(async () => response(200, { status: 'ok' })))).state, 'operational')
  assert.equal((await runCheck(health, opts(async () => response(200, { status: 'degraded' })))).state, 'degraded')
  const down = await runCheck(health, opts(async () => response(503, { status: 'down' })))
  assert.equal(down.state, 'outage')
  assert.equal(down.detail, 'database unreachable')
})

test('auth: unknown without an API key, never sent anywhere', async () => {
  let called = false
  const r = await runCheck({ id: 'signin', check: { type: 'auth' } }, opts(async () => { called = true; return response(200, {}) }))
  assert.equal(r.state, 'unknown')
  assert.equal(called, false)
})

test('auth: asks Firebase Authentication with the key', async () => {
  let url = ''
  const r = await runCheck({ id: 'signin', check: { type: 'auth' } }, opts(async (u) => { url = u; return response(200, { registered: false }) }, { FIREBASE_WEB_API_KEY: 'k' }))
  assert.equal(r.state, 'operational')
  assert.match(url, /^https:\/\/identitytoolkit\.googleapis\.com\/v1\/accounts:createAuthUri\?key=k$/)
})

test('auth: the App Check refusal counts as up, other 401s and errors as down', async () => {
  const env = { FIREBASE_WEB_API_KEY: 'k' }
  const appCheck = { error: { code: 401, message: 'Firebase App Check token is invalid.', status: 'UNAUTHENTICATED' } }
  const up = await runCheck({ id: 'signin', check: { type: 'auth' } }, opts(async () => response(401, appCheck), env))
  assert.equal(up.state, 'operational')
  assert.equal(up.detail, 'answers (App Check enforced)')
  const other = { error: { code: 401, message: 'API key not valid.', status: 'UNAUTHENTICATED' } }
  assert.equal((await runCheck({ id: 'signin', check: { type: 'auth' } }, opts(async () => response(401, other), env))).state, 'outage')
  assert.equal((await runCheck({ id: 'signin', check: { type: 'auth' } }, opts(async () => response(500, {}), env))).state, 'outage')
})

test('alerts: off by default; open and close one issue per outage', async () => {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null })
    if (url.includes('/issues?state=open')) return response(200, [{ number: 7, title: issueTitle('api') }])
    return response(201, {})
  }
  const event = { component: 'api', start: '2026-11-27T10:00:00Z', end: null }
  assert.deepEqual(await syncAlerts({ opened: [event], closed: [] }, { env: {}, fetchImpl }), { sent: 0 })
  const env = { STATUS_ALERTS: 'github-issues', GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }
  await syncAlerts({ opened: [event], closed: [] }, { env, fetchImpl })
  assert.equal(calls[0].body.title, 'Outage: Extension sync and API')
  await syncAlerts({ opened: [], closed: [{ ...event, end: '2026-11-27T10:20:00Z' }] }, { env, fetchImpl })
  assert.ok(calls.some((c) => c.url.endsWith('/issues/7') && c.method === 'PATCH' && c.body.state === 'closed'))
})

test('a slow first answer (cold start) is measured again and the second one counts', async () => {
  const health = { id: 'api', check: { type: 'health', url: 'https://x/health' } }
  let calls = 0
  const coldThenWarm = async () => {
    calls += 1
    if (calls === 1) await new Promise((r) => setTimeout(r, 30))
    return response(200, { status: 'ok' })
  }
  const r = await runCheck(health, { ...opts(coldThenWarm), slowMs: 20 })
  assert.equal(calls, 2)
  assert.equal(r.state, 'operational')
})

test('a service that stays slow is still degraded after the second try', async () => {
  const health = { id: 'api', check: { type: 'health', url: 'https://x/health' } }
  let calls = 0
  const alwaysSlow = async () => { calls += 1; await new Promise((r) => setTimeout(r, 30)); return response(200, { status: 'ok' }) }
  const r = await runCheck(health, { ...opts(alwaysSlow), slowMs: 20 })
  assert.equal(calls, 2)
  assert.equal(r.state, 'degraded')
})

test('a fast answer is checked only once', async () => {
  const health = { id: 'api', check: { type: 'health', url: 'https://x/health' } }
  let calls = 0
  const r = await runCheck(health, opts(async () => { calls += 1; return response(200, { status: 'ok' }) }))
  assert.equal(calls, 1)
  assert.equal(r.state, 'operational')
})
