import { it, expect } from 'vitest'
import * as fc from 'fast-check'
import * as v from '../src/validate.js'

it('P12 validation accepts only safe counts, versions, valid IDs and trimmed fields', () => {
  const arbitrary = fc.oneof(
    fc.integer(),
    fc.double(),
    fc.boolean(),
    fc.string(),
    fc.constant(null),
    fc.integer({ min: 0, max: 10000 }),
  )
  function check(run: () => unknown, valid: boolean, value: unknown) {
    if (valid) expect(run()).toBe(value)
    else expect(run).toThrow(expect.objectContaining({ status: 400, code: 'INVALID_INPUT' }))
  }
  fc.assert(
    fc.property(arbitrary, fc.string(), fc.integer({ min: 0, max: 260 }), (x, s, n) => {
      for (const min of [0, 1] as const)
        check(
          () => v.count(x, min),
          typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= 10000,
          x,
        )
      check(() => v.version(x), typeof x === 'number' && Number.isSafeInteger(x) && x >= 1, x)
      for (const value of [x, s, ' ' + 'a'.repeat(n) + ' ', 'z'.repeat(n)]) {
        const text = typeof value === 'string' ? value.trim() : undefined
        check(() => v.id(value), typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value), value)
        check(() => v.name(value), !!text && text.length <= 80, text)
        check(() => v.directions(value), text !== undefined && text.length <= 240, text)
      }
    }),
    { numRuns: 200 },
  )
  for (const x of [true, false, NaN, Infinity, -Infinity, 1.5, 10001, -1, '1', null])
    check(() => v.count(x, 0), false, x)
  expect(v.directions()).toBe('')
})
