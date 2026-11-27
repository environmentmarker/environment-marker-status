// Small touches on top of the static page: times in the visitor's zone, a
// warning when the checks are late, and a refresh every 2 minutes while the
// tab is visible. The page works without it.
(function () {
  var fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  document.querySelectorAll('time[data-local]').forEach(function (el) {
    var d = new Date(el.getAttribute('datetime'))
    if (isNaN(d)) return
    el.title = el.textContent
    el.textContent = fmt.format(d)
  })

  var updated = document.querySelector('meta[name="em-updated-at"]')
  var staleAfter = Number(document.querySelector('meta[name="em-stale-after-ms"]').content)
  var at = updated && Date.parse(updated.content)
  if (at && Date.now() - at > staleAfter) {
    var note = document.querySelector('.banner__stale')
    if (note) note.hidden = false
  }

  setInterval(function () {
    if (document.visibilityState === 'visible') location.reload()
  }, 120000)
})()
