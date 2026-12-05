import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vendorDirectory = resolve(projectRoot, 'public/vendor')

await mkdir(vendorDirectory, { recursive: true })
await Promise.all([
  copyFile(
    resolve(projectRoot, 'node_modules/marked/lib/marked.umd.js'),
    resolve(vendorDirectory, 'marked.umd.js')
  ),
  copyFile(
    resolve(projectRoot, 'node_modules/dompurify/dist/purify.min.js'),
    resolve(vendorDirectory, 'purify.min.js')
  )
])
