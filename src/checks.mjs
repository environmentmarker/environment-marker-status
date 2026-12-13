// One check per component. A check never throws: it returns
// {state: 'operational' | 'degraded' | 'outage', ms, detail}.
// A failed or slow check is tried once more before it counts, so a single
// dropped request never paints the page red and a single cold start never
// paints it yellow.

import { SLOW_MS, TIMEOUT_MS } from './config.mjs'

const timed = async (fn, fetchImpl, slowMs = SLOW_MS) => {
  const start = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const detail = await fn((url, init = {}) => fetchImpl(url, { ...init, signal: controller.signal, redirect: 'follow' }))
    const ms = Date.now() - start
    return { state: detail.state ?? (ms > slowMs ? 'degraded' : 'operational'), ms, detail: detail.text ?? '' }
  } catch (e) {
    const ms = Date.now() - start
    return { state: 'outage', ms, detail: e?.name === 'AbortError' ? `no answer in ${TIMEOUT_MS / 1000} s` : String(e?.message ?? e) }
  } finally {
    clearTimeout(timer)
  }
}

const userAgent = { 'User-Agent': 'EnvironmentMarkerStatus/1.0 (+https://status.environmentmarker.io)' }

export const runners = {
  async http(check, f) {
    const res = await f(check.url, { headers: userAgent })
    if (res.status !== (check.expectStatus ?? 200)) throw new Error(`HTTP ${res.status}`)
    if (check.expectText) {
      const body = await res.text()
      if (!body.includes(check.expectText)) throw new Error('unexpected page content')
    }
    return {}
  },

  async health(check, f) {
    const res = await f(check.url, { headers: userAgent })
    let body = null
    try { body = await res.json() } catch { /* not JSON */ }
    if (res.status === 503 || body?.status === 'down') throw new Error('database unreachable')
    if (res.status !== 200 || !body) throw new Error(`HTTP ${res.status}`)
    if (body.status === 'degraded') return { state: 'degraded', text: 'database slow' }
    if (body.status !== 'ok') throw new Error('unexpected answer')
    return {}
  },

  async auth(check, f, env) {
    const key = env.FIREBASE_WEB_API_KEY
    if (!key) return { state: 'unknown', text: 'FIREBASE_WEB_API_KEY not set' }
    const res = await f(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { ...userAgent, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'status-probe@environmentmarker.io', continueUri: 'https://app.environmentmarker.io/' }),
    })
    if (res.status === 200) return {}
    // App Check is enforced on production Authentication (13/12/2026), and
    // this probe has no App Check token. That refusal still proves the
    // service is up and answering; any other error counts as down.
    if (res.status === 401) {
      let body = null
      try { body = await res.json() } catch { /* not JSON */ }
      if (/app check/i.test(body?.error?.message ?? '')) {
        return { text: 'answers (App Check enforced)' }
      }
    }
    throw new Error(`HTTP ${res.status}`)
  },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Runs one component's check, once more after a failure or a slow answer,
 * and keeps the second result. The health endpoint is only called by these
 * checks, so its server has always shut down by the next run: the first call
 * pays a cold start (about 3 s) that no customer sees. A real slowdown is
 * still slow on the second call and still shows as degraded.
 */
export const runCheck = async (component, { fetchImpl = fetch, env = process.env, retryDelayMs = 5000, slowMs = SLOW_MS } = {}) => {
  const runner = runners[component.check.type]
  if (!runner) return { state: 'unknown', ms: 0, detail: `unknown check type ${component.check.type}` }
  const once = () => timed((f) => runner(component.check, f, env), fetchImpl, slowMs)
  const first = await once()
  if (first.state === 'outage') {
    await sleep(retryDelayMs)
    return once()
  }
  if (first.state === 'degraded') return once()
  return first
}
