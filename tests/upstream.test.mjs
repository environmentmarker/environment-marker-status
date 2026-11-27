import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relevantUpstream } from '../src/upstream.mjs'

const inc = (over = {}) => ({
  id: 'abc',
  begin: '2026-11-27T09:00:00+00:00',
  end: null,
  external_desc: 'Elevated error rates for Cloud Firestore\nMore text',
  affected_products: [{ title: 'Cloud Firestore' }],
  currently_affected_locations: [{ title: 'South Carolina (us-east1)', id: 'us-east1' }],
  uri: 'incidents/abc',
  ...over,
})

test('keeps ongoing incidents on our products and regions', () => {
  const [n] = relevantUpstream('Google Cloud', 'https://status.cloud.google.com', [inc()])
  assert.equal(n.title, 'Elevated error rates for Cloud Firestore')
  assert.deepEqual(n.components.sort(), ['api', 'app'])
  assert.equal(n.url, 'https://status.cloud.google.com/incidents/abc')
})

test('ignores ended incidents, other products and other regions', () => {
  const list = [
    inc({ end: '2026-11-27T10:00:00+00:00' }),
    inc({ affected_products: [{ title: 'Google BigQuery' }] }),
    inc({ currently_affected_locations: [{ id: 'europe-west2' }] }),
  ]
  assert.deepEqual(relevantUpstream('Google Cloud', 'https://status.cloud.google.com', list), [])
})

test('global incidents and the Firebase feed (no locations) count', () => {
  assert.equal(relevantUpstream('G', 'https://x', [inc({ currently_affected_locations: [{ id: 'global' }] })]).length, 1)
  assert.equal(relevantUpstream('Firebase', 'https://status.firebase.google.com', [inc({ affected_products: [{ title: 'Hosting' }], currently_affected_locations: undefined })]).length, 1)
})

test('survives a broken feed', () => {
  assert.deepEqual(relevantUpstream('G', 'https://x', null), [])
  assert.deepEqual(relevantUpstream('G', 'https://x', { error: 1 }), [])
})
