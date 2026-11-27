import { expect, test, type Page } from '@playwright/test'
import { API, apiGet, apiLoad, apiLogin, auth, cleanup, creds, requireFree, signedInPage, uniq } from './helpers'

const created: string[] = []
let techToken = ''
test.beforeEach(async ({ request }) => { techToken = await apiLogin(request, 'technician') })
test.afterEach(async ({ request }) => { await cleanup(request, techToken, created.splice(0)) })

async function fillLoad(page: Page, v: { pallet: string; barcode: string; product: string; qty: string; location: string }) {
  await page.getByRole('button', { name: 'Load pallet' }).click()
  const dialog = page.getByRole('dialog', { name: 'Load pallet' })
  await dialog.getByLabel('Pallet number').fill(v.pallet)
  await dialog.getByLabel('Barcode').fill(v.barcode)
  await dialog.getByLabel('Item / product name').fill(v.product)
  await dialog.getByLabel('Quantity').fill(v.qty)
  await dialog.getByLabel('Destination').selectOption(v.location)
  await dialog.getByRole('button', { name: 'Load', exact: true }).click()
  return dialog
}

test('technician loads a pallet, inspects it, then unloads it back to A1', async ({ browser, request }) => {
  const [loc] = await requireFree(request, techToken)
  const before = (await apiGet(request, techToken, '/api/warehouse/')).summary
  const page = await signedInPage(browser, request, 'technician')
  const pallet = uniq()
  created.push(pallet)

  const dialog = await fillLoad(page, { pallet, barcode: `BC${pallet}`, product: 'Copper wire', qty: '42', location: loc })
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status')).toHaveText(`Loaded ${pallet} into ${loc}.`)
  const cell = page.getByTestId(`cell-${loc}`)
  await expect(cell).toHaveAttribute('data-state', 'occupied')
  await expect(cell).toContainText('Occupied') // not colour-only
  await expect(page.getByTestId('map-summary')).toContainText(`${before.occupied + 1} occupied`)

  // details panel (the new location is auto-selected); verify server state too
  const details = page.getByTestId('pallet-details')
  await expect(details).toContainText(pallet)
  await expect(details).toContainText('Copper wire')
  await expect(details).toContainText('42')
  const w = await apiGet(request, techToken, '/api/warehouse/')
  expect(w.locations.find((l: any) => l.code === loc).pallet).toMatchObject({ pallet_number: pallet, quantity: 42, loaded_by: creds('technician').username })

  // unload requires confirmation
  await page.getByRole('button', { name: 'Unload' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(cell).toHaveAttribute('data-state', 'occupied')
  await page.getByRole('button', { name: 'Unload' }).click()
  await page.getByRole('button', { name: 'Confirm unload' }).click()
  await expect(page.getByRole('status')).toContainText(`Unloaded ${pallet} from ${loc} to A1`)
  await expect(cell).toHaveAttribute('data-state', 'free')
  await expect(page.getByTestId('map-summary')).toContainText(`${before.occupied} occupied`)
  const after = await apiGet(request, techToken, '/api/warehouse/')
  expect(after.locations.find((l: any) => l.code === loc).pallet).toBeNull()
  expect(after.locations.find((l: any) => l.code === 'A1').pallet).toBeNull() // A1 never holds stock
  await page.context().close()
})

test('server-side validation errors are shown and nothing is stored', async ({ browser, request }) => {
  const [occupiedLoc, freeLoc] = await requireFree(request, techToken, 2)
  const existing = uniq()
  created.push(existing)
  expect((await apiLoad(request, techToken, occupiedLoc, { pallet_number: existing, barcode: `BC${existing}` })).status()).toBe(201)

  const page = await signedInPage(browser, request, 'technician')
  // duplicate pallet number (already in stock) -> field error from the API
  const dialog = await fillLoad(page, { pallet: existing, barcode: `NEW${existing}`, product: 'Dup', qty: '1', location: freeLoc })
  await expect(dialog.getByText(`Pallet ${existing} is already in stock.`)).toBeVisible()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId(`cell-${freeLoc}`)).toHaveAttribute('data-state', 'free')

  // the API refuses A1 and occupied locations even if the UI is bypassed
  const a1 = await apiLoad(request, techToken, 'A1')
  expect(a1.status()).toBe(400)
  expect((await a1.json()).location[0]).toMatch(/transfer point/)
  const occ = await apiLoad(request, techToken, occupiedLoc)
  expect(occ.status()).toBe(400)
  expect((await occ.json()).location[0]).toMatch(/already occupied/)
  const zero = await apiLoad(request, techToken, freeLoc, { quantity: 0 })
  expect(zero.status()).toBe(400)
  await page.context().close()
})

test('unloading a pallet that another session already unloaded reports a conflict', async ({ browser, request }) => {
  const [loc] = await requireFree(request, techToken)
  const pallet = await (await apiLoad(request, techToken, loc)).json()
  created.push(pallet.pallet_number)
  // timers frozen so the page keeps its stale view until we act on it
  const page = await signedInPage(browser, request, 'technician', '/', { freezeTimers: true })
  await page.getByTestId(`cell-${loc}`).click()
  await page.getByRole('button', { name: 'Unload' }).click()
  // another session unloads it first
  expect((await request.post(`${API}/api/pallets/${pallet.id}/unload/`, { headers: auth(techToken) })).status()).toBe(200)
  await page.getByRole('button', { name: 'Confirm unload' }).click()
  await expect(page.getByRole('alert')).toHaveText(`Pallet ${pallet.pallet_number} was already unloaded.`)
  await expect(page.getByTestId(`cell-${loc}`)).toHaveAttribute('data-state', 'free') // view refreshed after the error
  await page.context().close()
})

test('changes from another session appear within five seconds', async ({ browser, request }) => {
  const [loc] = await requireFree(request, techToken)
  const observer = await signedInPage(browser, request, 'auditor')
  const cell = observer.getByTestId(`cell-${loc}`)
  await expect(cell).toHaveAttribute('data-state', 'free')

  const r = await apiLoad(request, techToken, loc)
  const pallet = await r.json()
  created.push(pallet.pallet_number)
  await expect(cell).toHaveAttribute('data-state', 'occupied', { timeout: 5_000 })
  await expect(cell).toContainText(pallet.pallet_number)

  await request.post(`${API}/api/pallets/${pallet.id}/unload/`, { headers: auth(techToken) })
  await expect(cell).toHaveAttribute('data-state', 'free', { timeout: 5_000 })
  await observer.context().close()
})
