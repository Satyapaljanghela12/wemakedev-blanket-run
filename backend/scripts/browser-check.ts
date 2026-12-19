/** Run against a fresh local demo. Never target a deployed drive. */
import { chromium, expect, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome' })
const url = 'http://127.0.0.1:5173'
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
  await p.goto(url)
  await p.locator('.profile').click()
  await p.getByText(name + ' · Volunteer').click()
  await expect(p.getByText('Volunteer board')).toBeVisible()
  await expect(run(p)).toBeVisible()
  return p
}
try {
  const admin = await browser.newPage({ viewport: { width: 1200, height: 925 } })
  await admin.goto(url)
  await expect(site(admin, 'College Gate').locator('td')).toHaveText(['College Gate', '10', '10'])
  await shot(admin, 'before')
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
    else await route.continue()
  })
  await form.getByRole('button', { name: 'Create pickup' }).click()
  await expect(form.getByRole('alert')).toContainText('Service busy')
  await form.getByRole('button', { name: 'Create pickup' }).click()
  await expect(run(admin)).toContainText('Open')
  assert.ok(ids.length === 2 && ids[0] === ids[1])
  await expect(site(admin, 'College Gate').locator('td')).toHaveText(['College Gate', '10', '0'])
  await expect(site(admin, 'Shelter A').locator('td')).toHaveText(['Shelter A', '10', '10'])
  await shot(admin, 'reserved')
  const pages = await Promise.all(['Maya', 'Arjun'].map(volunteer))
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
        await route.continue()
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
  await snaps('claimed')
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
  await expect(site(admin, 'Shelter A').locator('td')).toHaveText(['Shelter A', '0', '0'])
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
      await route.continue()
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
  console.log('Local Chrome race', results, 'winner', results[0] === 200 ? 'Maya' : 'Arjun')
  console.log(
    'Passed retries, ownership views, confirmation, reload, final counts, 360px states, release, cancel and both add forms.',
  )
} finally {
  await browser.close()
}
