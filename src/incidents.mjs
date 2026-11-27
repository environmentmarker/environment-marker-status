// Incidents and maintenance written by people (incidents.json), and the
// overall status that comes from them plus the checks.

export const INCIDENT_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved']
export const MAINTENANCE_STATUSES = ['scheduled', 'in_progress', 'completed']
export const IMPACTS = ['minor', 'major', 'maintenance']

export const STATUS_LABELS = {
  investigating: 'Investigating',
  identified: 'Identified',
  monitoring: 'Monitoring',
  resolved: 'Resolved',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
}

/** Throws with every problem found, so a bad edit fails the workflow loudly. */
export const validateIncidents = (data, componentIds) => {
  const problems = []
  const ids = new Set()
  for (const [i, inc] of (data?.incidents ?? []).entries()) {
    const where = `incidents[${i}]${inc?.id ? ` (${inc.id})` : ''}`
    if (!inc?.id || !/^[a-z0-9-]+$/.test(inc.id)) problems.push(`${where}: id must be lower-case letters, digits and dashes`)
    if (ids.has(inc?.id)) problems.push(`${where}: duplicate id`)
    ids.add(inc?.id)
    if (!inc?.title) problems.push(`${where}: title is required`)
    if (!IMPACTS.includes(inc?.impact)) problems.push(`${where}: impact must be one of ${IMPACTS.join(', ')}`)
    for (const c of inc?.components ?? []) if (!componentIds.includes(c)) problems.push(`${where}: unknown component "${c}"`)
    if (!inc?.components?.length) problems.push(`${where}: list at least one component`)
    const allowed = inc?.impact === 'maintenance' ? MAINTENANCE_STATUSES : INCIDENT_STATUSES
    if (!inc?.updates?.length) problems.push(`${where}: add at least one update`)
    for (const [j, u] of (inc?.updates ?? []).entries()) {
      if (!allowed.includes(u?.status)) problems.push(`${where}.updates[${j}]: status must be one of ${allowed.join(', ')}`)
      if (Number.isNaN(Date.parse(u?.at))) problems.push(`${where}.updates[${j}]: "at" must be an ISO date with time zone`)
      if (!u?.text) problems.push(`${where}.updates[${j}]: text is required`)
    }
    if (inc?.impact === 'maintenance') {
      if (Number.isNaN(Date.parse(inc?.scheduledStart)) || Number.isNaN(Date.parse(inc?.scheduledEnd))) {
        problems.push(`${where}: maintenance needs scheduledStart and scheduledEnd`)
      } else if (Date.parse(inc.scheduledEnd) <= Date.parse(inc.scheduledStart)) {
        problems.push(`${where}: scheduledEnd must be after scheduledStart`)
      }
    }
  }
  if (problems.length) throw new Error(`incidents.json is not valid:\n- ${problems.join('\n- ')}`)
  return data
}

const byTime = (a, b) => Date.parse(a.at) - Date.parse(b.at)

/** Updates newest first, and the status of the latest one. */
export const latest = (incident) => {
  const updates = [...incident.updates].sort(byTime).reverse()
  return { updates, status: updates[0].status, startedAt: incident.scheduledStart ?? [...updates].reverse()[0].at }
}

/**
 * Where a maintenance stands now. A "completed" update ends it early; an
 * "in_progress" update starts it early; otherwise the window decides.
 */
export const maintenancePhase = (incident, now) => {
  const { status } = latest(incident)
  if (status === 'completed') return 'completed'
  if (status === 'in_progress') return 'in_progress'
  const t = Date.parse(now)
  if (t < Date.parse(incident.scheduledStart)) return 'upcoming'
  if (t <= Date.parse(incident.scheduledEnd)) return 'in_progress'
  return 'completed'
}

export const isActive = (incident, now) =>
  incident.impact === 'maintenance'
    ? maintenancePhase(incident, now) === 'in_progress'
    : latest(incident).status !== 'resolved'

const RANK = { operational: 0, unknown: 0, maintenance: 1, degraded: 2, outage: 3 }
const worse = (a, b) => (RANK[b] > RANK[a] ? b : a)

/**
 * Each component's state: the worst of its last check and any active
 * incident on it. During announced maintenance a failed check is expected,
 * so the component shows "maintenance"; an incident on top of it still wins.
 */
export const componentStates = (components, history, incidents, now) => {
  const states = {}
  for (const c of components) {
    let state = history?.components?.[c.id]?.last?.state ?? 'unknown'
    const active = incidents.filter((i) => i.components.includes(c.id) && isActive(i, now))
    if (active.some((i) => i.impact === 'maintenance')) state = 'maintenance'
    for (const i of active) {
      if (i.impact === 'major') state = worse(state === 'maintenance' ? 'operational' : state, 'outage')
      if (i.impact === 'minor') state = worse(state === 'maintenance' ? 'operational' : state, 'degraded')
    }
    states[c.id] = state
  }
  return states
}

export const OVERALL = {
  operational: { label: 'All systems operational', tone: 'ok' },
  degraded: { label: 'Some systems are slow or partly unavailable', tone: 'warn' },
  partial_outage: { label: 'Partial outage', tone: 'bad' },
  major_outage: { label: 'Major outage', tone: 'bad' },
  maintenance: { label: 'Maintenance in progress', tone: 'info' },
  unknown: { label: 'Status not checked yet', tone: 'muted' },
}

/** One word for the whole product, from the component states. */
export const overallStatus = (states) => {
  const values = Object.values(states)
  if (values.length === 0 || values.every((s) => s === 'unknown')) return 'unknown'
  const outages = values.filter((s) => s === 'outage').length
  if (outages > 0) return outages >= Math.ceil(values.length / 2) ? 'major_outage' : 'partial_outage'
  if (values.includes('degraded')) return 'degraded'
  if (values.includes('maintenance')) return 'maintenance'
  return 'operational'
}

/** Components under maintenance right now: their checks don't count. */
export const maintenanceComponents = (incidents, now) =>
  new Set(incidents.filter((i) => i.impact === 'maintenance' && maintenancePhase(i, now) === 'in_progress').flatMap((i) => i.components))
