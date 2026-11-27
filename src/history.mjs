// Uptime history: per component, one bucket per UTC day with the number of
// checks and how many found the service up (degraded counts as up). Checks
// that fall in an announced maintenance window are left out, as in most
// SLAs. Outages found by the checks are kept as events, so they show in the
// history even before anyone writes an incident.

import { HISTORY_DAYS } from './config.mjs'

export const emptyHistory = () => ({ version: 1, updatedAt: null, components: {}, events: [] })

export const dayOf = (iso) => iso.slice(0, 10)

const MAX_EVENTS = 200

/**
 * Adds one round of results. Returns {history, opened, closed}: the outage
 * events that started or ended in this round, for alerts.
 *
 * results: {[componentId]: {state, ms, detail}}
 * inMaintenance: Set of component ids under announced maintenance now.
 */
export const recordRound = (previous, results, nowIso, inMaintenance = new Set()) => {
  const history = structuredClone(previous ?? emptyHistory())
  history.components ??= {}
  history.events ??= []
  const day = dayOf(nowIso)
  const opened = []
  const closed = []

  for (const [id, result] of Object.entries(results)) {
    const c = (history.components[id] ??= { days: {}, last: null })
    if (result.state !== 'unknown' && !inMaintenance.has(id)) {
      const bucket = (c.days[day] ??= { total: 0, up: 0, degraded: 0 })
      bucket.total += 1
      if (result.state !== 'outage') bucket.up += 1
      if (result.state === 'degraded') bucket.degraded += 1
    }
    c.last = { state: result.state, at: nowIso, ms: result.ms }

    const open = history.events.find((e) => e.component === id && !e.end)
    if (result.state === 'outage' && !open && !inMaintenance.has(id)) {
      const event = { component: id, start: nowIso, end: null }
      history.events.push(event)
      opened.push(event)
    } else if (result.state !== 'outage' && result.state !== 'unknown' && open) {
      open.end = nowIso
      closed.push(open)
    }
  }

  history.updatedAt = nowIso
  return { history: prune(history, nowIso), opened, closed }
}

/** Drops days and closed events older than the history window. */
export const prune = (history, nowIso) => {
  const cutoff = new Date(Date.parse(nowIso) - HISTORY_DAYS * 86_400_000).toISOString()
  const cutDay = dayOf(cutoff)
  for (const c of Object.values(history.components)) {
    for (const d of Object.keys(c.days)) if (d < cutDay) delete c.days[d]
  }
  history.events = history.events.filter((e) => !e.end || e.end >= cutoff).slice(-MAX_EVENTS)
  return history
}

/** The last `days` UTC days, oldest first, ending today. */
export const lastDays = (nowIso, days = HISTORY_DAYS) => {
  const today = Date.parse(`${dayOf(nowIso)}T00:00:00Z`)
  return Array.from({ length: days }, (_, i) => new Date(today - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

/** Percent of checks that found the component up, or null without data. */
export const uptime = (component, days) => {
  let total = 0
  let up = 0
  for (const d of days) {
    const b = component?.days?.[d]
    if (b) { total += b.total; up += b.up }
  }
  return total === 0 ? null : (up / total) * 100
}

/** Formats an uptime percent without rounding up to a false 100%. */
export const formatUptime = (pct) => {
  if (pct === null) return 'No data'
  if (pct === 100) return '100%'
  const floored = Math.floor(pct * 100) / 100
  return `${floored.toFixed(2)}%`
}
