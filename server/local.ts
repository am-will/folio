// Optional per-user, loopback-only connector. The desktop extension itself
// never starts this server. Closing the extension stops all sync requests.
import { createServer } from 'node:http'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { handle, type Env, type Storage } from './connector.ts'
import type { PlaidCall } from './plaid.ts'

export function localStorage(dir: string, secret: Buffer): Storage {
  const path = join(dir, 'connector.enc')
  if (secret.length !== 32) throw Error('The connector encryption key must be 32 bytes.')
  return {
    async read() {
      let buf: Buffer
      try {
        buf = await readFile(path)
      } catch (e: any) {
        if (e.code === 'ENOENT') return
        throw e
      }
      const cipher = createDecipheriv('aes-256-gcm', secret, buf.subarray(0, 12))
      cipher.setAuthTag(buf.subarray(12, 28))
      return JSON.parse(Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString('utf8'))
    },
    async write(data) {
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', secret, iv)
      const encoded = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()])
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const tmp = path + '.' + randomBytes(8).toString('hex')
      await writeFile(tmp, Buffer.concat([iv, cipher.getAuthTag(), encoded]), {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      })
      await rename(tmp, path)
    },
  }
}
export function localServer(env: Env, store: Storage, api?: PlaidCall) {
  let tail = Promise.resolve()
  return createServer(async (req, res) => {
    const finish = (code: number, text = '{}') => {
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(text)
    }
    const host = '127.0.0.1:' + req.socket.localPort
    if (
      req.headers.host !== host ||
      req.url !== '/folio' ||
      req.method !== 'POST' ||
      req.headers['content-type'] !== 'application/json'
    )
      return finish(403)
    if (req.headers.origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin)) return finish(403)
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4096) return finish(413)
        chunks.push(chunk)
      }
      const request = new Request('http://' + host + '/folio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization || '' },
        body: Buffer.concat(chunks).toString(),
      })
      const run = () => handle(request, env, store, api)
      const response = tail.then(run, run)
      tail = response.then(
        () => {},
        () => {},
      )
      const r = await response
      finish(r.status, await r.text())
    } catch {
      finish(500)
    }
  })
}
export function launch() {
  const {
    PLAID_ENV = 'sandbox',
    PLAID_CLIENT_ID,
    PLAID_SECRET,
    FOLIO_PAIRING_KEY,
    FOLIO_STORAGE_KEY,
  } = process.env
  if (
    !PLAID_CLIENT_ID ||
    !PLAID_SECRET ||
    !FOLIO_PAIRING_KEY ||
    FOLIO_PAIRING_KEY.length < 32 ||
    !FOLIO_STORAGE_KEY ||
    !/^[a-f0-9]{64}$/i.test(FOLIO_STORAGE_KEY) ||
    FOLIO_PAIRING_KEY === FOLIO_STORAGE_KEY ||
    (PLAID_ENV !== 'sandbox' && PLAID_ENV !== 'production')
  ) {
    throw Error('Check your private connector environment file. See connector.html for setup steps.')
  }
  const env: Env = { PLAID_ENV, PLAID_CLIENT_ID, PLAID_SECRET, FOLIO_PAIRING_KEY }
  const db = localStorage(join(homedir(), '.folio', PLAID_ENV), Buffer.from(FOLIO_STORAGE_KEY, 'hex'))
  const server = localServer(env, db)
  server.listen(48731, '127.0.0.1', () =>
    console.log('Folio connector · ' + PLAID_ENV + ' · http://127.0.0.1:48731 · Ctrl+C to stop'),
  )
  const close = () => server.close()
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}
