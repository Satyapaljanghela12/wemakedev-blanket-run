import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { seed } from './seed.js'
await seed(true)
const { handler } = await import('../src/handler.js')
const sessions = new Map<string, string>()
const port = Number(process.env.LOCAL_PORT ?? 8012)
export const gateway = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  try {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname.replace(/^\/api\//, '/')
    const match = /^\/session\/(coordinator|maya|arjun)$/.exec(path)
    if (req.method === 'POST' && match) {
      const session = randomUUID()
      sessions.set(session, match[1])
      res.end(JSON.stringify({ session }))
      return
    }
    const username = sessions.get(req.headers.authorization?.replace(/^Bearer /, '') ?? '')
    const claims = username
      ? {
          sub: username,
          username,
          token_use: 'access',
          'cognito:groups': username === 'coordinator' ? '[coordinator]' : '[volunteer]',
        }
      : undefined
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const action = /^\/pickups\/([^/]+)\/(claim|release|deliver|cancel)$/.exec(path)
    const result = await handler({
      routeKey: req.method + ' ' + (action ? '/pickups/{id}/' + action[2] : path),
      rawPath: path,
      pathParameters: action ? { id: action[1] } : {},
      requestContext: { requestId: randomUUID(), authorizer: { jwt: { claims } } },
      body: Buffer.concat(chunks).toString(),
    } as unknown as Parameters<typeof handler>[0])
    res.writeHead(result.statusCode!)
    res.end(result.body)
  } catch {
    res.writeHead(500)
    res.end(JSON.stringify({ code: 'ERROR', message: 'Check the local server.' }))
  }
}).listen(port, '127.0.0.1', () => {
  if (port) console.log('Local API on http://127.0.0.1:' + port)
})
