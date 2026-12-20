/** Build with fictional stack outputs and intercept every browser request locally. */
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'

const output = resolve('../.local/hosted-check')
const settings = {
  VITE_API_URL: 'https://demo123.execute-api.ap-south-1.amazonaws.com',
  VITE_ISSUER: 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_Example',
  VITE_LOGIN_ORIGIN: 'https://blanket-test.auth.ap-south-1.amazoncognito.com',
  VITE_CLIENT_ID: 'exampleclientid',
}
function build(overrides: Partial<typeof settings>) {
  return spawnSync(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--mode', 'deployment', '--outDir', output],
    { cwd: '../web', env: { ...process.env, ...settings, ...overrides }, encoding: 'utf8' },
  )
}
const missing = build({ VITE_CLIENT_ID: '' })
expect(missing.status).not.toBe(0)
expect(missing.stderr).toContain('VITE_CLIENT_ID')
const wrongRegion = build({ VITE_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Demo' })
expect(wrongRegion.status).not.toBe(0)
expect(wrongRegion.stderr).toContain('VITE_ISSUER')
const valid = build({})
expect(valid.status, valid.stderr).toBe(0)

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const origin = 'https://blanket.test'
  const login = settings.VITE_LOGIN_ORIGIN
  const unexpected: string[] = []
  await page.route('**/*', async (route) => {
    const { origin: host, pathname } = new URL(route.request().url())
    if (host === login && pathname === '/oauth2/authorize') return route.fulfill({ body: 'Login' })
    if (host === origin && /^\/(?:assets\/[\w.-]+|(?:logo|winter)\.svg)?$/.test(pathname)) {
      return route.fulfill({ path: output + (pathname === '/' ? '/index.html' : pathname) })
    }
    unexpected.push(host + pathname)
    await route.abort()
  })
  await page.goto(origin)
  await expect(page.locator('.profile')).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(login + '/oauth2/authorize?**', { timeout: 5000 })
  const params = new URL(page.url()).searchParams
  expect(params.get('client_id')).toBe(settings.VITE_CLIENT_ID)
  expect(params.get('redirect_uri')).toBe(origin + '/')
  expect(params.get('response_type')).toBe('code')
  expect(params.get('scope')).toBe('openid')
  expect(params.get('code_challenge_method')).toBe('S256')
  expect(params.get('code_challenge')).toBeTruthy()
  expect(params.get('state')).toBeTruthy()
  expect(unexpected).toEqual([])
  console.log('Passed stack setting checks and local Chrome sign-in redirect with PKCE.')
} finally {
  await browser.close()
}
