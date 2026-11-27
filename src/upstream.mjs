// Google's status feeds (Firebase and Google Cloud dashboards). Same JSON
// shape: [{id, begin, end, external_desc, affected_products: [{title}],
// currently_affected_locations?: [{id}], uri, most_recent_update}].

import { UPSTREAM_LOCATIONS, UPSTREAM_PRODUCTS } from './config.mjs'

const lower = (s) => String(s ?? '').toLowerCase()

/** Ongoing Google incidents that can affect us, as notices. */
export const relevantUpstream = (feedName, feedPage, incidents) => {
  if (!Array.isArray(incidents)) return []
  const notices = []
  for (const inc of incidents) {
    if (inc?.end) continue
    const products = (inc.affected_products ?? []).map((p) => p.title).filter((t) => t in UPSTREAM_PRODUCTS)
    if (products.length === 0) continue
    const locations = (inc.currently_affected_locations ?? []).map((l) => lower(l.id ?? l.title))
    // The Firebase feed lists no locations: treat it as possibly global.
    const ours = locations.length === 0 || locations.some((l) => UPSTREAM_LOCATIONS.includes(l))
    if (!ours) continue
    notices.push({
      source: feedName,
      title: String(inc.external_desc ?? 'Google is investigating an issue').split('\n')[0].slice(0, 300),
      products,
      components: [...new Set(products.flatMap((p) => UPSTREAM_PRODUCTS[p]))],
      since: inc.begin ?? inc.created ?? null,
      url: inc.uri ? new URL(inc.uri, feedPage).toString() : feedPage,
    })
  }
  return notices
}
