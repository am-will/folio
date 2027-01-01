import { z } from 'zod'
import { grant, request } from './network.ts'
import { state, operate } from './engine.ts'
import { check, prefsSchema, errorText, tuningSchema } from '../shared/validate.ts'
import { analyse, topics } from '../shared/query.ts'
import { resolveRows } from '../shared/finance.ts'

const endpoint = 'http://127.0.0.1:47832'
const querySchema = z.object({
  topic: z.enum(topics),
  start: z.iso.date(),
  end: z.iso.date(),
  merchant: z.string().optional(),
  category: z.string().optional(),
  account: z.string().optional(),
  metric: z.enum(['income', 'spending', 'net']).optional(),
})
// Validate each request against the current user's grants. Never expose the
// raw vault, network controls, notes, credentials or other browser APIs.
export async function agentCall(tool: string, args: any = {}) {
  const current = state(),
    p = current.preferences
  const data = {
    ...current,
    rows: resolveRows(current.rows, p, current.accounts),
  }
  check(p.agent.read, 'Agent access is disabled.')
  switch (tool) {
    case 'configuration':
      return {
        demo: data.demo,
        revision: data.rev,
        preferences: p,
        accounts: current.accounts.map(({ id, name, currency }) => ({ id, name, currency })),
        model: {
          chat: data.model.chat,
          reasoning: data.model.reasoning,
          categorization: data.model.categorization,
          temperature: data.model.temperature,
          context: data.model.context,
          mode: data.model.mode,
          system: data.model.system,
        },
      }
    case 'inspect': {
      const q = querySchema.parse(args)
      check(q.start <= q.end, 'Choose an end date after the start.')
      return analyse(q, data)
    }
    case 'transactions': {
      const { start, end, limit, offset, category, account, merchant } = z
        .object({
          start: z.iso.date().optional(),
          end: z.iso.date().optional(),
          limit: z.int().min(1).max(500).default(100),
          offset: z.int().min(0).default(0),
          account: z.string().optional(),
          category: z.string().optional(),
          merchant: z.string().optional(),
        })
        .parse(args)
      const list = data.rows.filter(
        (r) =>
          (!start || r.date >= start) &&
          (!end || r.date <= end) &&
          (!category || r.category === category) &&
          (!account || r.account === account) &&
          (!merchant || r.name.toLowerCase().includes(merchant.toLowerCase())),
      )
      return {
        currency: p.currency,
        count: list.length,
        rows: list
          .slice(offset, offset + limit)
          .map(({ id, name, amount, account, category, date, kind, pending }) => ({
            id,
            name,
            amount,
            account,
            category,
            date,
            kind,
            pending: !!pending,
          })),
      }
    }
    case 'configure': {
      check(p.agent.configure, 'Editing local settings is disabled.')
      const { revision, patch } = z.object({ revision: z.int(), patch: prefsSchema.partial() }).parse(args)
      await operate('preferences', { rev: revision, patch }, true)
      return { saved: true, revision: state().rev }
    }
    case 'tune': {
      check(p.agent.configure, 'Editing local settings is disabled.')
      const { revision, patch } = z.strictObject({ revision: z.int(), patch: tuningSchema }).parse(args)
      await operate('tune', { rev: revision, patch }, true)
      return { saved: true, revision: state().rev }
    }
    case 'classify': {
      check(p.agent.configure, 'Editing categories is disabled.')
      const { revision, ids, category } = z
        .object({ revision: z.int(), ids: z.array(z.string()).max(500), category: z.string() })
        .parse(args)
      await operate('edit', { rev: revision, ids, patch: { category } }, true)
      return { updated: ids.length }
    }
    case 'sync': {
      check(p.agent.sync && !current.demo, 'Sync access is disabled.')
      const { synced, failed } = await operate('sync', {}, true)
      return { synced, failed }
    }
    default:
      check(false, 'Unknown agent tool.')
  }
}
let controller: AbortController | undefined
export const linked = () => !!controller
export function endSession() {
  controller?.abort()
  controller = undefined
}
export async function pairAgent(token: string, change: (label: string) => void) {
  check(state().preferences.agent.read, 'Save read permission before starting an agent session.')
  check(/^[a-f0-9]{64}$/i.test(token), 'Use the 64-character key from your own Folio agent bridge.')
  await grant(endpoint)
  const post = async (path: string, body: any, signal?: AbortSignal) => {
    const res = await request(endpoint + path, token, body, 25000, signal)
    check(res.ok, 'Cannot pair with the bridge. Check the session key.')
    return res.json
  }
  const profile = state().demo
  await post('/ping', {})
  endSession()
  const agent = new AbortController()
  controller = agent
  change('Connected')
  const active = () =>
    controller === agent &&
    !agent.signal.aborted &&
    profile === state().demo &&
    state().preferences.agent.read
  async function watch() {
    try {
      while (active()) {
        const job = await post('/next', {}, agent.signal)
        if (!job.id || !active()) continue
        let result
        try {
          result = { data: await agentCall(job.tool, job.args) }
        } catch (e) {
          result = { error: errorText(e) }
        }
        if (active()) await post('/answer', { id: job.id, ...result }, agent.signal)
      }
    } catch {
      if (active()) change('Bridge stopped')
    } finally {
      if (controller === agent) endSession()
    }
  }
  void watch()
}
