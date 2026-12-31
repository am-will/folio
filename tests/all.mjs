import { execFileSync } from 'node:child_process'
for (const name of [
  'permissions',
  'security',
  'passkey-compat',
  'ui',
  'workflows',
  'simplefin',
  'manual',
  'integration',
]) {
  console.log('\n• ' + name)
  execFileSync(process.execPath, ['tests/' + name + '.mjs'], { stdio: 'inherit' })
}
