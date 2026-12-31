import type { Account, Row } from '../shared/types.ts'

// Aliases depend on Folio's opaque record ID, never on a bank number.
export function streamerAccount(a: Account): Account {
  if (a.source === 'Manual') return a
  let seed = 17
  for (const c of a.id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0
  let alias = 1000 + (seed % 9000)
  const digits = (a.name + a.mask).replace(/\D/g, '')
  for (let i = 0; i < 9000 && digits.includes(String(alias)); i++) alias = 1000 + ((alias - 999) % 9000)
  const number = digits.includes(String(alias)) ? '••••' : String(alias)
  const name = a.name
    .replace(/(?:[xX*•·#]+\s*)?\d(?:[ -]?\d){2,}/g, '')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .trim()
  return { ...a, name: (name || 'Account') + ' •• ' + number, mask: '' }
}
export function streamerRows(rows: Row[], accounts: Account[]) {
  const aliases = new Map<string, string>()
  for (const a of accounts) {
    if (a.source === 'Manual') continue
    const fake = streamerAccount(a).name.slice(-4)
    aliases.set(a.id, fake)
    for (const value of [a.mask, ...(a.name.match(/\d{4,}/g) || [])])
      if (value) aliases.set(value.slice(-4), fake)
  }
  return rows.map((r) => {
    const name = r.name.replace(/(?:\d[ -]?){3,}\d/g, (part, index) => {
      const raw = part.replace(/\D/g, '')
      const known = aliases.get(raw.slice(-4))
      const prefix = r.name.slice(0, index)
      if (
        !known &&
        raw.length < 8 &&
        !/(?:account|acct|card|ending(?: in)?|checking|savings|[x*•#])\s*$/i.test(prefix)
      )
        return part
      return known || aliases.get(r.account) || '••••'
    })
    return name === r.name ? r : { ...r, name }
  })
}
