// Create a private, local settings file. Never echo credentials to the terminal.
import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
const setting = process.argv[2]
if (!['local', 'worker'].includes(setting)) {
  console.error('Choose node init.mjs local or node init.mjs worker. Read connector.html first.')
  process.exit(1)
}
const secret = () => randomBytes(32).toString('hex')
const values = [
  'PLAID_CLIENT_ID=',
  'PLAID_SECRET=',
  'FOLIO_PAIRING_KEY=' + secret(),
  ...(setting === 'local' ? ['FOLIO_STORAGE_KEY=' + secret(), 'PLAID_ENV=sandbox'] : []),
]
const file = 'folio-' + setting + '.env'
try {
  await writeFile(file, values.join('\n') + '\n', { flag: 'wx', mode: 0o600, flush: true })
  console.log(
    'Created ' +
      file +
      '. Fill in the two empty fields with your Plaid sandbox credentials. Keep the file private.',
  )
} catch (e) {
  if (e.code !== 'EEXIST') throw e
  console.error('The settings file already exists. Nothing changed.')
  process.exitCode = 1
}
