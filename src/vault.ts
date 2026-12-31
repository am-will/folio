import { emptyFeed } from '../shared/types.ts'
import { readWorkspace } from './workspace.ts'
import { check, UserError } from '../shared/validate.ts'

const encode = (text: string) => new TextEncoder().encode(text)
import { registerPasskey, getPasskey, type CredentialRef, type PasskeyHint } from './passkey.ts'
type Wrap = { nonce: string; wrapped: string }
type Header = { salt: string; recovery: Wrap; passkey?: Wrap & CredentialRef }
type Block = Header & { version: 2; revision: number; iv: string; data: string }
const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n))
function decode(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}
function b64(array: Uint8Array) {
  let binary = ''
  for (let i = 0; i < array.length; i += 16384) binary += String.fromCharCode(...array.subarray(i, i + 16384))
  return btoa(binary)
}
function derive(material: CryptoKey, salt: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  )
}
export async function passwordKey(password: string, salt: string) {
  const material = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveKey'])
  return derive(material, decode(salt))
}
export async function seal(data: unknown, key: CryptoKey, header: Header, revision: number): Promise<Block> {
  const iv = bytes(12)
  const block = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encode('Folio-v2-' + revision) },
    key,
    encode(JSON.stringify(data)),
  )
  return { ...header, version: 2, revision, iv: b64(iv), data: b64(new Uint8Array(block)) }
}
export async function unseal(block: Block, key: CryptoKey) {
  try {
    check(block.version === 2, 'Unknown format')
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(block.iv), additionalData: encode('Folio-v2-' + block.revision) },
      key,
      decode(block.data),
    )
    return JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw new UserError('Incorrect passphrase or damaged workspace. Your saved data has not changed.')
  }
}
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('folio-local', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('encrypted')
    request.onerror = () => reject(new UserError('Browser storage is unavailable.'))
    request.onsuccess = () => resolve(request.result)
  })
}
async function read(): Promise<Block | undefined> {
  const db = await openDatabase()
  try {
    return await new Promise<Block | undefined>((resolve, reject) => {
      const request = db.transaction('encrypted').objectStore('encrypted').get('personal')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}
async function write(block: Block) {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('encrypted', 'readwrite', { durability: 'strict' })
      tx.oncomplete = () => resolve()
      tx.onabort = () =>
        reject(new UserError('Could not save the workspace. Check your available disk space.'))
      const store = tx.objectStore('encrypted'),
        get = store.get('personal')
      get.onsuccess = () => {
        if ((get.result?.revision || 0) + 1 !== block.revision) {
          reject(new UserError('Another Folio tab saved changes. Reload to see the latest version.'))
          tx.abort()
          return
        }
        store.put(block, 'personal')
      }
    })
  } finally {
    db.close()
  }
}

let key: CryptoKey | undefined,
  header: Header | undefined,
  revision = 0
