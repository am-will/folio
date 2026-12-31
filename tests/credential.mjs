import { extension } from './extension.mjs'
const { context, page } = await extension()
try {
  console.log(
    await page.evaluate(async () => {
      const buf = () => crypto.getRandomValues(new Uint8Array(32))
      const extensions = { prf: { eval: { first: buf() } } }
      const pub = {
        challenge: buf(),
        rp: { name: 'Folio' },
        user: { id: buf(), name: 'Sample', displayName: 'Sample' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { userVerification: 'required', residentKey: 'required' },
        extensions,
        timeout: 10000,
      }
      const c = await navigator.credentials.create({ publicKey: pub })
      const result = await navigator.credentials.get({
        publicKey: {
          challenge: buf(),
          allowCredentials: [{ type: 'public-key', id: c.rawId }],
          userVerification: 'required',
          extensions,
          timeout: 10000,
        },
      })
      return {
        origin: location.origin,
        prf: c.getClientExtensionResults().prf?.enabled,
        bytes: result.getClientExtensionResults().prf?.results?.first?.byteLength,
      }
    }),
  )
} finally {
  await context.close()
}
