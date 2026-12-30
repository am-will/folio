import { authorize, handle, reply, type Env } from './connector.ts'
// Cloudflare Durable Objects fetch interface, one serialized queue per owner.
type WorkerEnv = Env & {
  OWNER: {
    idFromName: (name: string) => unknown
    get: (id: unknown) => { fetch: (r: Request) => Promise<Response> }
  }
}
export default {
  async fetch(req: Request, env: WorkerEnv) {
    if (!(await authorize(req, env)))
      return reply({ error: 'Invalid connection. Check the connector settings.' }, 403)
    return env.OWNER.get(env.OWNER.idFromName('personal')).fetch(req)
  },
}
export class Owner {
  env: WorkerEnv
  ctx: any
  tail: Promise<any> = Promise.resolve()
  constructor(ctx: any, env: WorkerEnv) {
    this.ctx = ctx
    this.env = env
  }
  async fetch(req: Request) {
    const run = () =>
      handle(req, this.env, {
        read: () => this.ctx.storage.get('connections'),
        write: (v) => this.ctx.storage.put('connections', v),
      })
    const result = this.tail.then(run, run)
    this.tail = result.then(
      () => {},
      () => {},
    )
    return result
  }
}
