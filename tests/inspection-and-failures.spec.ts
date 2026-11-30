import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { API, apiGet, apiLoad, apiLogin, auth, cleanup, freeLocations, requireFree, signedInPage } from './helpers'

const created: string[] = []
let tech = ''
test.beforeEach(async ({ request }) => { tech = await apiLogin(request, 'technician') })
test.afterEach(async ({ request }) => { await cleanup(request, tech, created.splice(0)) })

test('load dialog offers exactly the free storage locations (never A1)', async ({ browser, request }) => {
  const page = await signedInPage(browser, request, 'technician')
  const free = await freeLocations(request, tech)
  await page.getByRole('button', { name: 'Load pallet' }).click()
  const options = page.getByRole('dialog', { name: 'Load pallet' }).getByLabel('Destination').locator('option:not([disabled])')
  await expect(options).toHaveText(free)
  expect(free).not.toContain('A1')
  await page.context().close()
})

test('API outage shows an offline banner, and the map recovers when it is back', async ({ browser, request }) => {
  const page = await signedInPage(browser, request, 'auditor')
  await expect(page.getByTestId('live-indicator')).toContainText('Live')
  await page.route(`${API}/**`, route => route.abort('connectionrefused'))
  await expect(page.getByText('Live update failed: Cannot reach the server')).toBeVisible({ timeout: 6_000 })
  await expect(page.getByTestId('live-indicator')).toContainText('Offline')
  await expect(page.getByTestId('cell-A1')).toBeVisible() // last known map stays on screen
  await page.unroute(`${API}/**`)
  await expect(page.getByTestId('live-indicator')).toContainText('Live', { timeout: 6_000 })
  await page.context().close()
})

test('a revoked session is sent back to the login page', async ({ browser, request }) => {
  const page = await signedInPage(browser, request, 'technician', '/', { fresh: true }) // we revoke this one
  const token = await page.evaluate(() => localStorage.getItem('wh_token'))
  expect((await request.post(`${API}/api/auth/logout/`, { headers: auth(token!) })).status()).toBe(204)
  await expect(page).toHaveURL(/\/login$/, { timeout: 6_000 }) // next poll gets 401
  expect(await page.evaluate(() => localStorage.getItem('wh_token'))).toBeNull()
  await page.context().close()
})

test('auditor can look up a pallet that already left stock, filter and export stock', async ({ browser, request }) => {
  const [loc] = await requireFree(request, tech)
  const gone = await (await apiLoad(request, tech, loc, { product: 'Lookup probe' })).json()
  created.push(gone.pallet_number)
  await request.post(`${API}/api/pallets/${gone.id}/unload/`, { headers: auth(tech) })
  const page = await signedInPage(browser, request, 'auditor', '/dashboard')

  const lookup = page.getByRole('search', { name: 'Pallet lookup' })
  await lookup.getByLabel('Pallet number, barcode or product').fill(gone.pallet_number)
  await lookup.getByRole('button', { name: 'Search' }).click()
  const hit = page.getByTestId('lookup-results').locator('tbody tr')
  await expect(hit).toHaveCount(1)
  await expect(hit).toContainText('Left stock')
  await expect(hit).toContainText(loc)

  // filter narrows the stock table to one known pallet
  const stock = (await apiGet(request, tech, '/api/warehouse/')).locations.filter((l: any) => l.pallet)
  test.skip(!stock.length, 'no pallets in stock to filter')
  const target = stock[0].pallet
  await page.getByLabel('Filter pallets in stock').fill(target.pallet_number)
  await expect(page.getByTestId('stock-table').locator('tbody tr')).toHaveCount(1)
  await expect(page.getByTestId('stock-table')).toContainText(target.barcode)

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
  const csv = await readFile((await download.path())!, 'utf8')
  expect(csv.split('\r\n')[0]).toBe('"location","pallet_number","barcode","product","quantity","loaded_at","loaded_by"')
  expect(csv).toContain(`"${target.pallet_number}"`)
  await page.context().close()
})

test('shuttle page shows the latest transfer', async ({ browser, request }) => {
  const [loc] = await requireFree(request, tech)
  const p = await (await apiLoad(request, tech, loc)).json()
  created.push(p.pallet_number)
  const page = await signedInPage(browser, request, 'auditor', '/shuttle')
  await expect(page.getByTestId('shuttle-last-move')).toContainText(`A1 → ${loc} (load ${p.pallet_number})`)
  await page.context().close()
})
