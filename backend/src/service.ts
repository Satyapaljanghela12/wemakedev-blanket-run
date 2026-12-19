import { setTimeout as sleep } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import type { Action, CoordinatorPickup, Pickup, Point, ShelterRequest } from './contract.js'
import * as store from './store.js'
import * as validate from './validate.js'
import {
  applyLinked,
  decideCreate,
  decideTransition,
  toBoard,
  viewPickup,
  type Caller,
} from './domain.js'
import { Problem } from './problem.js'

export function isRace(e: unknown) {
  const err = e as { name?: string; CancellationReasons?: { Code?: string }[] } | null
  if (err?.name === 'ConditionalCheckFailedException' || err?.name === 'TransactionConflictException')
    return true
  return (
    err?.name === 'TransactionCanceledException' &&
    !!err.CancellationReasons?.length &&
    err.CancellationReasons.every((r) =>
      ['None', 'ConditionalCheckFailed', 'TransactionConflict'].includes(r.Code ?? ''),
    )
  )
}
export async function withRetry<T>(attempt: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await attempt()
    } catch (e) {
      if (!isRace(e) || i >= tries) throw e
      await sleep((10 + Math.random() * 20) * 2 ** (i - 1))
    }
  }
}
const now = () => new Date().toISOString()
function missing(): never {
  throw new Problem(404, 'NOT_FOUND', 'That record could not be found.')
}
function fields(body: unknown) {
  return (body ?? {}) as Record<string, unknown>
}
export async function addSite(kind: 'POINT' | 'REQUEST', body: unknown, id: string = randomUUID()) {
  const b = fields(body)
  const base = {
    id: validate.id(id),
    name: validate.name(b.name),
    directions: validate.directions(b.directions),
    createdAt: now(),
    version: 1,
    reserved: 0,
  }
  const item: Point | ShelterRequest =
    kind === 'POINT'
      ? { ...base, onHand: validate.count(b.onHand, 0) }
      : { ...base, requested: validate.count(b.requested, 0), delivered: 0 }
  await store.putOne(store.putNew(kind, item))
  return item
}
async function linked(t: Pick<Pickup, 'pointId' | 'requestId'>) {
  const [point, request] = await Promise.all([
    store.getItem<Point>('POINT', t.pointId),
    store.getItem<ShelterRequest>('REQUEST', t.requestId),
  ])
  return { p: point ?? missing(), r: request ?? missing() }
}
async function commit(
  t: Pickup,
  op: 'create' | 'cancel' | 'deliver',
  write: store.TransactPut,
  p: Point,
  r: ShelterRequest,
) {
  let changes
  try {
    changes = applyLinked(p, r, t.quantity, op)
  } catch (e) {
    // Linked reads can straddle a competing commit. Re-decide against the
    // changed pickup before rejecting a duplicate create or delivery.
    const latest = await store.getItem<Pickup>('PICKUP', t.id)
    if (latest && latest.version !== (op === 'create' ? 0 : t.version - 1))
      throw Object.assign(new Error('Concurrent pickup update'), {
        name: 'TransactionConflictException',
      })
    throw e
  }
  await store.transact([
    write,
    store.putIfVersion('POINT', changes.point, p.version),
    store.putIfVersion('REQUEST', changes.request, r.version),
  ])
}
export async function createPickup(body: unknown): Promise<CoordinatorPickup> {
  const b = fields(body)
  const cmd = {
    pickupId: validate.id(b.pickupId),
    pointId: validate.id(b.pointId),
    requestId: validate.id(b.requestId),
    quantity: validate.count(b.quantity, 1),
  }
  return withRetry(async () => {
    const d = decideCreate(await store.getItem<Pickup>('PICKUP', cmd.pickupId), cmd, now())
    const t = d.kind === 'done' ? d.existing : d.next
    const { p, r } = await linked(t)
    if (d.kind === 'write') await commit(t, 'create', store.putNew('PICKUP', t), p, r)
    return viewPickup({ role: 'coordinator', sub: '', username: '' }, t, p, r) as CoordinatorPickup
  })
}
export async function transition(id: string, action: Action, body: unknown, caller: Caller) {
  validate.id(id)
  const v = validate.version(fields(body).version)
  return withRetry(async () => {
    const old = (await store.getItem<Pickup>('PICKUP', id)) ?? missing()
    const d = decideTransition(old, action, v, caller, now())
    const { p, r } = await linked(old)
    if (d.kind === 'done') return viewPickup(caller, d.existing, p, r)
    const write = store.putIfVersion('PICKUP', d.next, old.version)
    if (action === 'claim' || action === 'release') await store.putOne(write)
    else await commit(d.next, action, write, p, r)
    return viewPickup(caller, d.next, p, r)
  })
}
export async function board(caller: Caller) {
  const tasks = await store.queryKind<Pickup>('PICKUP')
  const [p, r] = await Promise.all([
    store.queryKind<Point>('POINT'),
    store.queryKind<ShelterRequest>('REQUEST'),
  ])
  return toBoard(caller, p, r, tasks)
}
