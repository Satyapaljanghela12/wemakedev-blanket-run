import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { once } from 'node:events'

function ready(port: number) {
  return new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}
export default async function setup() {
  // Preserve the user's in-memory drive if the demo is running.
  const port = (await ready(8011)) ? 8013 : 8011
  if (await ready(port)) throw new Error('Both test database ports are busy.')
  Object.assign(process.env, {
    AWS_ENDPOINT_URL_DYNAMODB: 'http://127.0.0.1:' + port,
    AWS_REGION: 'us-east-1',
    AWS_ACCESS_KEY_ID: 'local',
    AWS_SECRET_ACCESS_KEY: 'local',
  })
  const cwd = fileURLToPath(new URL('../../', import.meta.url))
  const java = spawn(
    '.local/jdk21.0.13_1/bin/java',
    [
      '-Djava.library.path=.local/ddb/DynamoDBLocal_lib',
      '-jar',
      '.local/ddb/DynamoDBLocal.jar',
      '-inMemory',
      '-port',
      String(port),
      '-disableTelemetry',
    ],
    { cwd, windowsHide: true, stdio: 'inherit' },
  )
  let failure: Error | undefined
  java.once('error', (e) => {
    failure = e
  })
  const closed = once(java, 'close').catch(() => {})
  for (let i = 0; i < 100; i++) {
    if (failure) throw failure
    if (java.exitCode !== null) break
    if (await ready(port))
      return async () => {
        java.kill()
        await closed
      }
    await sleep(250)
  }
  java.kill()
  throw Error('DynamoDB Local did not start')
}
