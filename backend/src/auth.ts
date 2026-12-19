import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from 'aws-lambda'
import type { Role } from './contract.js'
import type { Caller } from './domain.js'
import { Problem } from './problem.js'
export function callerFrom(event: Event): Caller {
  const c = event.requestContext?.authorizer?.jwt?.claims
  if (!c || typeof c.sub !== 'string' || !c.sub || c.token_use !== 'access')
    throw new Problem(401, 'SIGN_IN', 'Session expired. Sign in again.')
  const groups = String(c['cognito:groups'] ?? '').split(/[\s,"\[\]]+/)
  const role = groups.includes('coordinator')
    ? 'coordinator'
    : groups.includes('volunteer')
      ? 'volunteer'
      : null
  return { role, sub: c.sub, username: String(c.username ?? role ?? '') }
}
export function requireRole(caller: Caller, role: Role) {
  if (caller.role !== role)
    throw new Problem(403, 'FORBIDDEN', 'Your account cannot perform this action.')
}
