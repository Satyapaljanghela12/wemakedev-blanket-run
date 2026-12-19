import type {
  APIGatewayProxyEventV2WithJWTAuthorizer as Event,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda'
import { Problem } from './problem.js'
import { route } from './router.js'
import { isRace } from './service.js'
import type { ApiError } from './contract.js'

function problem(e: unknown) {
  if (e instanceof Problem) return e
  const err = e as { name?: string; $retryable?: unknown } | null
  if (
    err?.$retryable ||
    isRace(e) ||
    [
      'Throttling',
      'ThrottlingException',
      'ProvisionedThroughputExceededException',
      'InternalServerError',
      'TransactionCanceledException',
      'RequestLimitExceeded',
      'ServiceUnavailable',
      'TimeoutError',
    ].includes(err?.name ?? '')
  )
    return new Problem(503, 'RETRY', 'Service busy. Refresh and try again.')
  return new Problem(500, 'ERROR', 'Something went wrong. Refresh and try again.')
}
export async function handler(event: Event): Promise<APIGatewayProxyStructuredResultV2> {
  const {
    routeKey,
    requestContext: { requestId },
  } = event
  let status = 200
  let result: Awaited<ReturnType<typeof route>> | ApiError
  try {
    result = await route(event)
  } catch (e) {
    const p = problem(e)
    status = p.status
    result = { code: p.code, message: p.message, requestId }
  }
  console.log(
    JSON.stringify({
      requestId,
      routeKey,
      status,
      code: 'code' in result ? result.code : undefined,
      recordId: 'id' in result ? result.id : undefined,
      state: 'status' in result ? result.status : undefined,
      version: 'version' in result ? result.version : undefined,
    }),
  )
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(result),
  }
}
