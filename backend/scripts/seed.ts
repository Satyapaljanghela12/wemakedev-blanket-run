import { pathToFileURL } from 'node:url'
import { randomInt } from 'node:crypto'

export function configureLocal() {
  Object.assign(process.env, {
    TABLE_NAME: process.env.LOCAL_TABLE ?? 'BlanketLocal',
    AWS_REGION: 'us-east-1',
    AWS_ENDPOINT_URL_DYNAMODB: 'http://127.0.0.1:8011',
    AWS_ACCESS_KEY_ID: 'local',
    AWS_SECRET_ACCESS_KEY: 'local',
  })
}
const rows = [
  [
    'College Gate',
    'Meet at the north gate security desk.',
    10,
    'Shelter A',
    'Ring the bell at reception.',
    10,
  ],
  [
    'Lakeside Library',
    'Use the courtyard entrance.',
    36,
    'Sunrise Shelter',
    'Ask for the duty manager.',
    24,
  ],
  [
    'Community Hall',
    'Collect from the main lobby.',
    28,
    'Hope House',
    'Enter through the blue door.',
    32,
  ],
  ['West End School', 'Meet at Gate 2.', 22, 'Riverbend Centre', 'Drop off at the front desk.', 18],
] as const

export async function seed(local = false, minimal = false) {
  if (local) configureLocal()
  if (!process.env.TABLE_NAME) throw Error('Set TABLE_NAME or pass --local.')
  const store = await import('../src/store.js')
  const { addSite, createPickup } = await import('../src/service.js')
  if (local) await store.createTable()
  const suffix = minimal ? Date.now().toString() + randomInt(10000, 99999) : ''
  for (const [i, [name, directions, onHand, shelter, drop, requested]] of rows.entries()) {
    const n = suffix || i,
      point = 'point-' + n,
      request = 'request-' + n
    const tag = minimal ? ' · ' + suffix.slice(-5) : ''
    if (!(await store.getItem('POINT', point)))
      await addSite('POINT', { name: name + tag, directions, onHand }, point)
    if (!(await store.getItem('REQUEST', request)))
      await addSite('REQUEST', { name: shelter + tag, directions: drop, requested }, request)
    if (minimal) {
      await createPickup({ pickupId: 'run-' + n, pointId: point, requestId: request, quantity: 10 })
      console.log('Fresh pickup run-' + n + ' for College Gate' + tag)
      return
    }
  }
  for (const [i, [p, r, quantity]] of [
    [3, 2, 6],
    [2, 3, 12],
    [1, 1, 15],
  ].entries()) {
    await createPickup({
      pickupId: 'run-' + i,
      pointId: 'point-' + p,
      requestId: 'request-' + r,
      quantity,
    })
  }
  console.log('Demo drive ready.')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await seed(process.argv.includes('--local'), process.argv.includes('--minimal'))
