import { it, expect } from 'vitest'
import { callerFrom, requireRole } from '../src/auth.js'
const event = (groups?: string, token_use = 'access', sub = 'user') =>
  ({
    requestContext: { authorizer: { jwt: { claims: { sub, token_use, 'cognito:groups': groups } } } },
  }) as unknown as Parameters<typeof callerFrom>[0]
it('accepts group formats and gives coordinator priority', () => {
  for (const s of ['[coordinator]', '[volunteer coordinator]', '["volunteer","coordinator"]'])
    expect(callerFrom(event(s)).role).toBe('coordinator')
  expect(callerFrom(event('[volunteer]')).role).toBe('volunteer')
  expect(() => requireRole(callerFrom(event()), 'volunteer')).toThrow(
    expect.objectContaining({ status: 403 }),
  )
})
it('requires an access token and subject', () => {
  for (const e of [event('volunteer', 'id'), event('volunteer', 'access', '')])
    expect(() => callerFrom(e)).toThrow(expect.objectContaining({ status: 401 }))
})
