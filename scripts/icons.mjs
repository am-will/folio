import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
const logo = await readFile('public/folio.svg', 'utf8')
for (const size of [16, 32, 48, 128]) {
  await sharp(Buffer.from(logo), { density: 600 })
    .resize(size, size)
    .png()
    .toFile('public/folio' + size + '.png')
}
