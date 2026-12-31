import { check, UserError } from '../shared/validate.ts'
const bytes = () => crypto.getRandomValues(new Uint8Array(32))
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const b64 = (s: Uint8Array) => btoa(String.fromCharCode(...s))
export type PasskeyHint = 'client-device' | 'security-key' | 'hybrid' | ''
export type CredentialRef = { credentialId: string; input: string; hint?: PasskeyHint }
function preference(hint?: PasskeyHint) {
  return hint ? { hints: [hint] } : {}
}
// Some password managers serialize the WebAuthn PRF output as a plain byte array.
// Only normalize dense 32-byte results. Never coerce strings or truncate invalid values.
function encryptionBytes(raw: unknown): Uint8Array<ArrayBuffer> {
  if (raw == null)
    throw new UserError(
      'This passkey did not provide an encryption key (WebAuthn PRF). Choose another provider or use your passphrase.',
    )
  if (raw instanceof ArrayBuffer && raw.byteLength === 32) return new Uint8Array(raw)
  if (ArrayBuffer.isView(raw) && raw.byteLength === 32)
    return new Uint8Array(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength))
  if (Array.isArray(raw) && raw.length === 32) {
    const values = Array.from(raw)
    if (values.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return new Uint8Array(values)
  }
  throw new UserError(
    'The passkey provider returned an invalid encryption key. Try a different provider or use your passphrase.',
  )
}
export function supportsPasskey() {
  return !!(window.isSecureContext && window.PublicKeyCredential && navigator.credentials)
}
async function assertion(cred: CredentialRef, discover = false) {
  check(discover || cred.credentialId, 'Select the passkey registered with this workspace.')
  check(supportsPasskey(), 'Passkeys are unavailable in this browser.')
  const key = (await navigator.credentials.get({
    publicKey: {
      challenge: bytes(),
      ...preference(cred.hint),
      userVerification: 'required',
      timeout: 60000,
      allowCredentials: discover ? [] : [{ type: 'public-key', id: decode(cred.credentialId) }],
      extensions: { prf: { eval: { first: decode(cred.input) } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null
  check(key && key.rawId?.byteLength, 'No saved Folio passkey was selected.')
  const credentialId = b64(new Uint8Array(key.rawId))
  check(discover || credentialId === cred.credentialId, 'Select the passkey registered with this workspace.')
  const result = encryptionBytes(key.getClientExtensionResults().prf?.results?.first)
  // This is local decryption rather than server authentication. The browser
  // mediates user verification. The vault's AES-GCM tag authenticates the key.
  const wrappingKey = await crypto.subtle.importKey('raw', result, 'AES-GCM', false, ['wrapKey', 'unwrapKey'])
  return { ref: { ...cred, credentialId }, wrappingKey }
}
function explain(err: unknown): never {
  if (err instanceof UserError) throw err
  const code = err instanceof DOMException ? err.name : ''
  if (code === 'NotAllowedError' || code === 'AbortError')
    throw new UserError('Passkey request canceled or unavailable. Try again or use your passphrase.')
  throw new UserError('Passkey unlock isn’t available with this provider. Use your passphrase.')
}
export async function getPasskey(cred: CredentialRef) {
  try {
    return (await assertion(cred)).wrappingKey
  } catch (err) {
    explain(err)
  }
}
export async function registerPasskey(hint: PasskeyHint = '', reuse = false) {
  check(supportsPasskey(), 'Passkeys are unavailable in this browser.')
  try {
    const input = bytes()
    // After a failed enrollment, the provider may already have saved a discoverable
    // credential. The owner must confirm the recovery passphrase before pairing it.
    if (reuse) return await assertion({ credentialId: '', input: b64(input), hint }, true)
    const key = (await navigator.credentials.create({
      publicKey: {
        challenge: bytes(),
        ...preference(hint),
        rp: { name: 'Folio' },
        user: { id: bytes(), name: 'Folio · Private workspace', displayName: 'Folio · Private workspace' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        attestation: 'none',
        timeout: 60000,
        // Request capability at creation. Only the verified get() needs to evaluate a salt.
        extensions: { prf: {} },
      },
    })) as PublicKeyCredential | null
    check(key, 'No passkey was created.')
    const ref = { credentialId: b64(new Uint8Array(key.rawId)), input: b64(input), ...(hint ? { hint } : {}) }
    // Test a real assertion before persisting anything. Some providers support
    // PRF only on get(), and other providers can create but cannot unlock.
    return await assertion(ref)
  } catch (err) {
    explain(err)
  }
}
