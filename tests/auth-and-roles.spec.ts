import { expect, test } from '@playwright/test'
import { API, apiLoad, apiLogin, auth, creds, requireFree, signedInPage } from './helpers'

test('wrong password is rejected with a visible message', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username').fill(creds('technician').username)
  await page.getByLabel('Password').fill('definitely-not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText(/invalid username or password/i)
  await expect(page).toHaveURL(/\/login$/)
})

test('login through the form, then logout returns to the login page', async ({ page }) => {
  const { username, password } = creds('auditor')
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/) // protected route redirects
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('current-user')).toHaveText(username)
  await expect(page.getByTestId('cell-A1')).toHaveAttribute('data-state', 'transfer')
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login$/)
})

const NAV = {
  admin: { Map: true, Shuttle: true, Dashboard: true, Users: true, load: true },
  technician: { Map: true, Shuttle: true, Dashboard: false, Users: false, load: true },
  auditor: { Map: true, Shuttle: true, Dashboard: true, Users: false, load: false },
} as const

for (const [role, expected] of Object.entries(NAV) as [keyof typeof NAV, (typeof NAV)[keyof typeof NAV]][]) {
  test(`${role}: UI shows exactly the features the role allows`, async ({ browser, request }) => {
    const page = await signedInPage(browser, request, role)
    const nav = page.getByRole('navigation', { name: 'Main' })
    for (const link of ['Map', 'Shuttle', 'Dashboard', 'Users'] as const) {
      await expect(nav.getByRole('link', { name: link })).toHaveCount(expected[link] ? 1 : 0)
    }
    await expect(page.getByRole('button', { name: 'Load pallet' })).toHaveCount(expected.load ? 1 : 0)
    if (!expected.Users) {
      await page.goto('/users') // deep link is still guarded
      await expect(page.getByRole('alert')).toContainText('does not have access')
    }
    await page.context().close()
  })
}

test('API enforces roles independently of the UI', async ({ request }) => {
  const auditor = await apiLogin(request, 'auditor')
  const tech = await apiLogin(request, 'technician')
  const [loc] = await requireFree(request, auditor)
  // auditor is read-only
  const r = await apiLoad(request, auditor, loc)
  expect(r.status()).toBe(403)
  const pallets = (await request.get(`${API}/api/warehouse/`, { headers: auth(auditor) }))
  const occupiedOne = (await pallets.json()).locations.find((l: any) => l.pallet)
  if (occupiedOne) {
    expect((await request.post(`${API}/api/pallets/${occupiedOne.pallet.id}/unload/`, { headers: auth(auditor) })).status()).toBe(403)
  }
  // technician cannot see audit dashboard or administer users
  expect((await request.get(`${API}/api/dashboard/`, { headers: auth(tech) })).status()).toBe(403)
  expect((await request.get(`${API}/api/users/`, { headers: auth(tech) })).status()).toBe(403)
  expect((await request.post(`${API}/api/users/`, { headers: auth(tech), data: { username: 'x', password: 'y', role: 'admin' } })).status()).toBe(403)
  // anonymous gets nothing
  expect((await request.get(`${API}/api/warehouse/`)).status()).toBe(401)
  // and the warehouse was not changed by the rejected load
  const w = await (await request.get(`${API}/api/warehouse/`, { headers: auth(auditor) })).json()
  expect(w.locations.find((l: any) => l.code === loc).pallet).toBeNull()
})
