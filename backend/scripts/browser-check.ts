/** Use a separate local gateway and a unique test table, preserving the user's drive. */
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { chromium, expect, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

process.env.LOCAL_TABLE = 'BrowserCheck' + randomUUID()
process.env.LOCAL_PORT = '0'
const { gateway } = await import('./local.js')
if (!gateway.listening) await once(gateway, 'listening')
const address = gateway.address()
if (!address || typeof address === 'string') throw Error('Cannot start the local test gateway')
const testOrigin = 'http://127.0.0.1:' + address.port
gateway.unref()
const browser = await chromium.launch({ channel: 'chrome' })
const url = 'http://127.0.0.1:5173'
async function useTestDrive(p: Page) {
  await p.route(url + '/api/**', async (route) => {
    await route.fulfill({
      response: await route.fetch({ url: route.request().url().replace(url, testOrigin) }),
    })
  })
}
const out = '../.local/check/'
await mkdir(out, { recursive: true })
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready.then(() => true))
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await p.screenshot({ path: out + name + '.png', animations: 'disabled' })
}
const site = (p: Page, name: string) => p.getByRole('row').filter({ hasText: name })
const run = (p: Page) => p.getByRole('article').filter({ hasText: 'College Gate' })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function volunteer(name: string) {
  const p = await browser.newPage({ viewport: { width: 360, height: 850 } })
  await useTestDrive(p)
  await p.goto(url)
  await p.locator('.profile').click()
  await p.getByText(name + ' · Volunteer').click()
  await expect(p.getByText('Volunteer board')).toBeVisible()
  await expect(run(p)).toBeVisible()
  return p
}
try {
  const admin = await browser.newPage({ viewport: { width: 1200, height: 925 } })
  await useTestDrive(admin)
  await admin.goto(url)
  await expect(site(admin, 'College Gate').locator('td')).toHaveText(['College Gate', '10', '10'])
  await shot(admin, 'before')
  await button(admin, 'Plan pickups').click()
  const planner = admin.getByRole('dialog')
  await planner.getByRole('slider').fill('12')
  await expect(planner).toContainText('39 still unassigned')
  await shot(admin, 'planner')
  await planner.locator('.recommendations button').first().click()
  await expect(planner.locator('select').first()).not.toHaveValue('')
  await expect(planner.locator('select').last()).not.toHaveValue('')
  await expect(planner.locator('input')).not.toHaveValue('')
  await planner.getByText('Back to plan', { exact: false }).click()
  await expect(planner.getByRole('slider')).toHaveValue('12')
  await button(admin, 'Close').click()
  await button(admin, 'Create pickup').click()
  const form = admin.locator('dialog')
  await form.locator('select').first().selectOption('point-0')
  await form.locator('select').last().selectOption('request-0')
  await form.locator('input').fill('10')
  await expect(form).toContainText('Maximum assignable: 10 blankets')
  await shot(admin, 'form')
  // One uncommitted service failure, followed by a retry using the same ID.
  const ids: string[] = []
  await admin.route('**/api/pickups', async (route) => {
    ids.push(route.request().postDataJSON().pickupId)
    if (ids.length === 1)
      await route.fulfill({
        status: 503,
        json: { code: 'RETRY', message: 'Service busy. Refresh and try again.' },
      })
    else await route.fallback()
  })
  await form.getByRole('button', { name: 'Create pickup' }).click()
  await expect(form.getByRole('alert')).toContainText('Service busy')
  await form.getByRole('button', { name: 'Create pickup' }).click()
  await expect(run(admin)).toContainText('Open')
  assert.ok(ids.length === 2 && ids[0] === ids[1])
  await expect(site(admin, 'College Gate').locator('td')).toHaveText(['College Gate', '10', '0'])
  await expect(site(admin, 'Shelter A').locator('td')).toHaveText([
    'Shelter AFully assigned',
    '10',
    '10',
  ])
  await shot(admin, 'reserved')
  const pages = await Promise.all(['Maya', 'Arjun'].map(volunteer))
  await pages[0].getByLabel('I can carry').selectOption('5')
  await expect(pages[0].getByText('No pickups fit this load')).toBeVisible()
  await button(pages[0], 'Show all sizes').click()
  const snaps = (stage: string) => Promise.all(pages.map((p, i) => shot(p, stage + i)))
  await snaps('ready')
  // Hold both requests until both volunteers have clicked the same version.
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let arrived = 0
  const results = await Promise.all(
    pages.map(async (p) => {
      await p.route('**/claim', async (route) => {
        if (++arrived === 2) release()
        await gate
        await route.fallback()
      })
      const res = p.waitForResponse((r) => r.url().endsWith('/claim'))
      await run(p).getByText('Claim pickup').click()
      return (await res).status()
    }),
  )
  assert.deepEqual([...results].sort(), [200, 409])
  const winner = pages[results.indexOf(200)],
    loser = pages[results.indexOf(409)]
  await expect(loser.getByRole('alert')).toContainText('Another volunteer took this pickup')
  await expect(run(loser)).toHaveCount(0)
  await expect(run(winner)).toContainText('Mark delivered')
  const ownerName = results[0] === 200 ? 'Maya' : 'Arjun'
  await expect(admin.locator('.assigned')).toContainText(ownerName, { timeout: 12000 })
  await expect(run(admin).locator('.assignment')).toContainText(ownerName)
  await expect(run(winner).locator('.tracker')).toBeVisible()
  await snaps('claimed')
  await expect(admin.getByRole('status')).toHaveCount(0, { timeout: 8000 })
  await admin.screenshot({ path: out + 'active.png', fullPage: true })
  await winner.reload()
  await expect(run(winner)).toContainText('Mark delivered')
  await shot(winner, 'owner')
  await run(winner).getByText('Mark delivered').click()
  await expect(winner.getByRole('status')).toContainText('Delivered 10 blankets to Shelter A.')
  await expect(run(winner)).toContainText('Delivered')
  await shot(winner, 'receipt')
  await winner.reload()
  await expect(run(winner)).toContainText('Delivered')
  await shot(winner, 'reload')
  await button(admin, 'Refresh board').click()
  await expect(run(admin)).toContainText('Delivered')
  await expect(site(admin, 'College Gate').locator('td')).toHaveText(['College Gate', '0', '0'])
  await expect(site(admin, 'Shelter A').locator('td')).toHaveText(['Shelter AFulfilled', '0', '0'])
  await expect(admin.locator('.active-trips')).toHaveCount(0)
  await expect(admin.locator('.summary-title')).toContainText('10 of 84 delivered')
  await expect(winner.locator('.personal')).toContainText('10 blankets delivered')
  await shot(admin, 'done')
  await admin.setViewportSize({ width: 360, height: 850 })
  await shot(admin, 'mobile')
  await button(loser, 'Delivered').click()
  await expect(loser.getByText('No delivered pickups')).toBeVisible()
  await shot(loser, 'empty')
  await loser.route(
    '**/api/board',
    async (route) => {
      await route.fulfill({
        status: 503,
        json: { code: 'RETRY', message: 'Service busy. Refresh and try again.' },
      })
    },
    { times: 1 },
  )
  await button(loser, 'Refresh board').click()
  await expect(button(loser, 'Retry')).toBeVisible()
  await shot(loser, 'retry')
  await button(loser, 'Retry').click()
  await expect(button(loser, 'Retry')).toHaveCount(0)
  await loser.route(
    '**/api/board',
    async (route) => {
      await new Promise((r) => setTimeout(r, 1200))
      await route.fallback()
    },
    { times: 1 },
  )
  await loser.reload()
  await expect(loser.getByText('Loading board…')).toBeVisible()
  await shot(loser, 'loading')
  await expect(loser.getByText('Volunteer board')).toBeVisible()
  const second = loser.getByRole('article').filter({ hasText: 'Community Hall' })
  await second.getByText('Claim pickup').click()
  await second.getByText('Release').click()
  await expect(second).toContainText('Claim pickup')
  await button(admin, 'Refresh board').click()
  await admin.getByRole('article').filter({ hasText: 'Community Hall' }).getByText('Cancel').click()
  await button(admin, 'Cancel pickup').click()
  await expect(admin.getByRole('article').filter({ hasText: 'Community Hall' })).toContainText(
    'Cancelled',
  )
  for (const label of ['collection point', 'shelter request']) {
    await button(admin, 'Add ' + label).click()
    await form
      .locator('input')
      .first()
      .fill('New ' + label)
    await form.locator('input').last().fill('8')
    await form.locator('button.primary').click()
    await expect(site(admin, 'New ' + label)).toContainText('8')
  }
  await button(admin, 'Plan pickups').click()
  await planner.getByRole('slider').fill('1')
  await shot(admin, 'planner-mobile')
  await planner.locator('.recommendations button').first().click()
  await expect(form.locator('input')).toHaveValue('1')
  await form.getByRole('button', { name: 'Create pickup' }).click()
  await expect(form).not.toBeVisible()
  await expect(admin.locator('.legend')).toContainText('22 assigned')
  console.log('Local Chrome race', results, 'winner', results[0] === 200 ? 'Maya' : 'Arjun')
  console.log(
    'Passed retries, ownership views, confirmation, reload, final counts, 360px states, release, cancel and both add forms.',
  )
} finally {
  await browser.close()
  gateway.close()
  const { doc } = await import('../src/store.js')
  const { DeleteTableCommand } = await import('@aws-sdk/client-dynamodb')
  await doc.send(new DeleteTableCommand({ TableName: process.env.LOCAL_TABLE }))
  doc.destroy()
}
