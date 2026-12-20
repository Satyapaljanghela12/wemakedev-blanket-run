import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { planPickups, totals, type Drive } from '../../web/src/planner.js'

function drive(supply: number[], requests: number[][]): Drive {
  const site = (id: string) => ({
    id,
    name: id,
    createdAt: '2026-12-20T00:00:00Z',
    directions: '',
    version: 1,
  })
  return {
    role: 'coordinator',
    username: 'test',
    pickups: [],
    points: supply.map((available, i) => ({
      ...site('p' + i),
      available,
      reserved: 2,
      onHand: available + 2,
    })),
    requests: requests.map(([delivered, reserved, available], i) => ({
      ...site('s' + i),
      requested: delivered + reserved + available,
      needed: reserved + available,
      delivered,
      reserved,
      available,
    })),
  }
}
it('prioritizes the least-covered requests and honors previous reservations', () => {
  const b = drive(
    [10],
    [
      [0, 0, 10],
      [2, 4, 4],
      [0, 0, 20],
    ],
  )
  expect(totals(b)).toMatchObject({ delivered: 2, assigned: 4, gap: 34, shortage: 24 })
  const trips = planPickups(b, 9)
  expect(trips.map((t) => [t.request.id, t.quantity])).toEqual([
    ['s2', 6],
    ['s0', 3],
  ])
})
it('uses an exact stock match before splitting trips and resolves equal shares consistently', () => {
  const b = drive(
    [8, 5],
    [
      [0, 0, 10],
      [0, 0, 10],
    ],
  )
  expect(planPickups(b, 9).map((t) => [t.request.id, t.point.id, t.quantity])).toEqual([
    ['s0', 'p1', 5],
    ['s1', 'p0', 4],
  ])
  expect(planPickups(drive([], []), 10)).toEqual([])
  expect(
    planPickups(
      drive(
        [20],
        [
          [0, 0, 0],
          [6, 4, 0],
        ],
      ),
      15,
    ),
  ).toEqual([])
})
it('conserves stock and demand for 500 generated allocation plans without mutating the board', () => {
  const count = fc.integer({ min: 0, max: 3000 })
  fc.assert(
    fc.property(
      fc.array(count, { maxLength: 14 }),
      fc.array(fc.tuple(count, count, count), { maxLength: 14 }),
      fc.integer({ min: 0, max: 40000 }),
      (p, r, budget) => {
        const b = drive(p, r)
        const before = structuredClone(b)
        const trips = planPickups(b, budget)
        expect(b).toEqual(before)
        expect(trips.reduce((n, t) => n + t.quantity, 0)).toBe(
          Math.min(
            budget,
            p.reduce((n, x) => n + x, 0),
            r.reduce((n, x) => n + x[2], 0),
          ),
        )
        for (const t of trips) expect(t.quantity > 0 && Number.isSafeInteger(t.quantity)).toBe(true)
        for (const point of b.points)
          expect(
            trips.filter((t) => t.point === point).reduce((n, t) => n + t.quantity, 0),
          ).toBeLessThanOrEqual(point.available)
        for (const request of b.requests)
          expect(
            trips.filter((t) => t.request === request).reduce((n, t) => n + t.quantity, 0),
          ).toBeLessThanOrEqual(request.available)
      },
    ),
    { numRuns: 500 },
  )
})
