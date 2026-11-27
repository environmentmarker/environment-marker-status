import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { esc, inline, renderFeed, renderPage, renderSummary, utcText, dayTone } from '../src/render.mjs'
import { emptyHistory, recordRound } from '../src/history.mjs'

const NOW = '2026-11-27T10:30:00Z'
const ok = { state: 'operational', ms: 100, detail: '' }
const history = () => {
  let h = emptyHistory()
  for (const at of ['2026-11-27T10:00:00Z', '2026-11-27T10:05:00Z']) {
    h = recordRound(h, { app: ok, signin: ok, api: ok, site: ok }, at).history
  }
  return h
}
const incident = {
  id: 'sync-delays',
  title: 'Rules reach browsers <late>',
  impact: 'minor',
  components: ['api'],
  updates: [{ at: '2026-11-27T10:10:00Z', status: 'identified', text: 'See **the docs** [here](https://environmentmarker.io/docs) <script>' }],
}

test('all green when every check passed', () => {
  const html = renderPage({ history: history(), incidents: { incidents: [] }, upstream: [], now: NOW })
  assert.match(html, /<h1>All systems operational<\/h1>/)
  assert.match(html, /100% uptime over 90 days/)
  assert.equal((html.match(/class="bar /g) ?? []).length, 4 * 90)
  assert.match(html, /No incidents in the last 90 days/)
})

test('an active incident shows on top, escaped, and in the summary', () => {
  const data = { history: history(), incidents: { incidents: [incident] }, upstream: [], now: NOW }
  const html = renderPage(data)
  assert.match(html, /Some systems are slow or partly unavailable/)
  assert.ok(html.includes('Rules reach browsers &lt;late&gt;'))
  assert.ok(!html.includes('<script>'), 'user text is escaped')
  assert.ok(html.includes('<strong>the docs</strong> <a href="https://environmentmarker.io/docs">here</a>'))
  const s = renderSummary(data)
  assert.equal(s.status, 'degraded')
  assert.deepEqual(s.incidents.map((i) => i.id), ['sync-delays'])
  assert.equal(s.components.find((c) => c.id === 'api').status, 'degraded')
})

test('outages found by the checks are listed when no incident covers them', () => {
  let h = history()
  h = recordRound(h, { api: { state: 'outage', ms: 1, detail: '' } }, '2026-11-26T08:00:00Z').history
  h = recordRound(h, { api: ok }, '2026-11-26T08:25:00Z').history
  const html = renderPage({ history: h, incidents: { incidents: [] }, upstream: [], now: NOW })
  assert.match(html, /Extension sync and API was unavailable/)
  assert.match(html, /for 25 min/)
})

test('upcoming maintenance is announced with its window', () => {
  const m = { id: 'db', title: 'Database upgrade', impact: 'maintenance', components: ['api'], scheduledStart: '2026-11-29T01:00:00Z', scheduledEnd: '2026-11-29T02:00:00Z', updates: [{ at: '2026-11-26T09:00:00Z', status: 'scheduled', text: 'Changes pause for up to 10 minutes.' }] }
  const data = { history: history(), incidents: { incidents: [m] }, upstream: [], now: NOW }
  assert.match(renderPage(data), /Scheduled maintenance[\s\S]*Database upgrade[\s\S]*Nov 29, 2026, 01:00 UTC/)
  assert.equal(renderSummary(data).maintenance[0].status, 'upcoming')
  assert.equal(renderSummary(data).status, 'operational')
})

test('Google notices are shown without changing our colors', () => {
  const upstream = [{ source: 'Google Cloud', title: 'Firestore errors', products: ['Cloud Firestore'], components: ['api'], since: NOW, url: 'https://status.cloud.google.com/incidents/x' }]
  const data = { history: history(), incidents: { incidents: [] }, upstream, now: NOW }
  assert.match(renderPage(data), /Reported by our providers[\s\S]*Firestore errors/)
  assert.equal(renderSummary(data).status, 'operational')
})

test('the feed lists incidents and is valid-looking Atom', () => {
  const xml = renderFeed({ incidents: { incidents: [incident] }, now: NOW })
  assert.match(xml, /^<\?xml version="1.0"/)
  assert.match(xml, /<entry>[\s\S]*<id>https:\/\/status\.environmentmarker\.io\/#sync-delays<\/id>/)
  assert.ok(!xml.includes('<script>'))
})

test('helpers', () => {
  assert.equal(esc(`<a href="x">'`), '&lt;a href=&quot;x&quot;&gt;&#39;')
  assert.equal(inline('[bad](javascript:alert(1))'), '[bad](javascript:alert(1))', 'only https links')
  assert.equal(utcText('2026-11-27T04:05:00Z'), 'Nov 27, 2026, 04:05 UTC')
  assert.equal(dayTone(undefined), 'none')
  assert.equal(dayTone({ total: 100, up: 98, degraded: 0 }), 'bad')
  assert.equal(dayTone({ total: 1000, up: 995, degraded: 0 }), 'warn')
})

test('the page has no em dash', async () => {
  const html = renderPage({ history: history(), incidents: { incidents: [incident] }, upstream: [], now: NOW })
  assert.ok(!html.includes('\u2014'))
  for (const f of ['../static/style.css', '../static/app.js', '../src/render.mjs', '../README.md']) {
    const text = await readFile(new URL(f, import.meta.url), 'utf8').catch(() => '')
    assert.ok(!text.includes('\u2014'), `${f} has an em dash`)
  }
})
