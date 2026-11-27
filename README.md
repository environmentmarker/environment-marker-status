# status.environmentmarker.io

Public status page for Environment Marker. A GitHub Actions workflow checks
the services about every 5 minutes and publishes a static page to GitHub
Pages. It runs outside Google Cloud on purpose: when Firebase has a problem,
this page still loads and says so.

No dependencies: Node 20 or newer.

## What it checks

| Component | Check |
|---|---|
| Web app | `GET https://app.environmentmarker.io/` returns the app shell |
| Sign-in | Firebase Authentication answers `accounts:createAuthUri` (needs `FIREBASE_WEB_API_KEY`) |
| Extension sync and API | `GET .../health` (Functions) reads the database: `ok`, `degraded` (slow) or 503 |
| Website and help center | `GET https://environmentmarker.io/help` shows the help page |

- A failed check is tried again 5 seconds later before it counts.
- A response slower than 3 s counts as degraded, which is still up.
- Uptime is the share of checks that found the service up, per UTC day, over
  90 days. Checks inside announced maintenance windows don't count.
- Ongoing Google incidents (Firebase and Google Cloud status feeds) on the
  products and regions we use show as notices. They never change a color:
  our own checks do that.
- When a check finds an outage, the workflow opens a GitHub issue
  ("Outage: ...") and closes it when the service is back. Watch the
  repository to get these by e-mail.

## Commands

```
npm test                      unit tests
npm run check                 one real round: check, then build public/
npm run build                 build public/ without checking (after editing incidents.json)
node scripts/demo.mjs         build public/ with made-up data, to see every part of the page
node scripts/serve.mjs        preview public/ at http://localhost:4400
```

For a local round, skip the live history: `STATUS_HISTORY_URL= npm run check`.

## Posting an incident or maintenance

Edit `incidents.json` and push to `main`. The page updates in about a minute.

```json
{
  "incidents": [
    {
      "id": "2026-12-03-sync-delays",
      "title": "Team rules reach browsers late",
      "impact": "minor",
      "components": ["api"],
      "updates": [
        { "at": "2026-12-03T14:10:00Z", "status": "investigating", "text": "Some browsers get rule changes late. Labels already in the browser keep working." },
        { "at": "2026-12-03T14:40:00Z", "status": "resolved", "text": "Fixed. Rule changes arrive normally again." }
      ]
    },
    {
      "id": "2026-12-13-database-maintenance",
      "title": "Database maintenance",
      "impact": "maintenance",
      "components": ["api", "app"],
      "scheduledStart": "2026-12-13T01:00:00Z",
      "scheduledEnd": "2026-12-13T02:00:00Z",
      "updates": [
        { "at": "2026-12-08T09:00:00Z", "status": "scheduled", "text": "Changes in the web app may pause for up to 10 minutes. Labels keep working." }
      ]
    }
  ]
}
```

- `impact`: `minor` (slow or partly down), `major` (down) or `maintenance`.
- `components`: `app`, `signin`, `api`, `site`.
- Incident `status`: `investigating`, `identified`, `monitoring`, `resolved`.
- Maintenance `status`: `scheduled`, `in_progress`, `completed`. The window
  starts and ends it on its own; an update can start or end it early.
- Text accepts `**bold**` and `[links](https://...)`. Times are ISO with a
  time zone (`Z` for UTC).
- A mistake fails the workflow with the list of problems, and the page keeps
  the last good version.

Policy (docs article "Availability, maintenance and data location"):
announce planned maintenance at least 5 business days ahead, in the window
Sunday 01:00 to 05:00 UTC. Post a first update within 30 minutes of
confirming an incident, then at least every hour until it is resolved.

## Files it publishes

| Path | What |
|---|---|
| `/` | the page |
| `/summary.json` | `{status, description, updatedAt, components, incidents, maintenance}`, read by the help center |
| `/feed.xml` | Atom feed of incidents and maintenance |
| `/history.json` | uptime history; each round starts from the live copy, so checks make no commits |

`status` is one of `operational`, `degraded`, `partial_outage`,
`major_outage`, `maintenance`, `unknown`.

## Setup (once)

1. Create a public repository (for example `environmentmarker/environment-marker-status`)
   with the contents of this folder. Scheduled workflows and Pages are free on public repositories.
2. Settings > Pages > Source: **GitHub Actions**.
3. Settings > Secrets and variables > Actions > Variables: `FIREBASE_WEB_API_KEY`
   = the production web app's Firebase API key (public by design, the same one
   the web app ships). Without it, Sign-in shows "No data".
4. Create the label `outage` (Issues > Labels).
5. DNS: `CNAME status -> environmentmarker.github.io` (the account that owns
   the repository). Then Settings > Pages > Custom domain:
   `status.environmentmarker.io` and **Enforce HTTPS**.
6. Run the workflow once by hand (Actions > Status > Run workflow).

GitHub runs scheduled workflows on a best-effort basis (often every 5 to 15
minutes) and pauses them after 60 days without commits in the repository.
Post or edit anything in `incidents.json` at least every two months, or
re-enable the workflow when GitHub e-mails about it.
