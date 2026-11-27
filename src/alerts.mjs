// Tells the owner about outages the checks find: one GitHub issue per
// outage (GitHub e-mails the repository's watchers), closed with a comment
// when the service is back. Off unless STATUS_ALERTS=github-issues.

import { COMPONENTS, SITE } from './config.mjs'

const nameOf = (id) => COMPONENTS.find((c) => c.id === id)?.name ?? id
export const issueTitle = (id) => `Outage: ${nameOf(id)}`

export const syncAlerts = async ({ opened, closed }, { env, fetchImpl = fetch }) => {
  if (env.STATUS_ALERTS !== 'github-issues' || !env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) return { sent: 0 }
  if (!opened.length && !closed.length) return { sent: 0 }
  const api = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}`
  const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }
  let sent = 0
  for (const e of opened) {
    await fetchImpl(`${api}/issues`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: issueTitle(e.component),
        labels: ['outage'],
        body: `The status checks found **${nameOf(e.component)}** unavailable since ${e.start}.\n\nIf customers are affected, add an incident to \`incidents.json\` so the status page explains it. This issue closes when the checks pass again.\n\n${SITE.url}`,
      }),
    })
    sent += 1
  }
  if (closed.length) {
    const res = await fetchImpl(`${api}/issues?state=open&labels=outage&per_page=100`, { headers })
    const open = res.ok ? await res.json() : []
    for (const e of closed) {
      const issue = open.find((i) => i.title === issueTitle(e.component))
      if (!issue) continue
      await fetchImpl(`${api}/issues/${issue.number}/comments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ body: `Back up at ${e.end}. Outage lasted from ${e.start}.` }),
      })
      await fetchImpl(`${api}/issues/${issue.number}`, { method: 'PATCH', headers, body: JSON.stringify({ state: 'closed' }) })
      sent += 1
    }
  }
  return { sent }
}
