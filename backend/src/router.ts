import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from 'aws-lambda'
import { callerFrom, requireRole } from './auth.js'
import { Problem } from './problem.js'
import { addSite, board, createPickup, transition } from './service.js'
import type { Action } from './contract.js'

function parse(e: Event) {
  try {
    const raw = e.body ?? ''
    const body: unknown = JSON.parse(
      e.isBase64Encoded ? Buffer.from(raw, 'base64').toString('utf8') : raw,
    )
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  throw new Problem(400, 'INVALID_JSON', 'Send a JSON object.')
}
export function route(event: Event) {
  const caller = callerFrom(event)
  const key = event.routeKey
  if (key === 'GET /board') {
    requireRole(caller, caller.role ?? 'volunteer')
    return board(caller)
  }
  const action = /^POST \/pickups\/\{id\}\/(claim|release|deliver|cancel)$/.exec(key)?.[1] as
    Action | undefined
  if (!action && !['POST /points', 'POST /requests', 'POST /pickups'].includes(key))
    throw new Problem(404, 'NOT_FOUND', 'Unknown route.')
  requireRole(caller, action && action !== 'cancel' ? 'volunteer' : 'coordinator')
  const body = parse(event)
  if (action) return transition(event.pathParameters?.id ?? '', action, body, caller)
  if (key === 'POST /pickups') return createPickup(body)
  return addSite(key === 'POST /points' ? 'POINT' : 'REQUEST', body)
}
