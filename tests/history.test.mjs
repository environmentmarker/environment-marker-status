import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyHistory, formatUptime, lastDays, prune, recordRound, uptime } from '../src/history.mjs'

const ok = { state: 'operational', ms: 100, detail: '' }
const slow = { state: 'degraded', ms: 4000, detail: '' }
const down = { state: 'outage', ms: 10, detail: 'HTTP 500' }

test('counts each check in its UTC day; degraded counts as up', () => {
  let h = emptyHistory()
  h = recordRound(h, { app: ok }, '2026-11-27T10:00:00Z').history
  h = recordRound(h, { app: slow }, '2026-11-27T10:05:00Z').history
  h = recordRound(h, { app: down }, '2026-11-27T10:10:00Z').history
  assert.deepEqual(h.components.app.days['2026-11-27'], { total: 3, up: 2, degraded: 1 })
  assert.equal(h.components.app.last.state, 'outage')
})

test('opens one outage event and closes it on recovery', () => {
  let r = recordRound(emptyHistory(), { api: down }, '2026-11-27T10:00:00Z')
  assert.equal(r.opened.length, 1)
  r = recordRound(r.history, { api: down }, '2026-11-27T10:05:00Z')
  assert.equal(r.opened.length, 0, 'still the same outage')
  r = recordRound(r.history, { api: ok }, '2026-11-27T10:10:00Z')
  assert.equal(r.closed.length, 1)
  assert.deepEqual(r.history.events, [{ component: 'api', start: '2026-11-27T10:00:00Z', end: '2026-11-27T10:10:00Z' }])
})

test('checks during announced maintenance do not count and open no outage', () => {
  const r = recordRound(emptyHistory(), { api: down }, '2026-11-29T02:00:00Z', new Set(['api']))
  assert.equal(r.history.components.api.days['2026-11-29'], undefined)
  assert.equal(r.opened.length, 0)
  assert.equal(r.history.components.api.last.state, 'outage')
})

test('unknown results (check not configured) never count', () => {
  const r = recordRound(emptyHistory(), { signin: { state: 'unknown', ms: 0, detail: '' } }, '2026-11-27T10:00:00Z')
  assert.equal(uptime(r.history.components.signin, ['2026-11-27']), null)
})

test('keeps 90 days and drops older data', () => {
  let h = recordRound(emptyHistory(), { app: down }, '2026-08-01T10:00:00Z').history
  h = recordRound(h, { app: ok }, '2026-08-01T10:05:00Z').history
  h = prune(h, '2026-11-27T10:00:00Z')
  assert.deepEqual(h.components.app.days, {})
  assert.deepEqual(h.events, [])
})

test('never shows 100% when a check failed', () => {
  const c = { days: { '2026-11-27': { total: 10_000, up: 9_999, degraded: 0 } } }
  assert.equal(formatUptime(uptime(c, ['2026-11-27'])), '99.99%')
  assert.equal(formatUptime(uptime({ days: { d: { total: 2, up: 2 } } }, ['d'])), '100%')
  assert.equal(formatUptime(null), 'No data')
})

test('lastDays ends today, oldest first', () => {
  const days = lastDays('2026-11-27T23:59:00Z', 3)
  assert.deepEqual(days, ['2026-11-25', '2026-11-26', '2026-11-27'])
})
