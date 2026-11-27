import { test } from 'node:test'
import assert from 'node:assert/strict'
import { componentStates, maintenanceComponents, maintenancePhase, overallStatus, validateIncidents } from '../src/incidents.mjs'
import { COMPONENTS } from '../src/config.mjs'

const IDS = COMPONENTS.map((c) => c.id)
const allOk = { components: Object.fromEntries(IDS.map((id) => [id, { last: { state: 'operational' } }])) }

const incident = (over = {}) => ({
  id: 'sync-delays',
  title: 'Team rules reach browsers late',
  impact: 'minor',
  components: ['api'],
  updates: [{ at: '2026-11-27T10:00:00Z', status: 'investigating', text: 'Looking into it.' }],
  ...over,
})

const maintenance = (over = {}) => ({
  id: 'db-upgrade',
  title: 'Database upgrade',
  impact: 'maintenance',
  components: ['api', 'app'],
  scheduledStart: '2026-11-29T01:00:00Z',
  scheduledEnd: '2026-11-29T02:00:00Z',
  updates: [{ at: '2026-11-25T09:00:00Z', status: 'scheduled', text: 'Up to 10 minutes without changes.' }],
  ...over,
})

test('the shipped incidents.json is valid', async () => {
  const { readFile } = await import('node:fs/promises')
  const data = JSON.parse(await readFile(new URL('../incidents.json', import.meta.url), 'utf8'))
  assert.doesNotThrow(() => validateIncidents(data, IDS))
})

test('validation lists every problem', () => {
  const bad = { incidents: [incident({ id: 'Bad Id', impact: 'huge', components: ['nope'], updates: [{ at: 'yesterday', status: 'done', text: '' }] })] }
  assert.throws(() => validateIncidents(bad, IDS), (e) => {
    for (const part of ['id must be', 'impact must be', 'unknown component', 'status must be', 'ISO date', 'text is required']) {
      assert.ok(e.message.includes(part), `missing: ${part}\n${e.message}`)
    }
    return true
  })
  assert.throws(() => validateIncidents({ incidents: [maintenance({ scheduledEnd: '2026-11-29T00:00:00Z' })] }, IDS), /after scheduledStart/)
  assert.throws(() => validateIncidents({ incidents: [incident(), incident()] }, IDS), /duplicate id/)
})

test('an active incident colors its components; resolved ones do not', () => {
  const states = componentStates(COMPONENTS, allOk, [incident({ impact: 'major' })], '2026-11-27T10:30:00Z')
  assert.equal(states.api, 'outage')
  assert.equal(states.app, 'operational')
  assert.equal(overallStatus(states), 'partial_outage')

  const resolved = incident({ updates: [...incident().updates, { at: '2026-11-27T11:00:00Z', status: 'resolved', text: 'Fixed.' }] })
  assert.equal(overallStatus(componentStates(COMPONENTS, allOk, [resolved], '2026-11-27T12:00:00Z')), 'operational')
})

test('the checks alone decide when nobody wrote an incident', () => {
  const h = structuredClone(allOk)
  h.components.api.last.state = 'degraded'
  assert.equal(overallStatus(componentStates(COMPONENTS, h, [], '2026-11-27T10:00:00Z')), 'degraded')
  h.components.app.last.state = 'outage'
  h.components.site.last.state = 'outage'
  assert.equal(overallStatus(componentStates(COMPONENTS, h, [], '2026-11-27T10:00:00Z')), 'major_outage')
  assert.equal(overallStatus({}), 'unknown')
})

test('maintenance follows its window, and updates can end or start it early', () => {
  const m = maintenance()
  assert.equal(maintenancePhase(m, '2026-11-28T00:00:00Z'), 'upcoming')
  assert.equal(maintenancePhase(m, '2026-11-29T01:30:00Z'), 'in_progress')
  assert.equal(maintenancePhase(m, '2026-11-29T03:00:00Z'), 'completed')
  const early = maintenance({ updates: [...m.updates, { at: '2026-11-29T01:20:00Z', status: 'completed', text: 'Done.' }] })
  assert.equal(maintenancePhase(early, '2026-11-29T01:30:00Z'), 'completed')
})

test('a failed check during maintenance shows maintenance, not an outage', () => {
  const h = structuredClone(allOk)
  h.components.api.last.state = 'outage'
  const states = componentStates(COMPONENTS, h, [maintenance()], '2026-11-29T01:30:00Z')
  assert.equal(states.api, 'maintenance')
  assert.equal(overallStatus(states), 'maintenance')
  assert.deepEqual([...maintenanceComponents([maintenance()], '2026-11-29T01:30:00Z')].sort(), ['api', 'app'])
})