const nextKey = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
async function wrap(dek: CryptoKey, wrappingKey: CryptoKey): Promise<Wrap> {
  const iv = bytes(12)
  const result = await crypto.subtle.wrapKey('raw', dek, wrappingKey, { name: 'AES-GCM', iv })
  return { nonce: b64(iv), wrapped: b64(new Uint8Array(result)) }
}
async function unwrap(record: Wrap, wrappingKey: CryptoKey, exportable = false) {
  try {
    return await crypto.subtle.unwrapKey(
      'raw',
      decode(record.wrapped),
      wrappingKey,
      { name: 'AES-GCM', iv: decode(record.nonce) },
      'AES-GCM',
      exportable,
      ['encrypt', 'decrypt'],
    )
  } catch {
    throw new UserError('Couldn’t unlock this workspace. Check your passphrase or passkey.')
  }
}
export const hasVault = async () => !!(await read())
export const hasPasskey = async () => !!(await read())?.passkey
export function newRecoveryKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const chars = Array.from(bytes(32), (byte) => alphabet[byte & 31]).join('')
  return chars.match(/.{4}/g)!.join('-')
}
export async function create(
  password: string,
  data: unknown,
  enroll = false,
  requirePasskey = false,
  hint?: PasskeyHint,
) {
  check(password.length >= 12, 'Choose a passphrase with at least 12 characters.')
  check(!(await hasVault()), 'There is already a workspace. Unlock it instead.')
  const salt = b64(bytes(16)),
    pass = await passwordKey(password, salt),
    dek = await nextKey()
  const recovery = await wrap(dek, pass)
  const meta: Header = { salt, recovery }
  let warning = ''
  if (enroll) {
    try {
      const { ref, wrappingKey } = await registerPasskey(hint)
      meta.passkey = { ...ref, ...(await wrap(dek, wrappingKey)) }
    } catch (e) {
      if (requirePasskey)
        throw new UserError(
          'Passkey setup didn’t finish. No workspace was saved. Try another provider or use your own passphrase.',
        )
      warning = e instanceof UserError ? e.message : 'Passkey unavailable. Use your passphrase.'
    }
  }
  await write(await seal(data, dek, meta, 1))
  key = await unwrap(recovery, pass)
  header = meta
  revision = 1
  void navigator.storage.persist?.().catch(() => {})
  return warning
}
export async function unlock(password: string, backup?: string, viaPasskey = false) {
  let block: Block
  try {
    block = backup ? JSON.parse(backup) : (await read())!
  } catch {
    throw new UserError('Choose a valid encrypted Folio backup.')
  }
  check(
    block?.version === 2 && typeof block.salt === 'string' && block.recovery,
    'Choose an encrypted Folio backup.',
  )
  const { salt, recovery, passkey } = block
  if (viaPasskey) check(passkey, 'No passkey is registered for this profile.')
  const newKey = viaPasskey
    ? await unwrap(passkey!, await getPasskey(passkey!))
    : await unwrap(recovery, await passwordKey(password, salt))
  const data = readWorkspace(await unseal(block, newKey))
  const meta: Header = { salt, recovery, passkey: backup ? undefined : passkey }
  if (backup) {
    check(!(await hasVault()), 'Restore is only available in an empty profile.')
    data.preferences.agent = { read: false, configure: false, sync: false }
    data.localSubscriptions = false
    data.model.consent = false
    data.modelKey = ''
    data.pair = ''
    data.simpleAccess = ''
    data.simpleRequests = []
    data.simplefin = emptyFeed()
    data.model.chat = ''
    data.model.reasoning = ''
    data.model.categorization = ''
    data.plaid.configured = false
    data.plaid.pending = false
    data.preferences.syncHours = 0
    data.preferences.autoLock = 15
    await write(await seal(data, newKey, meta, 1))
  }
  key = newKey
  header = meta
  revision = backup ? 1 : block.revision
  return data
}
export async function changePasskey(password: string, remove = false, hint?: PasskeyHint, reuse = false) {
  const block = await read()
  check(
    block && key && header && block.revision === revision,
    'Unlock the latest workspace before changing passkeys.',
  )
  const pass = await passwordKey(password, block.salt)
  const prior = await unwrap(block.recovery, pass)
  const data = await unseal(block, prior)
  const dek = await nextKey(),
    recovery = await wrap(dek, pass)
  const meta: Header = { salt: block.salt, recovery }
  if (!remove) {
    const { ref, wrappingKey } = await registerPasskey(hint, reuse)
    meta.passkey = { ...ref, ...(await wrap(dek, wrappingKey)) }
  }
  check(
    key && header && block.revision === revision,
    'Your workspace changed. Reopen the latest version before changing passkeys.',
  )
  const saved = await seal(data, dek, meta, block.revision + 1)
  await write(saved)
  key = await unwrap(recovery, pass)
  header = meta
  revision++
}
export async function persist(data: unknown) {
  check(key && header, 'Unlock your personal workspace.')
  const block = await seal(data, key, header, revision + 1)
  await write(block)
  revision++
}
export async function backup() {
  check(key, 'Unlock your personal workspace first.')
  const block = await read()
  check(block, 'No saved workspace.')
  check(block.revision === revision, 'Reload your latest workspace before backing it up.')
  const d = readWorkspace(await unseal(block, key))
  // Portable backups omit connection keys, passkey metadata and all grants.
  d.pair = ''
  d.simpleAccess = ''
  d.simpleRequests = []
  d.simplefin = emptyFeed()
  d.modelKey = ''
  d.model.consent = false
  d.preferences.agent = { read: false, configure: false, sync: false }
  const { salt, recovery } = block
  return JSON.stringify(await seal(d, key, { salt, recovery }, block.revision))
}
export function forget() {
  key = undefined
  header = undefined
  revision = 0
}
