import { check, UserError } from '../shared/validate.ts'
import type { ModelConfig } from '../shared/types.ts'
export const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host)
export function endpoint(raw: string, consent: boolean, localHttp = true) {
  let value: URL
  try {
    value = new URL(raw)
  } catch {
    throw new UserError('Enter a complete address including http:// or https://.')
  }
  const host = value.hostname
  const lan = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) && /^\d+\.\d+\.\d+\.\d+$/.test(host)
  const local = loopback(host)
  check(
    value.protocol === 'https:' ||
      (value.protocol === 'http:' && (local || (localHttp && (lan || host.endsWith('.local'))))),
    'Use HTTPS outside your home network.',
  )
  check(
    !value.username && !value.password && !value.hash && !value.search,
    'Keep credentials out of the endpoint address.',
  )
  check(local || consent, 'Confirm that you trust this remote endpoint before connecting.')
  return value.href.replace(/\/+$/, '')
}
export function validateModel(m: ModelConfig) {
  const url = endpoint(m.url, m.consent)
  if (m.provider === 'openai')
    check(url === 'https://api.openai.com/v1', 'Use OpenAI-compatible for a custom server.')
  if ([m.chat, m.reasoning, m.categorization].some((name) => /(:cloud|-cloud)(:|$)/i.test(name)))
    check(m.consent, 'That model may run in the cloud. Approve remote inference or select a local model.')
  return url
}
export function remoteModel(m: ModelConfig) {
  try {
    return (
      !loopback(new URL(m.url).hostname) ||
      [m.chat, m.reasoning, m.categorization].some((name) => /(:cloud|-cloud)(:|$)/i.test(name))
    )
  } catch {
    return true
  }
}
const permissions = () =>
  location.protocol === 'chrome-extension:' ? (globalThis as any).chrome?.permissions : null
const origins = (url: string) => {
  const parsed = new URL(url)
  return [parsed.protocol + '//' + parsed.hostname + '/*']
}
export async function grant(url: string) {
  const permissionsApi = permissions()
  if (permissionsApi)
    check(
      await permissionsApi.request({ origins: origins(url) }),
      'Folio needs permission for that host to connect.',
    )
}
export async function request(
  url: string,
  token: string,
  body?: unknown,
  timeout = 60000,
  signal?: AbortSignal,
) {
  const perm = permissions()
  if (perm)
    check(await perm.contains({ origins: origins(url) }), 'Grant host access in connection settings first.')
  const timer = AbortSignal.timeout(timeout)
  let response
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ? AbortSignal.any([timer, signal]) : timer,
    })
  } catch {
    throw new UserError(
      signal?.aborted
        ? 'Canceled.'
        : timer.aborted
          ? 'Connection timed out.'
          : 'Could not reach the endpoint. Check the address, server and allowed origins.',
    )
  }
  let json: any
  try {
    json = await response.json()
  } catch {
    throw new UserError('Expected a JSON response. Check the base address.')
  }
  return { ok: response.ok, status: response.status, json }
}
