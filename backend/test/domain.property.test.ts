import { it, expect } from 'vitest'
import * as fc from 'fast-check'
import {
  applyLinked,
  countersValid,
  decideCreate,
  decideTransition,
  toBoard,
  type Caller,
} from '../src/domain.js'
import type { Action, Pickup, PickupStatus, Point, ShelterRequest } from '../src/contract.js'
import { Problem } from '../src/problem.js'

const runs = { numRuns: 200 }
const now = '2026-12-19T01:00:00.000Z'
const base = { id: 'p', name: 'Gate', directions: 'Lobby', reserved: 0, version: 1, createdAt: now }
const point: Point = { ...base, onHand: 30 }
const request: ShelterRequest = { ...base, id: 'r', name: 'Shelter', requested: 30, delivered: 0 }
const cmd = { pickupId: 'a', pointId: 'p', requestId: 'r', quantity: 4 }
const actor = (sub: string): Caller => ({
  sub,
  username: sub,
  role: sub === 'admin' ? 'coordinator' : 'volunteer',
})
const maya = actor('maya')
const action = fc.constantFrom<Action>('claim', 'release', 'deliver', 'cancel')
const status = fc.constantFrom<PickupStatus>('CLAIMED', 'OPEN', 'CANCELLED', 'DELIVERED')
const task = (status: PickupStatus, version = 3, owner = 'maya'): Pickup => ({
  id: 'a',
  pointId: 'p',
  requestId: 'r',
  quantity: 4,
  createdAt: now,
  updatedAt: now,
  status,
  version,
  claimedBy: status === 'CLAIMED' || status === 'DELIVERED' ? owner : null,
})
const pickup = fc.tuple(status, fc.integer({ min: 2, max: 200 })).map(([s, v]) => task(s, v))
const amount = fc.integer({ min: 0, max: 50 })

it('P3 create fits both remaining capacities', () => {
  fc.assert(
    fc.property(
      amount,
      amount,
      amount,
      amount,
      amount,
      fc.integer({ min: -1, max: 51 }),
      (stock, demand, a, b, d, q) => {
        const p = { ...point, onHand: stock + a, reserved: a },
          r = { ...request, requested: demand + b + d, reserved: b, delivered: d }
        const run = () => applyLinked(p, r, q, 'create')
        if (q > 0 && q <= Math.min(stock, demand)) {
          expect(run().point.reserved).toBe(a + q)
          expect(run().request.reserved).toBe(b + q)
        } else expect(run).toThrow(Problem)
      },
    ),
    runs,
  )
})
it('P4 create replay never rewrites an existing ID', () => {
  fc.assert(
    fc.property(pickup, fc.boolean(), fc.boolean(), fc.boolean(), (p, a, b, c) => {
      const retry = () =>
        decideCreate(
          p,
          { ...cmd, pointId: a ? 'other' : 'p', requestId: b ? 'other' : 'r', quantity: c ? 7 : 4 },
          now,
        )
      if (a || b || c) expect(retry).toThrow(expect.objectContaining({ code: 'ID_IN_USE' }))
      else expect(retry()).toEqual({ kind: 'done', existing: p })
    }),
    runs,
  )
})
it('P6 only legal transitions write', () => {
  const edges: Record<string, string> = {
    'OPEN.claim': 'CLAIMED',
    'OPEN.cancel': 'CANCELLED',
    'CLAIMED.release': 'OPEN',
    'CLAIMED.deliver': 'DELIVERED',
  }
  fc.assert(
    fc.property(pickup, action, (p, a) => {
      const next = edges[p.status + '.' + a]
      const run = () => decideTransition(p, a, p.version, maya, now)
      if (!next) expect(run).toThrow(Problem)
      else expect(run()).toMatchObject({ kind: 'write', next: { status: next, version: p.version + 1 } })
    }),
    runs,
  )
})
it('P7 only owners can release and deliver', () => {
  fc.assert(
    fc.property(
      fc.constantFrom<'release' | 'deliver'>('release', 'deliver'),
      fc.string().filter((s) => s !== 'maya'),
      fc.boolean(),
      (a, other, terminal) => {
        const p = task(terminal ? 'DELIVERED' : 'CLAIMED')
        expect(() => decideTransition(p, a, 3, actor(other), now)).toThrow(
          expect.objectContaining({ status: 403, code: 'NOT_OWNER' }),
        )
        expect(decideTransition(task('OPEN'), 'claim', 3, maya, now)).toMatchObject({
          next: { claimedBy: 'maya' },
        })
        expect(decideTransition(task('CLAIMED'), 'release', 3, maya, now)).toMatchObject({
          next: { claimedBy: null },
        })
      },
    ),
    runs,
  )
})
it('P9 stale requests fail except exact replay', () => {
  fc.assert(
    fc.property(pickup, action, fc.constantFrom(-1, -2, 1, 3), (p, a, offset) => {
      const run = () => decideTransition(p, a, p.version + offset, maya, now)
      if (
        offset === -1 &&
        ((p.status === 'CLAIMED' && a === 'claim') || (p.status === 'DELIVERED' && a === 'deliver'))
      )
        expect(run()).toEqual({ kind: 'done', existing: p })
      else expect(run).toThrow(expect.objectContaining({ status: 409 }))
    }),
    runs,
  )
  let p = task('OPEN', 1)
  for (const a of ['claim', 'release', 'claim'] as const) {
    const decision = decideTransition(p, a, p.version, maya, now)
    if (decision.kind !== 'write') throw Error('expected commit')
    p = decision.next
  }
  expect(() => decideTransition(p, 'deliver', 2, maya, now)).toThrow(
    expect.objectContaining({ code: 'STALE' }),
  )
})
it('P11 volunteer privacy and completeness', () => {
  fc.assert(
    fc.property(fc.array(fc.tuple(status, fc.boolean())), (rows) => {
      const tasks = rows.map(([s, m], i) => ({ ...task(s, 3, m ? 'maya' : 'arjun'), id: String(i) }))
      const b = toBoard(maya, [point], [request], tasks)
      expect(b).not.toHaveProperty('points')
      expect(b).not.toHaveProperty('requests')
      expect(b.pickups.every((t) => !('claimedBy' in t))).toBe(true)
      expect(b.pickups.map((t) => t.id)).toEqual(
        tasks.filter((p) => p.status === 'OPEN' || p.claimedBy === 'maya').map((p) => p.id),
      )
    }),
    runs,
  )
})

