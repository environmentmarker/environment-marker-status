// What the status page watches. Each component is something a customer
// notices on its own; the check is how a customer would reach it.

export const SITE = {
  title: 'Environment Marker status',
  url: 'https://status.environmentmarker.io',
  product: 'https://environmentmarker.io',
  help: 'https://environmentmarker.io/help',
  availabilityDoc: 'https://environmentmarker.io/docs/availability',
  supportEmail: 'contact@environmentmarker.io',
}

/** Days of history kept and shown. */
export const HISTORY_DAYS = 90
/** A response slower than this counts as degraded (still up). */
export const SLOW_MS = 3000
/** A check gives up after this long. */
export const TIMEOUT_MS = 10_000
/** The page warns that checks are late when the last one is older than this. */
export const STALE_AFTER_MS = 30 * 60_000

const FUNCTIONS = process.env.STATUS_FUNCTIONS_URL || 'https://us-central1-environment-marker-app.cloudfunctions.net'

export const COMPONENTS = [
  {
    id: 'app',
    name: 'Web app',
    description: 'app.environmentmarker.io: teams, projects, rules, members and billing.',
    check: { type: 'http', url: process.env.STATUS_APP_URL || 'https://app.environmentmarker.io/', expectText: '<div id="root">' },
  },
  {
    id: 'signin',
    name: 'Sign-in',
    description: 'Signing in to the web app with e-mail, Google, Microsoft or GitHub.',
    // Asks Firebase Authentication how an address signs in, like the sign-in
    // page does. Needs the web app's public API key (FIREBASE_WEB_API_KEY).
    check: { type: 'auth', project: process.env.STATUS_FIREBASE_PROJECT || 'environment-marker-app' },
  },
  {
    id: 'api',
    name: 'Extension sync and API',
    description: 'Team rules reaching the browser extension, and every change made in the web app.',
    check: { type: 'health', url: `${FUNCTIONS}/health` },
  },
  {
    id: 'site',
    name: 'Website and help center',
    description: 'environmentmarker.io, the docs and the contact form.',
    check: { type: 'http', url: process.env.STATUS_SITE_URL || 'https://environmentmarker.io/help', expectText: 'How can we help?' },
  },
]

/**
 * Google's own status feeds. A Google incident is shown as a notice when it
 * is ongoing, touches a product we use and a location we run in (or is
 * global). It never changes a component's color: our own checks do that.
 */
export const UPSTREAM_FEEDS = [
  { name: 'Firebase', url: 'https://status.firebase.google.com/incidents.json', page: 'https://status.firebase.google.com' },
  { name: 'Google Cloud', url: 'https://status.cloud.google.com/incidents.json', page: 'https://status.cloud.google.com' },
]

/** Google product title -> our components it can affect. */
export const UPSTREAM_PRODUCTS = {
  'Hosting': ['app', 'site'],
  'Authentication': ['signin'],
  'Identity Platform': ['signin'],
  'Cloud Firestore': ['api', 'app'],
  'Cloud Functions': ['api'],
  'Cloud Run functions': ['api'],
  'Cloud Run': ['api'],
  'Google Cloud Storage': ['app'],
  'Extensions': ['api'],
}

/** Regions we run in. "global" and US multi-regions always count. */
export const UPSTREAM_LOCATIONS = ['us-east1', 'us-central1', 'global', 'nam5', 'us', 'multi-region: us']

/** Shown as links: providers we depend on but can't check ourselves. */
export const PROVIDERS = [
  { name: 'Google Cloud', what: 'Database and server functions', url: 'https://status.cloud.google.com' },
  { name: 'Firebase', what: 'Web app hosting and sign-in', url: 'https://status.firebase.google.com' },
  { name: 'Stripe', what: 'Payments and invoices', url: 'https://status.stripe.com' },
  { name: 'Amazon SES', what: 'Sign-in, invitation and support e-mails', url: 'https://health.aws.amazon.com/health/status' },
]
