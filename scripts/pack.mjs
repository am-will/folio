import { build } from 'esbuild'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

await mkdir('out', { recursive: true })
const common = { bundle: true, format: 'esm', target: 'node24', platform: 'node' }
await build({
  ...common,
  entryPoints: ['server/worker.ts'],
  platform: 'browser',
  target: 'es2022',
  outfile: 'out/worker.js',
})
await build({
  ...common,
  stdin: { contents: "import {launch} from './server/local.ts';launch()", resolveDir: process.cwd() },
  outfile: 'out/connector.mjs',
})
await build({ ...common, entryPoints: ['server/cli.ts'], outfile: 'out/agent.mjs' })

// An explicit allowlist keeps personal .env files, backups, credentials, browser
// profiles, and development artifacts out of every distributed archive.
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hashes = []
async function archive(name, files) {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b, 'en')))
  const blob = zipSync(sorted, { level: 9, mtime: new Date(2026, 0, 1) })
  await writeFile(name, blob)
  const contents = unzipSync(await readFile(name))
  assert.deepEqual(Object.keys(contents), Object.keys(sorted))
  for (const [key, bytes] of Object.entries(contents)) {
    assert(
      !/(?:^|\/)(?:\.env|\.git\/|node_modules|\.dev\.vars)|\.(env|folio|enc|pem|key|sqlite|db)$/i.test(key),
    )
    assert.equal(digest(bytes), digest(sorted[key]))
  }
  hashes.push(digest(blob) + '  ' + name)
  console.log('Verified', name, Object.keys(files).length, 'files')
}
async function filesIn(root, prefix = '', filter = () => true) {
  const out = {}
  for (const e of await readdir(root, { withFileTypes: true })) {
    const file = join(root, e.name),
      key = prefix + e.name
    if (e.name.startsWith('.')) continue
    if (e.isDirectory()) Object.assign(out, await filesIn(file, key + '/', filter))
    else if (e.isFile() && filter(key)) out[key] = await readFile(file)
  }
  return out
}
async function grab(list) {
  return Object.fromEntries(await Promise.all(list.map(async (file) => [file, await readFile(file)])))
}
async function license(mod) {
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
    try {
      return mod + '\n' + (await readFile('node_modules/' + mod + '/' + name, 'utf8')) + '\n\n'
    } catch {}
  }
  throw Error('Missing license for ' + mod)
}
let text = ''
for (const mod of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'simple-icons',
  '@fontsource/inter',
  'zod',
])
  text += await license(mod)
text +=
  'Merchant names and marks belong to their respective owners. No affiliation or endorsement is implied.\n'
await writeFile('dist/NOTICES.txt', text)
const dist = await filesIn('dist')
assert(dist['manifest.json'] && dist['background.js'] && dist['index.html'])
for (const [file, bytes] of Object.entries(dist)) {
  assert(
    /^(?:assets\/[\w.-]+\.(?:woff2?|css|js)|(?:background\.js|(?:connector|start|privacy|index)\.html|guide\.css|folio\.svg|folio\d+\.png|manifest\.json|ridges\.webp|NOTICES\.txt))$/.test(
      file,
    ),
    'Unexpected extension file ' + file,
  )
  if (file.endsWith('.js'))
    assert(
      !/PLAID_SECRET|api\.plaid\.com|\/item\/public_token\/exchange|FOLIO_STORAGE_KEY/.test(bytes.toString()),
    )
}
await archive('Folio.zip', dist)
const shared = { 'NOTICES.txt': Buffer.from(await license('zod')) }
for (const f of ['folio.svg', 'ridges.webp', 'guide.css', 'start.html', 'privacy.html', 'connector.html'])
  shared[f] = dist[f]
await archive('Folio-Connector.zip', {
  ...shared,
  ...(await grab(['wrangler.toml', 'out/worker.js', 'out/connector.mjs'])),
  'init.mjs': await readFile('scripts/init.mjs'),
})
if (process.argv.includes('--source')) {
  await archive('Folio-Agent.zip', {
    'NOTICES.txt': shared['NOTICES.txt'],
    'agent.mjs': await readFile('out/agent.mjs'),
    'AGENTS.md': await readFile('docs/AGENTS.md'),
  })
  const source = await grab([
    'README.md',
    '.gitignore',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'index.html',
    'vite.config.ts',
    'wrangler.toml',
  ])
  for (const dir of ['server', 'scripts', 'shared', 'src', 'tests', 'docs', 'public']) {
    Object.assign(
      source,
      await filesIn(dir, dir + '/', (name) =>
        /\.(?:ts|tsx|mjs|js|md|css|html|svg|png|webp|json|txt)$/.test(name),
      ),
    )
  }
  await archive('Folio-Source.zip', source)
}
await writeFile('out/SHA256SUMS', hashes.join('\n') + '\n')
