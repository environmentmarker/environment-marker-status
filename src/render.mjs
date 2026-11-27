// Turns the data into the files GitHub Pages serves: the page, a small JSON
// summary for the website and the web app, and an Atom feed to subscribe to.
// Pure: same input, same output (tests compare against it).

import { COMPONENTS, HISTORY_DAYS, PROVIDERS, SITE, STALE_AFTER_MS } from './config.mjs'
import { formatUptime, lastDays, uptime } from './history.mjs'
import { OVERALL, STATUS_LABELS, componentStates, isActive, latest, maintenancePhase, overallStatus } from './incidents.mjs'

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Plain text with **bold** and [links](https://...), nothing else. */
export const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')

const STATE_LABEL = {
  operational: 'Operational',
  degraded: 'Degraded',
  outage: 'Outage',
  maintenance: 'Maintenance',
  unknown: 'No data',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Nov 27, 2026, 14:05 UTC". The page's script swaps in local time. */
export const utcText = (iso) => {
  const d = new Date(iso)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${hh}:${mm} UTC`
}

const time = (iso) => `<time datetime="${esc(iso)}" data-local>${esc(utcText(iso))}</time>`

const dayText = (day) => {
  const [y, m, d] = day.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}, ${y}`
}

const durationText = (ms) => {
  const min = Math.max(1, Math.round(ms / 60_000))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const rest = min % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

/** Bar color for one day. */
export const dayTone = (bucket) => {
  if (!bucket || bucket.total === 0) return 'none'
  const pct = (bucket.up / bucket.total) * 100
  if (pct >= 99.9) return bucket.degraded > bucket.total / 4 ? 'warn' : 'ok'
  if (pct >= 99) return 'warn'
  return 'bad'
}

const bars = (component, days) =>
  days
    .map((day, i) => {
      const b = component?.days?.[day]
      const tone = dayTone(b)
      const tip = b ? `${dayText(day)}: ${formatUptime((b.up / b.total) * 100)} up` : `${dayText(day)}: no data`
      // The last 30 days stay on small screens.
      return `<span class="bar bar--${tone}${i < days.length - 30 ? ' bar--old' : ''}" title="${esc(tip)}"></span>`
    })
    .join('')

const componentRow = (c, state, hist, days) => {
  const pct = uptime(hist, days)
  return `
      <li class="component">
        <div class="component__head">
          <div>
            <h3 class="component__name">${esc(c.name)}</h3>
            <p class="component__desc">${esc(c.description)}</p>
          </div>
          <span class="state state--${state}"><span class="dot" aria-hidden="true"></span>${STATE_LABEL[state]}</span>
        </div>
        <div class="bars" aria-hidden="true">${bars(hist, days)}</div>
        <div class="bars__legend">
          <span><span class="bars__long">${HISTORY_DAYS} days ago</span><span class="bars__short">30 days ago</span></span>
          <span>${esc(formatUptime(pct))} uptime over ${HISTORY_DAYS} days</span>
          <span>Today</span>
        </div>
      </li>`
}

const componentNames = (ids) => ids.map((id) => COMPONENTS.find((c) => c.id === id)?.name ?? id).join(', ')

const incidentCard = (inc, now, { open = false } = {}) => {
  const { updates } = latest(inc)
  const maint = inc.impact === 'maintenance'
  const phase = maint ? maintenancePhase(inc, now) : null
  const window = maint ? `<p class="incident__window">${time(inc.scheduledStart)} to ${time(inc.scheduledEnd)}</p>` : ''
  return `
      <article class="incident incident--${maint ? 'maintenance' : inc.impact}${open ? ' incident--open' : ''}" id="${esc(inc.id)}">
        <h3 class="incident__title"><a href="#${esc(inc.id)}">${esc(inc.title)}</a></h3>
        <p class="incident__meta">${maint ? `Maintenance, ${esc(phase.replace('_', ' '))}` : inc.impact === 'major' ? 'Major impact' : 'Minor impact'} · Affects ${esc(componentNames(inc.components))}</p>
        ${window}
        <ol class="updates">
          ${updates
            .map((u) => `<li><strong>${esc(STATUS_LABELS[u.status])}</strong> · ${time(u.at)}<p>${inline(u.text)}</p></li>`)
            .join('\n          ')}
        </ol>
      </article>`
}

/** Everything the page and the summary need, computed once. */
export const viewModel = ({ history, incidents, upstream, now }) => {
  const list = incidents?.incidents ?? []
  const states = componentStates(COMPONENTS, history, list, now)
  const overall = overallStatus(states)
  const active = list.filter((i) => i.impact !== 'maintenance' && isActive(i, now))
  const maintenanceNow = list.filter((i) => i.impact === 'maintenance' && maintenancePhase(i, now) === 'in_progress')
  const upcoming = list
    .filter((i) => i.impact === 'maintenance' && maintenancePhase(i, now) === 'upcoming')
    .sort((a, b) => Date.parse(a.scheduledStart) - Date.parse(b.scheduledStart))
  const cutoff = Date.parse(now) - HISTORY_DAYS * 86_400_000
  const past = list
    .filter((i) => !active.includes(i) && !maintenanceNow.includes(i) && !upcoming.includes(i))
    .filter((i) => Date.parse(latest(i).updates[0].at) >= cutoff)
    .sort((a, b) => Date.parse(latest(b).startedAt) - Date.parse(latest(a).startedAt))
  // Outages the checks found that no written incident covers.
  const detected = (history?.events ?? [])
    .filter((e) => Date.parse(e.end ?? now) >= cutoff)
    .filter((e) => !list.some((i) => i.components.includes(e.component) && overlaps(i, e, now)))
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  return { states, overall, active, maintenanceNow, upcoming, past, detected, upstream: upstream ?? [], updatedAt: history?.updatedAt ?? null }
}

const overlaps = (incident, event, now) => {
  const { updates, startedAt } = latest(incident)
  const start = Date.parse(startedAt) - 30 * 60_000
  const end = Date.parse(incident.scheduledEnd ?? (isActive(incident, now) ? now : updates[0].at)) + 30 * 60_000
  return Date.parse(event.start) <= end && Date.parse(event.end ?? now) >= start
}

export const renderPage = ({ history, incidents, upstream, now }) => {
  const vm = viewModel({ history, incidents, upstream, now })
  const days = lastDays(now)
  const banner = OVERALL[vm.overall]
  const updated = vm.updatedAt
    ? `Last checked ${time(vm.updatedAt)}. Checks run about every 5 minutes.`
    : 'No checks have run yet.'

  const notices = [
    ...vm.active.map((i) => incidentCard(i, now, { open: true })),
    ...vm.maintenanceNow.map((i) => incidentCard(i, now, { open: true })),
  ].join('')

  const upstreamBlock = vm.upstream.length
    ? `
    <section class="block" aria-labelledby="upstream-title">
      <h2 id="upstream-title">Reported by our providers</h2>
      <p class="muted">Google reports these issues in services we use. Our own checks above show whether you are affected.</p>
      <ul class="upstream">
        ${vm.upstream
          .map((n) => `<li><a href="${esc(n.url)}">${esc(n.source)}: ${esc(n.products.join(', '))}</a><span>${esc(n.title)}</span>${n.since ? `<span class="muted">Since ${time(n.since)}</span>` : ''}</li>`)
          .join('\n        ')}
      </ul>
    </section>`
    : ''

  const upcomingBlock = vm.upcoming.length
    ? `
    <section class="block" aria-labelledby="upcoming-title">
      <h2 id="upcoming-title">Scheduled maintenance</h2>
      ${vm.upcoming.map((i) => incidentCard(i, now)).join('')}
    </section>`
    : ''

  const pastItems = [
    ...vm.past.map((i) => ({ at: latest(i).startedAt, html: incidentCard(i, now) })),
    ...vm.detected.map((e) => ({
      at: e.start,
      html: `
      <article class="incident incident--detected">
        <h3 class="incident__title">${esc(componentNames([e.component]))} ${e.end ? 'was' : 'is'} unavailable</h3>
        <p class="incident__meta">Found by our checks · ${time(e.start)}${e.end ? `, for ${durationText(Date.parse(e.end) - Date.parse(e.start))}` : ', ongoing'}</p>
      </article>`,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(banner.label)} · ${esc(SITE.title)}</title>
  <meta name="description" content="Live status of Environment Marker: the web app, sign-in, extension sync and the website, with ${HISTORY_DAYS} days of uptime and incident history.">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/atom+xml" title="${esc(SITE.title)}" href="/feed.xml">
  <link rel="stylesheet" href="/style.css">
  <meta name="em-updated-at" content="${esc(vm.updatedAt ?? '')}">
  <meta name="em-stale-after-ms" content="${STALE_AFTER_MS}">
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="top">
    <div class="wrap top__row">
      <a class="brand" href="/"><img src="/favicon.svg" alt="" width="28" height="28"><span>Environment Marker <span class="brand__status">Status</span></span></a>
      <nav aria-label="Links"><a href="${esc(SITE.help)}">Help center</a><a href="/feed.xml">Subscribe</a></nav>
    </div>
  </header>
  <main id="main" class="wrap">
    <div class="banner banner--${banner.tone}" role="status">
      <h1>${esc(banner.label)}</h1>
      <p>${updated}</p>
      <p class="banner__stale" hidden>Our checks are running late, so this page may be out of date.</p>
    </div>
${notices}
${upcomingBlock}
    <section class="block" aria-labelledby="components-title">
      <h2 id="components-title">Services</h2>
      <p class="muted">Labels in the browser extension keep working during an outage: they use the rules the extension already has, for up to 7 days. <a href="${esc(SITE.availabilityDoc)}">How we keep Environment Marker available</a></p>
      <ul class="components">${COMPONENTS.map((c) => componentRow(c, vm.states[c.id], history?.components?.[c.id], days)).join('')}
      </ul>
    </section>
${upstreamBlock}
    <section class="block" aria-labelledby="history-title">
      <h2 id="history-title">Past incidents</h2>
      ${pastItems.length ? pastItems.map((p) => p.html).join('') : `<p class="muted">No incidents in the last ${HISTORY_DAYS} days.</p>`}
    </section>

    <section class="block" aria-labelledby="providers-title">
      <h2 id="providers-title">Providers we depend on</h2>
      <ul class="providers">
        ${PROVIDERS.map((p) => `<li><a href="${esc(p.url)}">${esc(p.name)}</a><span>${esc(p.what)}</span></li>`).join('\n        ')}
      </ul>
    </section>
  </main>
  <footer class="foot">
    <div class="wrap">
      <p>Something wrong that isn’t listed here? <a href="${esc(SITE.help)}">Tell us in the help center</a> or write to <a href="mailto:${esc(SITE.supportEmail)}">${esc(SITE.supportEmail)}</a>.</p>
      <p class="muted">Times are shown in your time zone. This page is hosted outside our main infrastructure, so it stays up when we don’t.</p>
    </div>
  </footer>
  <script src="/app.js" defer></script>
</body>
</html>
`
}

/**
 * Small JSON for the website and the web app (CORS is open on GitHub
 * Pages). Stable contract: keep the field names.
 */
export const renderSummary = ({ history, incidents, upstream, now }) => {
  const vm = viewModel({ history, incidents, upstream, now })
  return {
    status: vm.overall,
    description: OVERALL[vm.overall].label,
    updatedAt: vm.updatedAt,
    page: SITE.url,
    components: COMPONENTS.map((c) => ({ id: c.id, name: c.name, status: vm.states[c.id] })),
    incidents: vm.active.map((i) => ({ id: i.id, title: i.title, impact: i.impact, status: latest(i).status, url: `${SITE.url}/#${i.id}` })),
    maintenance: [...vm.maintenanceNow, ...vm.upcoming].map((i) => ({
      id: i.id,
      title: i.title,
      status: maintenancePhase(i, now),
      scheduledStart: i.scheduledStart,
      scheduledEnd: i.scheduledEnd,
      url: `${SITE.url}/#${i.id}`,
    })),
  }
}

/** Atom feed: one entry per incident or maintenance, updated with it. */
export const renderFeed = ({ incidents, now }) => {
  const list = [...(incidents?.incidents ?? [])].sort((a, b) => Date.parse(latest(b).updates[0].at) - Date.parse(latest(a).updates[0].at))
  const updated = list.length ? latest(list[0]).updates[0].at : now
  const entries = list
    .slice(0, 50)
    .map((i) => {
      const { updates } = latest(i)
      const body = updates.map((u) => `<p><strong>${esc(STATUS_LABELS[u.status])}</strong> (${esc(utcText(u.at))}): ${inline(u.text)}</p>`).join('')
      return `  <entry>
    <id>${esc(SITE.url)}/#${esc(i.id)}</id>
    <title>${esc(i.title)}</title>
    <link href="${esc(SITE.url)}/#${esc(i.id)}"/>
    <updated>${esc(new Date(updates[0].at).toISOString())}</updated>
    <content type="html">${esc(body)}</content>
  </entry>`
    })
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${esc(SITE.url)}/</id>
  <title>${esc(SITE.title)}</title>
  <link href="${esc(SITE.url)}/"/>
  <link rel="self" href="${esc(SITE.url)}/feed.xml"/>
  <updated>${esc(new Date(updated).toISOString())}</updated>
${entries}
</feed>
`
}
