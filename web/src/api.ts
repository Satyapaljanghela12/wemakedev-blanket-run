import type {
  Board,
  PointView,
  RequestView,
  PickupResponse,
  ApiError,
  ErrorCode,
} from '../../backend/src/contract'
export type { Board, PointView, RequestView, PickupResponse }
import { UserManager, WebStorageStateStore } from 'oidc-client-ts'

export const local = import.meta.env.DEV && !import.meta.env.VITE_API_URL
const base = local ? '/api' : import.meta.env.VITE_API_URL
const origin = window.location.origin + '/'
const login = import.meta.env.VITE_LOGIN_ORIGIN
const issuer = import.meta.env.VITE_ISSUER
const clientId = import.meta.env.VITE_CLIENT_ID
const manager =
  !local &&
  base &&
  issuer &&
  clientId &&
  login &&
  new UserManager({
    authority: issuer,
    client_id: clientId,
    redirect_uri: origin,
    scope: 'openid',
    response_type: 'code',
    loadUserInfo: false,
    automaticSilentRenew: false,
    userStore: new WebStorageStateStore({ store: sessionStorage }),
    metadata: {
      issuer,
      authorization_endpoint: login + '/oauth2/authorize',
      token_endpoint: login + '/oauth2/token',
      jwks_uri: issuer + '/.well-known/jwks.json',
    },
  })

export async function switchAccount(name: string) {
  if (!local) return
  const res = await fetch('/api/session/' + name, { method: 'POST' })
  if (!res.ok) throw new Error('Cannot start a local session. Check the demo server.')
  sessionStorage.setItem('demo', (await res.json()).session)
}

export async function start() {
  if (local) {
    if (!sessionStorage.getItem('demo')) await switchAccount('coordinator')
    return true
  }
  if (!manager) throw new Error('Missing deployment settings. Check the Vite configuration.')
  if (/[?&](code|error)=/.test(location.search)) {
    try {
      await manager.signinRedirectCallback()
    } finally {
      history.replaceState({}, '', '/')
    }
  }
  const user = await manager.getUser()
  return !!user && !user.expired
}

export const signIn = () => manager.signinRedirect()
export async function signOut() {
  await manager.removeUser()
  location.assign(login + '/logout?' + new URLSearchParams({ client_id: clientId, logout_uri: origin }))
}

export class Failure extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public requestId?: string,
  ) {
    super(message)
  }
}
export class TimeoutFailure extends Failure {
  constructor() {
    super(0, 'RETRY', 'Couldn’t confirm the result in time. Refreshing the board…')
  }
}
export async function api<T>(path: string, data?: object): Promise<T> {
  const token = local ? sessionStorage.getItem('demo') : (await manager.getUser())?.access_token
  const signal = AbortSignal.timeout(20000)
  try {
    const res = await fetch(base + path, {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, ...(data && { 'Content-Type': 'application/json' }) },
      body: data ? JSON.stringify(data) : undefined,
      signal,
    })
    if (res.status === 401) {
      if (local) sessionStorage.removeItem('demo')
      else {
        await manager.removeUser()
        await signIn()
      }
      throw new Failure(401, 'SIGN_IN', 'Session expired. Sign in again.')
    }
    const result = await res.json()
    if (!res.ok) {
      const { code, message, requestId } = result as ApiError
      throw new Failure(res.status, code ?? 'ERROR', message || 'Please try again.', requestId)
    }
    return result
  } catch (e) {
    if (signal.aborted) throw new TimeoutFailure()
    throw e
  }
}
