import type { Connection, Ledger } from '../shared/types.ts'
import { defaults } from '../shared/types.ts'
export type Link = Connection & { token: string; cursor: string; institution: string; alias: string }
export type PlaidService = {
  id: string
  secret: string
  env: 'sandbox' | 'production'
  country: 'US' | 'CA'
  used: number
  links: Link[]
  session?: { token: string; url: string; expires: string; update: string; duplicate?: string }
}
export type Vault = { id: string; personal: Ledger; plaid: PlaidService }
export function emptyVault(): Vault {
  return {
    id: crypto.randomUUID(),
    personal: { preferences: defaults(), rows: [], accounts: [], reports: [] },
    plaid: { id: '', secret: '', env: 'sandbox', country: 'US', links: [], used: 0 },
  }
}