type Store = { point: Point; request: ShelterRequest; tasks: Map<string, Pickup> }
const fresh = (): Store => ({ point: { ...point }, request: { ...request }, tasks: new Map() })
export function checkInvariants(m: Store) {
  expect(countersValid(m.point, m.request)).toBe(true)
  let reserved = 0,
    delivered = 0
  for (const p of m.tasks.values()) {
    expect(p.claimedBy !== null).toBe(['DELIVERED', 'CLAIMED'].includes(p.status))
    if (['OPEN', 'CLAIMED'].includes(p.status)) reserved += p.quantity
    if (p.status === 'DELIVERED') delivered += p.quantity
  }
  expect([m.point.reserved, m.request.reserved, 30 - m.point.onHand, m.request.delivered]).toEqual([
    reserved,
    reserved,
    delivered,
    delivered,
  ])
}
type Op = Action | 'create'
type Input = { user: string; id: string; v: number | null; q: number }
type Model = { changes: number }
abstract class Command implements fc.Command<Model, Store> {
  abstract op: Op
  constructor(readonly input: Input) {}
  check() {
    return true
  }
  toString() {
    return this.op + JSON.stringify(this.input)
  }
  run(m: Model, s: Store) {
    const before = structuredClone(s)
    const { user, id, v, q } = this.input,
      caller = actor(user),
      old = s.tasks.get(id),
      op = this.op
    const version = v ?? old?.version ?? 1
    try {
      if ((op === 'create' || op === 'cancel') !== (caller.role === 'coordinator')) return
      if (!old && op !== 'create') return
      const d =
        op === 'create'
          ? decideCreate(old, { ...cmd, pickupId: id, quantity: q }, now)
          : decideTransition(old!, op, version, caller, now)
      if (d.kind === 'done') {
        expect(d.existing).toEqual(old)
        return
      }
      expect(d.next.version).toBe((old?.version ?? 0) + 1)
      if (op === 'create' || op === 'cancel' || op === 'deliver') {
        Object.assign(s, applyLinked(s.point, s.request, d.next.quantity, op))
        m.changes++
      }
      s.tasks.set(id, d.next)
      if (op === 'deliver') {
        expect(decideTransition(d.next, op, version, caller, now)).toEqual({
          kind: 'done',
          existing: d.next,
        })
        expect(s.request.delivered - before.request.delivered).toBe(d.next.quantity)
      }
    } catch (e) {
      if (!(e instanceof Problem)) throw e
      expect(s).toEqual(before)
    } finally {
      if (op === 'claim' || op === 'release') {
        expect(s.point).toEqual(before.point)
        expect(s.request).toEqual(before.request)
      }
      expect([s.point.version, s.request.version]).toEqual([m.changes + 1, m.changes + 1])
      checkInvariants(s)
    }
  }
}
class CreateCmd extends Command {
  op = 'create' as const
}
class ClaimCmd extends Command {
  op = 'claim' as const
}
class ReleaseCmd extends Command {
  op = 'release' as const
}
class DeliverCmd extends Command {
  op = 'deliver' as const
}
class CancelCmd extends Command {
  op = 'cancel' as const
}
it('P1 P2 P5 P8 P10 counters, ledger, versions, release and delivery after every command', () => {
  const input = fc.record({
    user: fc.constantFrom('admin', 'maya', 'arjun'),
    id: fc.constantFrom('a', 'b', 'c'),
    v: fc.option(fc.integer({ min: 1, max: 8 }), { freq: 2 }),
    q: fc.integer({ min: 1, max: 25 }),
  })
  const commands = fc.commands(
    [CreateCmd, ClaimCmd, ReleaseCmd, DeliverCmd, CancelCmd].map((C) => input.map((x) => new C(x))),
    { maxCommands: 60 },
  )
  fc.assert(
    fc.property(commands, amount, (cmds, n) => {
      const x = { id: 'a', user: 'admin', v: null, q: 1 + (n % 24) },
        y = { ...x, user: 'maya' }
      const prefix = [
        new CreateCmd(x),
        new ClaimCmd(y),
        new ReleaseCmd(y),
        new ClaimCmd(y),
        new DeliverCmd(y),
      ]
      fc.modelRun(() => ({ model: { changes: 0 }, real: fresh() }), [...prefix, ...cmds])
    }),
    runs,
  )
})
