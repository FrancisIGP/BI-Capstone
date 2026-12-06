// Loads a PSA / World Bank dataset group.
// It asks the warehouse API first (/api/psa/<group>, served from MySQL) and falls back to the
// static snapshot in public/data/<group>.json when the API is missing, slow or returns anything
// unexpected. So the site keeps working before the database rollout, and on a laptop without a backend.
const GROUPS = ['worldbank', 'national', 'regional', 'cpi', 'household', 'expenditure']
const API_TIMEOUT_MS = 6000

const staticUrl = (group) => `${import.meta.env.BASE_URL}data/${group}.json`
const looksValid = (d) => Array.isArray(d) && d.length > 0 && d.every((t) => t && typeof t.id === 'string' && Array.isArray(t.rows))

export async function psaFetch(group, init = {}) {
  if (!GROUPS.includes(group)) return fetch(staticUrl(group), init)
  const controller = new AbortController()
  const abort = () => controller.abort()
  init.signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, API_TIMEOUT_MS)
  try {
    const response = await fetch(`/api/psa/${group}`, { signal: controller.signal, headers: { Accept: 'application/json' } })
    if (response.ok && /json/i.test(response.headers.get('content-type') || '') && looksValid(await response.clone().json())) {
      return response
    }
  } catch (error) {
    if (init.signal?.aborted) throw error
  } finally {
    clearTimeout(timer)
  }
  return fetch(staticUrl(group), init)
}
