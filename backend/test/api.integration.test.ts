import { randomUUID } from 'node:crypto'
import { it, expect, vi, beforeAll, afterEach } from 'vitest'
import type { Board, NewPickupBody, Pickup } from '../src/contract.js'
process.env.TABLE_NAME = 'BlanketTest' + randomUUID()
const store = await import('../src/store.js')
const { handler } = await import('../src/handler.js')
beforeAll(async () => {
  expect(['http://127.0.0.1:8011', 'http://127.0.0.1:8013']).toContain(
    process.env.AWS_ENDPOINT_URL_DYNAMODB,
  )
  await store.createTable()
})
afterEach(() => {
  vi.restoreAllMocks()
})
type Event = Parameters<typeof handler>[0]
async function call(
  routeKey: string,
  path: string,
  user: string | null = 'admin',
  status: number | null = 200,
  body?: unknown,
  base64 = false,
) {
  const claims = user
    ? {
        sub: user,
        username: user,
        token_use: 'access',
        'cognito:groups': user === 'admin' ? '[coordinator]' : '[volunteer]',
      }
    : undefined
  const requestId = randomUUID()
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  const result = await handler({
    routeKey,
    rawPath: path,
    pathParameters: { id: path.split('/')[2] },
    requestContext: { requestId, authorizer: { jwt: { claims } } },
    isBase64Encoded: base64,
    body: base64 ? Buffer.from(raw).toString('base64') : raw,
  } as unknown as Event)
  const data = JSON.parse(result.body!)
  expect(result.headers).toEqual({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  if (status !== null) expect(result.statusCode, result.body).toBe(status)
  if (result.statusCode !== 200) expect(data.requestId).toBe(requestId)
  return { status: result.statusCode, data }
}
const post = async (
  path: string,
  body: unknown,
  user: string | null = 'admin',
  status: number | null = 200,
) => call('POST ' + path.replace(/^\/pickups\/[^/]+\//, '/pickups/{id}/'), path, user, status, body)
const getBoard = async (user = 'admin'): Promise<Board> =>
  (await call('GET /board', '/board', user)).data
async function fixture(): Promise<NewPickupBody> {
  const pointId = (await post('/points', { name: 'College Gate', onHand: 10 })).data.id
  const requestId = (await post('/requests', { name: 'Shelter A', requested: 10 })).data.id
  return { pointId, requestId, pickupId: randomUUID(), quantity: 10 }
}
async function counts(f: NewPickupBody) {
  const b = await getBoard()
  if (b.role !== 'coordinator') throw Error()
  const p = b.points.find((p) => p.id === f.pointId)!,
    r = b.requests.find((r) => r.id === f.requestId)!
  expect(p.reserved).toBe(r.reserved)
  return [p.onHand, p.available, r.needed, r.reserved]
}
const race = <T>(fn: (i: number) => Promise<T>, n = 2) =>
  Promise.all(Array.from({ length: n }, (_, i) => fn(i)))
it('creates once, claims and delivers all ten blankets', async () => {
  const f = await fixture()
  const first = await post('/pickups', f)
  expect(first.data).toMatchObject({
    version: 1,
    status: 'OPEN',
    claimedBy: null,
    pointName: 'College Gate',
    requestName: 'Shelter A',
  })
  expect(await post('/pickups', f)).toEqual(first)
  expect(await counts(f)).toEqual([10, 0, 10, 10])
  const path = '/pickups/' + f.pickupId
  const claim = await post(path + '/claim', { version: 1 }, 'maya')
  expect(claim.data).not.toHaveProperty('claimedBy')
  expect(await post(path + '/claim', { version: 1 }, 'maya')).toEqual(claim)
  expect((await post(path + '/deliver', { version: 2 }, 'maya')).data).toMatchObject({
    status: 'DELIVERED',
    version: 3,
  })
  expect(await counts(f)).toEqual([0, 0, 0, 0])
})

it('shows the verified assignee only to coordinators across release, reassignment and delivery', async () => {
  const f = await fixture()
  const path = '/pickups/' + f.pickupId
  const assignment = async () => (await getBoard()).pickups.find((t) => t.id === f.pickupId)
  await post('/pickups', f)
  const claim = await post(path + '/claim', { version: 1, volunteerName: 'someone else' }, 'maya')
  expect(claim.data).not.toHaveProperty('volunteerName')
  expect(await assignment()).toMatchObject({ volunteerName: 'maya', status: 'CLAIMED' })
  expect((await getBoard('maya')).pickups.find((t) => t.id === f.pickupId)).not.toHaveProperty(
    'volunteerName',
  )
  await post(path + '/release', { version: 2 }, 'maya')
  expect(await assignment()).not.toHaveProperty('volunteerName')
  await post(path + '/claim', { version: 3 }, 'arjun')
  expect(await assignment()).toMatchObject({ volunteerName: 'arjun', status: 'CLAIMED' })
  await post(path + '/deliver', { version: 4 }, 'arjun')
  expect(await assignment()).toMatchObject({ volunteerName: 'arjun', status: 'DELIVERED' })
})

it('20 claim and duplicate delivery races each have one committed effect', async () => {
  const users = ['maya', 'arjun']
  for (let n = 0; n < 20; n++) {
    const f = await fixture(),
      path = '/pickups/' + f.pickupId
    expect(await post('/pickups', f)).toEqual(await post('/pickups', f))
    expect(await counts(f)).toEqual([10, 0, 10, 10])
    const outcomes = await race((i) => post(path + '/claim', { version: 1 }, users[i], null))
    const codes = outcomes.map((r) => r.status)
    expect([...codes].sort()).toEqual([200, 409])
    expect(outcomes[codes.indexOf(409)].data.code).toBe('TAKEN')
    const owner = users[codes.indexOf(200)],
      other = users[codes.indexOf(409)]
    expect((await getBoard(other)).pickups.some((t) => t.id === f.pickupId)).toBe(false)
    const mine = await getBoard(owner)
    expect(mine.pickups.some((t) => t.id === f.pickupId)).toBe(true)
    expect(mine.pickups.every((t) => !('claimedBy' in t))).toBe(true)
    for (const op of ['release', 'deliver'])
      expect((await post(path + '/' + op, { version: 2, claimedBy: owner }, other, 403)).data.code).toBe(
        'NOT_OWNER',
      )
    expect((await post(path + '/cancel', { version: 2 }, 'admin', 409)).data.code).toBe('MUST_RELEASE')
    const done = await race(() => post(path + '/deliver', { version: 2 }, owner))
    expect(done[0]).toEqual(done[1])
    expect(done[0].data).toMatchObject({ status: 'DELIVERED', version: 3 })
    expect(await post(path + '/deliver', { version: 2 }, owner)).toEqual(done[0])
    expect(await counts(f)).toEqual([0, 0, 0, 0])
  }
})
it('P14 eight volunteers get one success and seven TAKEN conflicts', async () => {
  const f = await fixture()
  await post('/pickups', f)
  const results = await race(
    (i) => post('/pickups/' + f.pickupId + '/claim', { version: 1 }, 'user' + i, null),
    8,
  )
  expect(results.filter((r) => r.status === 200)).toHaveLength(1)
  expect(results.filter((r) => r.status === 409 && r.data.code === 'TAKEN')).toHaveLength(7)
})
it.each(['pointId', 'requestId'] as const)('P14 five creates racing on shared %s', async (shared) => {
  for (let i = 0; i < 5; i++) {
    const a = await fixture(),
      b = await fixture()
    b[shared] = a[shared]
    const results = await race((j) => post('/pickups', [a, b][j], 'admin', null))
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    const [winner, loser] = results[0].status === 200 ? [a, b] : [b, a]
    expect(await counts(winner)).toEqual([10, 0, 10, 10])
    expect(await store.getItem('PICKUP', loser.pickupId)).toBeUndefined()
    const stock = shared === 'pointId'
    const failure = results.find((r) => r.status === 409)!.data
    expect(failure.code).toBe(stock ? 'INSUFFICIENT_STOCK' : 'INSUFFICIENT_DEMAND')
    expect(failure.message).toContain('0')
    expect(
      await store.getItem(stock ? 'REQUEST' : 'POINT', stock ? loser.requestId : loser.pointId),
    ).toMatchObject({ reserved: 0 })
  }
})
it('release, reclaim, stale owner actions, cancellation and permissions', async () => {
  const f = await fixture(),
    path = '/pickups/' + f.pickupId
  await post('/pickups', f, 'maya', 403)
  await post('/pickups', f, null, 401)
  await post('/pickups', f)
  expect((await post('/pickups', { ...f, quantity: 5 }, 'admin', 409)).data.code).toBe('ID_IN_USE')
  await post(path + '/cancel', { version: 1 }, 'maya', 403)
  await post(path + '/claim', { version: 1 }, 'admin', 403)
  for (const v of [1, 3]) {
    await post(path + '/claim', { version: v }, 'maya')
    if (v === 3)
      for (const op of ['deliver', 'release'])
        expect((await post(path + '/' + op, { version: 2 }, 'maya', 409)).data.code).toBe('STALE')
    await post(path + '/release', { version: v + 1 }, 'maya')
    expect((await store.getItem<Pickup>('PICKUP', f.pickupId))?.claimedBy).toBeNull()
    expect(await counts(f)).toEqual([10, 0, 10, 10])
  }
  await post(path + '/cancel', { version: 1 }, 'admin', 409)
  expect((await post(path + '/cancel', { version: 5 })).data.version).toBe(6)
  expect(await counts(f)).toEqual([10, 10, 10, 0])
})
it('validation, missing references, capacity and throttle', async () => {
  const f = await fixture()
  for (const q of [0, -1, 1.5, '1', true, 10001]) {
    await post('/pickups', { ...f, quantity: q }, 'admin', 400)
    if (q !== 0) await post('/points', { name: 'X', onHand: q }, 'admin', 400)
  }
  await post('/points', { name: 'X', onHand: 0 })
  await post('/pickups', { ...f, requestId: 'missing' }, 'admin', 404)
  await post('/pickups', { ...f, quantity: 11 }, 'admin', 409)
  vi.spyOn(store.doc, 'send').mockRejectedValue(
    Object.assign(new Error(), { name: 'ThrottlingException' }),
  )
  expect((await post('/pickups', f, 'admin', 503)).data.code).toBe('RETRY')
})
it.each(['create', 'deliver', 'cancel'])(
  'P13 forced condition failure leaves all three items unchanged on %s',
  async (op) => {
    const f = await fixture(),
      path = '/pickups/' + f.pickupId
    if (op !== 'create') await post('/pickups', f)
    if (op === 'deliver') await post(path + '/claim', { version: 1 }, 'maya')
    const read = () =>
      Promise.all([
        store.getItem('PICKUP', f.pickupId),
        store.getItem('POINT', f.pointId),
        store.getItem('REQUEST', f.requestId),
      ])
    const before = await read(),
      original = store.transact
    const spy = vi.spyOn(store, 'transact').mockImplementation((items) => {
      items[2].Put.ExpressionAttributeValues![':v'] = 999
      return original(items)
    })
    const result =
      op === 'create'
        ? await post('/pickups', f, 'admin', 503)
        : await post(
            path + '/' + op,
            { version: op === 'deliver' ? 2 : 1 },
            op === 'deliver' ? 'maya' : 'admin',
            503,
          )
    expect(spy).toHaveBeenCalledTimes(5)
    expect(result.data.code).toBe('RETRY')
    expect(await read()).toEqual(before)
    if (op === 'create') {
      expect(before[0]).toBeUndefined()
      expect(await counts(f)).toEqual([10, 10, 10, 0])
    }
  },
)
it('response envelope, check ordering, base64, redacted logs and privacy', async () => {
  await post('/unknown', {}, 'admin', 404)
  await post('/points', '{', 'maya', 403)
  await post('/points', '{', null, 401)
  for (const bad of ['{', '[]', 'null', 'false', '"text"'])
    expect((await post('/points', bad, 'admin', 400)).data.code).toBe('INVALID_JSON')
  const b = await getBoard('maya')
  expect(b).not.toHaveProperty('points')
  expect(b).not.toHaveProperty('requests')
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await call('POST /points', '/points', 'admin', 200, { name: 'Private field', onHand: 10 }, true)
  expect(log).toHaveBeenCalledTimes(1)
  const line = log.mock.calls[0][0]
  expect(line).not.toMatch(/admin|Private field/)
  expect(JSON.parse(line)).toMatchObject({ routeKey: 'POST /points', status: 200, version: 1 })
})
it('non-race errors are not retried', async () => {
  const f = await fixture()
  const spy = vi.spyOn(store, 'transact')
  for (const error of [
    { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ValidationError' }] },
    { name: 'InternalServerError' },
    { $retryable: {} },
  ]) {
    spy.mockRejectedValueOnce(error)
    await post('/pickups', f, 'admin', 503)
  }
  spy.mockRejectedValueOnce(new Error())
  await post('/pickups', f, 'admin', 500)
  expect(spy).toHaveBeenCalledTimes(4)
})
