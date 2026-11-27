// One round of the status page: check every component, add the results to
// the history and write the site to public/. GitHub Actions runs this about
// every 5 minutes and publishes public/ to GitHub Pages.
//
//   node scripts/run.mjs              check, then build
//   node scripts/run.mjs --no-checks  build only (after editing incidents.json)
//
// History lives in the published site itself (history.json): each round
// starts from the live copy, so the repository gets no commit per check.

import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { COMPONENTS, SITE, UPSTREAM_FEEDS } from '../src/config.mjs'
import { runCheck } from '../src/checks.mjs'
import { emptyHistory, recordRound } from '../src/history.mjs'
import { maintenanceComponents, validateIncidents } from '../src/incidents.mjs'
import { relevantUpstream } from '../src/upstream.mjs'
import { renderFeed, renderPage, renderSummary } from '../src/render.mjs'
import { syncAlerts } from '../src/alerts.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'public')
const LOCAL_HISTORY = path.join(ROOT, 'data', 'history.json')
const withChecks = !process.argv.includes('--no-checks')

const fetchJson = async (url, ms = 10_000) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'Cache-Control': 'no-cache' } })
  return { status: res.status, body: res.status === 200 ? await res.json() : null }
}

/**
 * The live history, or the local copy. Only a 404 (first publish) starts
 * from empty; any other failure stops the round so a hiccup never wipes
 * 90 days of history.
 */
const loadHistory = async () => {
  const url = process.env.STATUS_HISTORY_URL ?? (withChecks ? `${SITE.url}/history.json` : '')
  if (url) {
    const { status, body } = await fetchJson(`${url}?t=${Date.now()}`)
    if (status === 200 && body?.version === 1) return body
    if (status !== 404) throw new Error(`could not read the history at ${url} (HTTP ${status}); try again next round`)
  }
  if (existsSync(LOCAL_HISTORY)) return JSON.parse(await readFile(LOCAL_HISTORY, 'utf8'))
  return emptyHistory()
}

const loadUpstream = async () => {
  const notices = await Promise.all(
    UPSTREAM_FEEDS.map(async (feed) => {
      try {
        const { body } = await fetchJson(feed.url)
        return relevantUpstream(feed.name, feed.page, body)
      } catch {
        return [] // A provider's feed being down is not our outage.
      }
    })
  )
  return notices.flat()
}

const main = async () => {
  const now = new Date().toISOString()
  const incidents = validateIncidents(JSON.parse(await readFile(path.join(ROOT, 'incidents.json'), 'utf8')), COMPONENTS.map((c) => c.id))
  let history = await loadHistory()

  if (withChecks) {
    const results = Object.fromEntries(await Promise.all(COMPONENTS.map(async (c) => [c.id, await runCheck(c)])))
    const round = recordRound(history, results, now, maintenanceComponents(incidents.incidents, now))
    history = round.history
    for (const [id, r] of Object.entries(results)) console.log(`${id.padEnd(8)} ${r.state.padEnd(12)} ${String(r.ms).padStart(6)} ms ${r.detail}`)
    await syncAlerts(round, { env: process.env })
  }

  const upstream = withChecks ? await loadUpstream() : []
  const data = { history, incidents, upstream, now }

  await mkdir(OUT, { recursive: true })
  await mkdir(path.dirname(LOCAL_HISTORY), { recursive: true })
  await writeFile(path.join(OUT, 'index.html'), renderPage(data))
  await writeFile(path.join(OUT, 'summary.json'), JSON.stringify(renderSummary(data), null, 2))
  await writeFile(path.join(OUT, 'feed.xml'), renderFeed(data))
  await writeFile(path.join(OUT, 'history.json'), JSON.stringify(history))
  await writeFile(LOCAL_HISTORY, JSON.stringify(history, null, 2))
  await writeFile(path.join(OUT, 'CNAME'), `${new URL(SITE.url).host}\n`)
  await writeFile(path.join(OUT, '.nojekyll'), '')
  for (const f of ['style.css', 'app.js', 'favicon.svg']) await copyFile(path.join(ROOT, 'static', f), path.join(OUT, f))
  console.log(`status: ${renderSummary(data).status}; wrote ${path.relative(ROOT, OUT)}/`)
}

main().catch((e) => {
  console.error(e.message ?? e)
  process.exit(1)
})
