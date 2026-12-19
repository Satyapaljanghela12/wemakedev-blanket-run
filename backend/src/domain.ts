import type {
  Action,
  Board,
  CoordinatorPickup,
  NewPickupBody,
  Pickup,
  PickupResponse,
  PickupStatus,
  Point,
  Role,
  ShelterRequest,
} from './contract.js'
import { LIMITS } from './contract.js'
import { Problem } from './problem.js'
export interface Caller {
  sub: string
  username: string
  role: Role | null
}
export type Decision<T> = { kind: 'write'; next: T } | { kind: 'done'; existing: Pickup }
export const availablePoint = (p: Point) => p.onHand - p.reserved
export const availableRequest = (r: ShelterRequest) => r.requested - r.delivered - r.reserved
export function countersValid(p: Point, r: ShelterRequest) {
  return (
    [p.onHand, p.reserved, r.requested, r.delivered, r.reserved].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= LIMITS.maxCount,
    ) &&
    availablePoint(p) >= 0 &&
    availableRequest(r) >= 0
  )
}
export function applyLinked(
  p: Point,
  r: ShelterRequest,
  q: number,
  action: 'create' | 'cancel' | 'deliver',
) {
  if (!Number.isSafeInteger(q) || q < 1 || q > LIMITS.maxCount)
    throw new Problem(400, 'INVALID_INPUT', 'Enter a whole number from 1 to 10,000.')
  const delta = action === 'create' ? q : -q
  const moved = action === 'deliver' ? q : 0
  const point = { ...p, reserved: p.reserved + delta, onHand: p.onHand - moved, version: p.version + 1 }
  const request = {
    ...r,
    reserved: r.reserved + delta,
    delivered: r.delivered + moved,
    version: r.version + 1,
  }
  if (point.reserved > point.onHand)
    throw new Problem(
      409,
      'INSUFFICIENT_STOCK',
      `Only ${availablePoint(p)} blankets are left to assign at ${p.name}.`,
    )
  if (request.delivered + request.reserved > request.requested)
    throw new Problem(
      409,
      'INSUFFICIENT_DEMAND',
      `${r.name} only needs ${availableRequest(r)} more unassigned blankets.`,
    )
  if (!countersValid(point, request))
    throw new Problem(409, 'STALE', 'Counts changed. Refresh and try again.')
  // POST: countersValid(point, request); versions advanced by exactly 1
  return { point, request }
}

export function decideCreate(
  existing: Pickup | undefined,
  cmd: NewPickupBody,
  now: string,
): Decision<Pickup> {
  if (existing) {
    const same =
      existing.pointId === cmd.pointId &&
      existing.requestId === cmd.requestId &&
      existing.quantity === cmd.quantity
    if (same) return { kind: 'done', existing } // idempotent retry, regardless of current status
    throw new Problem(409, 'ID_IN_USE', 'That pickup ID is already in use.')
  }
  return {
    kind: 'write',
    next: {
      id: cmd.pickupId,
      pointId: cmd.pointId,
      requestId: cmd.requestId,
      quantity: cmd.quantity,
      status: 'OPEN',
      claimedBy: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  }
}

const FROM: Record<Action, PickupStatus> = {
  claim: 'OPEN',
  release: 'CLAIMED',
  deliver: 'CLAIMED',
  cancel: 'OPEN',
}
const TO: Record<Action, PickupStatus> = {
  claim: 'CLAIMED',
  release: 'OPEN',
  deliver: 'DELIVERED',
  cancel: 'CANCELLED',
}

export function decideTransition(
  old: Pickup,
  action: Action,
  version: number,
  caller: Caller,
  now: string,
): Decision<Pickup> {
  const owned = action === 'release' || action === 'deliver'

  // 1. Idempotent replays: the same caller repeats a request that already committed.
  if (version + 1 === old.version && old.claimedBy === caller.sub) {
    if (action === 'deliver' && old.status === 'DELIVERED') return { kind: 'done', existing: old }
    if (action === 'claim' && old.status === 'CLAIMED') return { kind: 'done', existing: old }
  }
  // 2. Ownership: only the current claimer may release or deliver.
  if (owned && old.status === 'CLAIMED' && old.claimedBy !== caller.sub)
    throw new Problem(403, 'NOT_OWNER', 'Only the volunteer who claimed this pickup can do that.')
  if (owned && old.status === 'DELIVERED' && old.claimedBy !== caller.sub)
    throw new Problem(403, 'NOT_OWNER', 'Only the volunteer who claimed this pickup can do that.')
  // 3. State and version gates.
  if (old.status !== FROM[action] || old.version !== version) {
    if (action === 'claim' && old.status !== 'OPEN' && old.status !== 'CANCELLED')
      throw new Problem(409, 'TAKEN', 'Another volunteer took this pickup. The list has been refreshed.')
    if (action === 'cancel' && old.status === 'CLAIMED')
      throw new Problem(
        409,
        'MUST_RELEASE',
        'A volunteer has claimed this pickup. They must release it first.',
      )
    throw new Problem(409, 'STALE', 'This pickup changed. Check its latest status.')
  }
  // 4. Commit candidate.
  const status = TO[action]
  // claim -> caller; deliver -> existing owner (== caller, checked above); release/cancel -> null
  const claimedBy = action === 'claim' ? caller.sub : action === 'deliver' ? old.claimedBy : null
  const next: Pickup = { ...old, status, claimedBy, version: old.version + 1, updatedAt: now }
  if (action === 'claim') next.volunteerName = caller.username
  if (!claimedBy) delete next.volunteerName
  if (status === 'DELIVERED') next.deliveredAt = now
  return { kind: 'write', next }
}

function labelled(t: Pickup, p?: Point, r?: ShelterRequest): CoordinatorPickup {
  return {
    ...t,
    pointName: p?.name ?? 'Unknown point',
    pointDirections: p?.directions ?? '',
    requestName: r?.name ?? 'Unknown shelter',
    requestDirections: r?.directions ?? '',
  }
}
function privateView({ claimedBy, volunteerName, ...rest }: CoordinatorPickup) {
  return rest
}
export function viewPickup(caller: Caller, t: Pickup, p: Point, r: ShelterRequest): PickupResponse {
  const item = labelled(t, p, r)
  return caller.role === 'coordinator' ? item : privateView(item)
}
export function toBoard(
  caller: Caller,
  points: Point[],
  requests: ShelterRequest[],
  pickups: Pickup[],
): Board {
  const P = new Map(points.map((p) => [p.id, p])),
    R = new Map(requests.map((r) => [r.id, r]))
  const items = [...pickups]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => labelled(t, P.get(t.pointId), R.get(t.requestId)))
  const { username } = caller
  if (caller.role === 'coordinator')
    return {
      role: 'coordinator',
      username,
      points: points.map((p) => ({ ...p, available: availablePoint(p) })),
      requests: requests.map((r) => ({
        ...r,
        needed: r.requested - r.delivered,
        available: availableRequest(r),
      })),
      pickups: items,
    }
  return {
    role: 'volunteer',
    username,
    pickups: items.filter((t) => t.status === 'OPEN' || t.claimedBy === caller.sub).map(privateView),
  }
}
