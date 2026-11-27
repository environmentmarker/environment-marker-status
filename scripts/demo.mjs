// Builds public/ with made-up data (90 days, an incident, a maintenance) to
// see every part of the page: node scripts/demo.mjs && node scripts/serve.mjs
// Never publish this output.
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { COMPONENTS } from '../src/config.mjs'
import { emptyHistory, lastDays } from '../src/history.mjs'
import { renderFeed, renderPage, renderSummary } from '../src/render.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'public')
const now = new Date().toISOString()
const history = emptyHistory()
const days = lastDays(now)
for (const c of COMPONENTS) {
  history.components[c.id] = { days: {}, last: { state: 'operational', at: now, ms: 120 } }
  days.forEach((d, i) => {
    if (i < 20 && c.id === 'signin') return
    const total = 288
    const down = c.id === 'api' && i === 70 ? 9 : c.id === 'app' && i === 40 ? 1 : 0
    history.components[c.id].days[d] = { total, up: total - down, degraded: c.id === 'site' && i === 85 ? 100 : 0 }
  })
}
history.components.api.last.state = 'degraded'
history.updatedAt = now
const day = (offset, hh) => new Date(Date.parse(`${days[offset]}T${hh}:00Z`)).toISOString()
history.events = [{ component: 'app', start: day(40, '03:10'), end: day(40, '03:15') }]
const inFuture = (h) => new Date(Date.now() + h * 3_600_000).toISOString()
const incidents = {
  incidents: [
    {
      id: 'sync-slow', title: 'Team rules reach browsers late', impact: 'minor', components: ['api'],
      updates: [
        { at: new Date(Date.now() - 40 * 60_000).toISOString(), status: 'investigating', text: 'Some browsers get rule changes later than usual. Labels already in the browser keep working.' },
        { at: new Date(Date.now() - 10 * 60_000).toISOString(), status: 'identified', text: 'A Google Cloud issue slows our database in us-east1. We are following [Google’s report](https://status.cloud.google.com).' },
      ],
    },
    {
      id: 'db-upgrade', title: 'Database maintenance', impact: 'maintenance', components: ['api', 'app'],
      scheduledStart: inFuture(50), scheduledEnd: inFuture(51),
      updates: [{ at: new Date().toISOString(), status: 'scheduled', text: 'Changes in the web app may pause for up to 10 minutes. Labels keep working.' }],
    },
    {
      id: 'sync-outage', title: 'Extension sync unavailable', impact: 'major', components: ['api'],
      updates: [
        { at: day(70, '14:00'), status: 'investigating', text: 'Browsers can’t download team rules.' },
        { at: day(70, '14:45'), status: 'resolved', text: 'Fixed. A configuration change was rolled back.' },
      ],
    },
  ],
}
const upstream = [{ source: 'Google Cloud', title: 'Elevated latency for Cloud Firestore in us-east1', products: ['Cloud Firestore'], components: ['api', 'app'], since: new Date(Date.now() - 50 * 60_000).toISOString(), url: 'https://status.cloud.google.com' }]
const data = { history, incidents, upstream, now }
await mkdir(OUT, { recursive: true })
await writeFile(path.join(OUT, 'index.html'), renderPage(data))
await writeFile(path.join(OUT, 'summary.json'), JSON.stringify(renderSummary(data), null, 2))
await writeFile(path.join(OUT, 'feed.xml'), renderFeed(data))
for (const f of ['style.css', 'app.js', 'favicon.svg']) await copyFile(path.join(ROOT, 'static', f), path.join(OUT, f))
console.log('demo written to public/ (do not publish)')
