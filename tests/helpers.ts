import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test'

export const API = (process.env.API_BASE_URL || process.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
export type RoleKey = 'admin' | 'auditor' | 'technician'

/** Credentials come only from EVAL_* env vars; nothing is embedded in the repo. */
export function creds(role: RoleKey) {
  const k = role.toUpperCase()
  const username = process.env[`EVAL_${k}_USERNAME`] || `demo_${role}`
  const password = process.env[`EVAL_${k}_PASSWORD`]
  if (!password) throw new Error(`EVAL_${k}_PASSWORD is not set (see README "Running the tests").`)
  return { username, password }
}

// One API session per role for the whole run keeps the suite well under the API's per-IP login
// throttle. Tests that revoke a session ask for a fresh one.
const tokenCache = new Map<RoleKey, string>()

export async function apiLogin(request: APIRequestContext, role: RoleKey, opts: { fresh?: boolean } = {}): Promise<string> {
  const cached = tokenCache.get(role)
  if (cached && !opts.fresh) return cached
  const r = await request.post(`${API}/api/auth/login/`, { data: creds(role) })
  expect(r.status(), `API login as ${role}`).toBe(200)
  const token = (await r.json()).token
  if (!opts.fresh) tokenCache.set(role, token)
  return token
}

export const auth = (token: string) => ({ Authorization: `Token ${token}` })

export async function apiGet<T = any>(request: APIRequestContext, token: string, path: string): Promise<T> {
  const r = await request.get(`${API}${path}`, { headers: auth(token) })
  expect(r.ok(), `GET ${path} -> ${r.status()}`).toBeTruthy()
  return r.json()
}

/** Opens the app already signed in (token injected) so tests don't burn the login throttle. */
export async function signedInPage(browser: Browser, request: APIRequestContext, role: RoleKey, path = '/',
  opts: { freezeTimers?: boolean; fresh?: boolean } = {}): Promise<Page> {
  const token = await apiLogin(request, role, { fresh: opts.fresh })
  const context = await browser.newContext()
  await context.addInitScript(t => localStorage.setItem('wh_token', t), token)
  const page = await context.newPage()
  if (opts.freezeTimers) await page.clock.install() // background polling only runs when the test advances time
  await page.goto(path)
  await expect(page.getByTestId('current-role')).toHaveText(role)
  return page
}

export async function freeLocations(request: APIRequestContext, token: string): Promise<string[]> {
  const w = await apiGet(request, token, '/api/warehouse/')
  return w.locations.filter((l: any) => l.kind === 'storage' && !l.pallet).map((l: any) => l.code)
}

export async function requireFree(request: APIRequestContext, token: string, n = 1): Promise<string[]> {
  const free = await freeLocations(request, token)
  expect(free.length, `need ${n} free storage location(s) for this test; unload some pallets first`).toBeGreaterThanOrEqual(n)
  return free
}

export const uniq = (prefix = 'E2E') =>
  `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`.toUpperCase()

export async function apiLoad(request: APIRequestContext, token: string, location: string, over: Record<string, unknown> = {}) {
  const id = uniq()
  return request.post(`${API}/api/pallets/`, {
    headers: auth(token),
    data: { pallet_number: id, barcode: `BC${id}`, product: 'E2E widgets', quantity: 3, location, ...over },
  })
}

/** Best-effort cleanup: unload any pallet still at these locations that this suite created. */
export async function cleanup(request: APIRequestContext, token: string, palletNumbers: string[]) {
  if (!palletNumbers.length) return
  const w = await apiGet(request, token, '/api/warehouse/')
  for (const l of w.locations) {
    if (l.pallet && palletNumbers.includes(l.pallet.pallet_number)) {
      await request.post(`${API}/api/pallets/${l.pallet.id}/unload/`, { headers: auth(token) })
    }
  }
}
