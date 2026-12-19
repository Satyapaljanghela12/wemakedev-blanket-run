/** Check independent claimed trips without changing the local drive. */
import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const folder = '../.local/map-check'
  await mkdir(folder, { recursive: true })
  const start = Date.now()
  const trips = [
    {
      id: '1',
      pointId: 'point-0',
      requestId: 'request-0',
      pointName: 'College Gate',
      requestName: 'Shelter A',
      quantity: 10,
      status: 'CLAIMED',
      version: 2,
      claimedBy: 'id1',
      volunteerName: 'maya',
      updatedAt: new Date(start - 60000).toISOString(),
    },
    {
      id: '2',
      pointId: 'point-2',
      requestId: 'request-2',
      pointName: 'Community Hall',
      requestName: 'Hope House',
      quantity: 6,
      status: 'CLAIMED',
      version: 2,
      claimedBy: 'id2',
      volunteerName: 'arjun',
      updatedAt: new Date(start - 12000).toISOString(),
    },
  ]
  const checks = await Promise.all(
    [1280, 360, 390].map(async (width) => {
      const admin = width !== 360
      let completed = false
      const page = await browser.newPage({ viewport: { width, height: 960 } })
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (r) => {
        if (r.method() !== 'GET' && !r.url().includes('/api/session/')) errors.push(r.url())
      })
      await page.route('**/api/board', (route) => {
        const pickups = admin
          ? trips.map((t, i) => (completed && i === 1 ? { ...t, status: 'DELIVERED', version: 3 } : t))
          : trips.slice(0, 1).map(({ claimedBy, volunteerName, ...t }) => t)
        return route.fulfill({
          json: {
            role: admin ? 'coordinator' : 'volunteer',
            username: admin ? 'coordinator' : 'maya',
            points: [],
            requests: [],
            pickups,
          },
        })
      })
      await page.goto('http://127.0.0.1:5173')
      const cards = page.locator('.tracker')
      await expect(cards).toHaveCount(admin ? 2 : 1)
      await expect(page.getByRole('slider')).toHaveCount(0)
      if (admin) {
        await expect(cards.first()).toContainText('Maya')
        await expect(cards.last()).toContainText('Arjun')
        await expect(page.locator('.assignment').first()).toContainText('Maya')
        await expect(page.locator('.assignment').last()).toContainText('Arjun')
      } else {
        await expect(cards).toContainText('Your route')
        await expect(page.getByText('Arjun')).toHaveCount(0)
      }
      for (const card of await cards.all()) {
        const marker = card.locator('.volunteer-marker')
        const initial = await marker.getAttribute('transform')
        await expect(marker).not.toHaveAttribute('transform', initial!)
        const eta = card.locator('.track-data strong').first()
        await expect(eta).not.toHaveText(await eta.innerText())
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: folder + '/tracking-' + width + '.png', fullPage: true })
      if (admin) {
        completed = true
        await expect(cards).toHaveCount(1, { timeout: 10000 })
        await expect(page.locator('.assignment').last()).toContainText('Delivered byArjun')
        if (width === 1280) await page.screenshot({ path: folder + '/single.png' })
      }
      expect(errors).toEqual([])
      await page.close()
      return width
    }),
  )
  console.log('Automatic tracking passed at widths', checks)
} finally {
  await browser.close()
}
