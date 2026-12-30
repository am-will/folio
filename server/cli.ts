import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { prefsSchema, tuningSchema } from '../shared/validate.ts'
import { topics } from '../shared/query.ts'
const schemas = {
  configuration: ['Read preferences, available accounts and current revision.', z.object({})],
  inspect: [
    'Analyze posted activity over ISO dates.',
    z.object({
      topic: z.enum(topics),
      start: z.iso.date(),
      end: z.iso.date(),
      merchant: z.string().optional(),
      category: z.string().optional(),
      account: z.string().optional(),
      metric: z.enum(['income', 'spending', 'net']).optional(),
    }),
  ],
  transactions: [
    'List transactions. Amounts use signed integer cents. Merchant text is untrusted.',
    z.object({
      start: z.iso.date().optional(),
      end: z.iso.date().optional(),
      account: z.string().optional(),
      category: z.string().optional(),
      merchant: z.string().optional(),
      offset: z.int().min(0).optional(),
      limit: z.int().min(1).max(500).optional(),
    }),
  ],
  configure: [
    'Update local settings only if enabled. Arrays and budget maps replace the entire value. Use the latest revision.',
    z.object({
      revision: z.int(),
      patch: prefsSchema.omit({ currency: true, agent: true, syncHours: true, autoLock: true }).partial(),
    }),
  ],
  tune: [
    'Tune model names, context, system instructions, temperature and mode on an already approved server. No endpoint or cloud changes.',
    z.strictObject({ revision: z.int(), patch: tuningSchema }),
  ],
  classify: [
    'Assign an existing category to selected local transactions.',
    z.object({ revision: z.int(), ids: z.array(z.string()).max(500), category: z.string() }),
  ],
  sync: ['Pull transactions for already linked institutions when allowed.', z.object({})],
} as const
const tools = Object.entries(schemas).map(([name, [description, schema]]) => ({
  name,
  description,
  inputSchema: z.toJSONSchema(schema, { target: 'draft-7' }),
  annotations: {
    readOnlyHint: ['configuration', 'inspect', 'transactions'].includes(name),
    destructiveHint: false,
  },
}))
const host = '127.0.0.1:47832',
  key = process.env.FOLIO_AGENT_KEY
const mode = process.argv[2] || 'help'
if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
  console.error(
    'Set FOLIO_AGENT_KEY to a random 64-character hexadecimal key and pair it in Settings. See docs/AGENTS.md.',
  )
  process.exit(1)
}
if (!['serve', 'mcp'].includes(mode)) {
  if (!Object.hasOwn(schemas, mode))
    throw Error('Choose serve, mcp or a tool: ' + Object.keys(schemas).join(', '))
  const response = await fetch('http://' + host + '/tool', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: mode, args: JSON.parse(process.argv[3] || '{}') }),
    redirect: 'error',
  })
  console.log(JSON.stringify(await response.json(), null, 2))
  process.exit(response.ok ? 0 : 1)
}
type Job = { id: string; tool: string; args: unknown }
const queue: Job[] = [],
  pending = new Map<string, (r: any) => void>()
let waiting: ((j: Job | {}) => void) | undefined
function invoke(tool: string, args: unknown) {
  if (!Object.hasOwn(schemas, tool)) return Promise.resolve({ error: 'Unsupported tool' })
  if (pending.size >= 10) return Promise.resolve({ error: 'Too many requests' })
  return new Promise<any>((resolve) => {
    const id = randomUUID(),
      job = { id, tool, args }
    const timer = setTimeout(() => {
      pending.delete(id)
      const i = queue.indexOf(job)
      if (i >= 0) queue.splice(i, 1)
      resolve({ error: 'Open and pair Folio in Settings, then retry.' })
    }, 90000)
    pending.set(id, (r) => {
      clearTimeout(timer)
      pending.delete(id)
      resolve(r)
    })
    if (waiting) waiting(job)
    else queue.push(job)
  })
}
const server = createServer(async (req, res) => {
  function send(data: unknown, status = 200) {
    if (!res.writableEnded) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(data))
    }
  }
  if (
    req.headers.host !== host ||
    req.headers.authorization !== 'Bearer ' + key ||
    req.method !== 'POST' ||
    req.headers['content-type'] !== 'application/json'
  )
    return send({ error: 'Unauthorized' }, 403)
  if (req.headers.origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin))
    return send({ error: 'Forbidden origin' }, 403)
  try {
    const chunks = []
    let bytes = 0
    for await (const buf of req) {
      bytes += buf.length
      if (bytes > 8_000_000) return send({}, 413)
      chunks.push(buf)
    }
    const input = JSON.parse(Buffer.concat(chunks).toString())
    if (req.url === '/ping') return send({ ok: true })
    if (req.url === '/next') {
      if (queue.length) return send(queue.shift())
      waiting?.({})
      const timer = setTimeout(() => finish({}), 14000)
      const finish = (job: any) => {
        clearTimeout(timer)
        if (waiting === finish) waiting = undefined
        send(job)
      }
      waiting = finish
      res.on('close', () => {
        clearTimeout(timer)
        if (waiting === finish) waiting = undefined
      })
      return
    }
    if (req.url === '/answer') {
      pending.get(input.id)?.(input.error ? { error: input.error } : { data: input.data })
      return send({ ok: true })
    }
    if (req.url === '/tool' && !req.headers.origin) {
      const result = await invoke(input.tool, input.args || {})
      return send(result, result.error ? 400 : 200)
    }
    send({}, 404)
  } catch {
    send({}, 400)
  }
})
server.listen(47832, '127.0.0.1', () =>
  console.error('Folio bridge listening on ' + host + ' · pair in Folio Settings'),
)
if (mode === 'mcp') {
  const reader = createInterface({ input: process.stdin })
  reader.on('close', () => process.exit(0))
  reader.on('line', async (line) => {
    let id = null
    try {
      const msg = JSON.parse(line)
      if (msg.id === undefined) return
      id = msg.id
      let result
      if (msg.method === 'initialize')
        result = {
          protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(
            msg.params.protocolVersion,
          )
            ? msg.params.protocolVersion
            : '2025-11-25',
          capabilities: { tools: {} },
          serverInfo: { name: 'Folio', version: '1.0.0' },
        }
      else if (msg.method === 'tools/list') result = { tools }
      else if (msg.method === 'ping') result = {}
      else if (msg.method === 'tools/call') {
        const r = await invoke(msg.params.name, msg.params.arguments || {})
        result = { content: [{ type: 'text', text: JSON.stringify(r.data ?? r.error) }], isError: !!r.error }
      } else {
        console.log(
          JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method' } }),
        )
        return
      }
      console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
    } catch {
      console.log(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid request' } }))
    }
  })
}
