import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { once } from 'node:events'

function ready() {
  return new Promise<boolean>((resolve) => {
    const socket = connect(8011, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}
export default async function setup() {
  Object.assign(process.env, {
    AWS_ENDPOINT_URL_DYNAMODB: 'http://127.0.0.1:8011',
    AWS_REGION: 'us-east-1',
    AWS_ACCESS_KEY_ID: 'local',
    AWS_SECRET_ACCESS_KEY: 'local',
  })
  if (await ready()) throw new Error('Stop the development database on port 8011 before running tests.')
  const cwd = fileURLToPath(new URL('../../', import.meta.url))
  const java = spawn(
    '.local/jdk21.0.13_1/bin/java',
    [
      '-Djava.library.path=.local/ddb/DynamoDBLocal_lib',
      '-jar',
      '.local/ddb/DynamoDBLocal.jar',
      '-inMemory',
      '-port',
      '8011',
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
    if (await ready())
      return async () => {
        java.kill()
        await closed
      }
    await sleep(250)
  }
  java.kill()
  throw Error('DynamoDB Local did not start')
}
