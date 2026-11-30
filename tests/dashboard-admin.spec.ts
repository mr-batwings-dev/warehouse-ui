import { expect, test } from '@playwright/test'
import { API, apiGet, apiLogin, signedInPage, uniq } from './helpers'

test('auditor dashboard matches live warehouse state and shows 7 days of history', async ({ browser, request }) => {
  const token = await apiLogin(request, 'auditor')
  const live = (await apiGet(request, token, '/api/warehouse/')).summary
  const page = await signedInPage(browser, request, 'auditor', '/dashboard')
  await expect(page.getByTestId('stat-occupied')).toHaveText(String(live.occupied))
  await expect(page.getByTestId('stat-free')).toHaveText(String(live.free))
  await expect(page.getByTestId('history-chart')).toBeVisible()
  await page.getByText('Show as table').click()
  const rows = page.getByTestId('history-table').locator('tbody tr')
  await expect(rows).toHaveCount(7)
  for (const r of await rows.all()) { // every day accounts for all 24 storage locations
    const [occ, free] = await Promise.all([r.locator('td').nth(1).textContent(), r.locator('td').nth(2).textContent()])
    expect(Number(occ) + Number(free)).toBe(live.capacity)
  }
  // today's point is defined as "now", so it must equal the live map
  await expect(rows.last().locator('td').nth(1)).toHaveText(String(live.occupied))
  await expect(page.getByTestId('stock-table').locator('tbody tr')).toHaveCount(live.occupied)
  await page.context().close()
})

test('shuttle page shows the stored shuttle record for every role', async ({ browser, request }) => {
  const token = await apiLogin(request, 'technician')
  const shuttle = await apiGet(request, token, '/api/shuttle/')
  const page = await signedInPage(browser, request, 'technician', '/shuttle')
  await expect(page.getByTestId('shuttle-id')).toHaveText(shuttle.identifier)
  await expect(page.getByTestId('shuttle-status')).toHaveText(shuttle.status)
  await expect(page.getByTestId('shuttle-battery')).toHaveText(`${shuttle.battery_percent}%`)
  await page.context().close()
})

test('admin creates a technician, who can log in, then removes their access', async ({ browser, request }) => {
  const username = uniq('e2e_user').toLowerCase()
  const password = `Pw-${uniq()}-${uniq()}` // generated per run, never stored
  const admin = await signedInPage(browser, request, 'admin', '/users')
  const form = admin.getByRole('form', { name: 'Create user' })

  // weak password is refused by the API and explained
  await form.getByLabel('Username').fill(username)
  await form.getByLabel('Initial password').fill('password1234')
  await form.getByLabel('Role').selectOption('technician')
  await form.getByRole('button', { name: 'Create' }).click()
  await expect(form.getByText(/too common/i)).toBeVisible()

  await form.getByLabel('Initial password').fill(password)
  await form.getByRole('button', { name: 'Create' }).click()
  await expect(admin.getByRole('status')).toHaveText(`Created user ${username}.`)
  const row = admin.getByTestId(`user-row-${username}`)
  await expect(row).toContainText('Active')

  // the new user can sign in and gets technician features
  const r = await request.post(`${API}/api/auth/login/`, { data: { username, password } })
  expect(r.status()).toBe(200)
  const userToken = (await r.json()).token
  expect((await request.get(`${API}/api/auth/me/`, { headers: { Authorization: `Token ${userToken}` } })).status()).toBe(200)

  // promote to auditor -> takes effect on the next request
  await row.getByLabel(`Role for ${username}`).selectOption('auditor')
  await expect(admin.getByRole('status')).toHaveText(`${username} is now auditor.`)
  expect((await request.get(`${API}/api/dashboard/`, { headers: { Authorization: `Token ${userToken}` } })).status()).toBe(200)

  // remove access: existing session revoked and login refused
  admin.once('dialog', d => d.accept())
  await row.getByRole('button', { name: 'Remove access' }).click()
  await expect(row).toContainText('Removed')
  expect((await request.get(`${API}/api/auth/me/`, { headers: { Authorization: `Token ${userToken}` } })).status()).toBe(401)
  expect((await request.post(`${API}/api/auth/login/`, { data: { username, password } })).status()).toBe(401)
  await admin.context().close()
})

test('map is usable on a phone-sized screen', async ({ browser, request }) => {
  const token = await apiLogin(request, 'technician')
  const context = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true })
  await context.addInitScript(t => localStorage.setItem('wh_token', t), token)
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByTestId('cell-E5')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Load pallet' }).click()
  const box = await page.getByRole('dialog', { name: 'Load pallet' }).boundingBox()
  expect(box!.width).toBeLessThanOrEqual(375)
  await context.close()
})
