import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const sha256 = data => createHash('sha256').update(data).digest('hex')
export async function filesUnder(directory) {
  const files = []
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const filename = path.join(directory, entry.name)
    if (entry.isDirectory() && !['bin', 'obj'].includes(entry.name)) files.push(...await filesUnder(filename))
    else if (entry.isFile()) files.push(filename)
  }
  return files
}
export async function installerSourceHash() {
  const hash = createHash('sha256')
  const files = ['package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md', 'REQUIREMENTS.md', 'PRIVACY.md', 'SECURITY.md', 'SUPPORT.md', 'vite.config.ts'].map(file => path.join(root, file))
  for (const directory of ['src', 'runtime', 'installer', 'public', 'docs', 'scripts']) files.push(...await filesUnder(path.join(root, directory)))
  for (const file of files.sort()) {
    // Generated downloads are not installer inputs; the source mod is.
    if (file.endsWith('.zip') || file.endsWith('.exe') || /\/(RELEASE-MANIFEST\.json|SHA256SUMS\.txt)$/.test(file)) continue
    hash.update(path.relative(root, file)).update('\0').update(await readFile(file)).update('\0')
  }
  return hash.digest('hex')
}
export async function stageInstaller() {
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json')))
  const source = path.join(root, '.release', version)
  const destination = path.join(root, 'dist/shipos/downloads')
  await mkdir(destination, { recursive: true })
  let manifest
  try { manifest = JSON.parse(await readFile(path.join(source, 'RELEASE-MANIFEST.json'))) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
    await writeFile(path.join(destination, 'RELEASE-MANIFEST.json'), JSON.stringify({ available: false, version }))
    console.log('Windows installer not built; hosted download is unavailable until pnpm installer completes.')
    return
  }
  if (manifest.version !== version || manifest.sourceSha256 !== await installerSourceHash()) throw Error('Installer is stale. Run pnpm installer before publishing this hosted build.')
  for (const item of manifest.artifacts) {
    if (path.basename(item.file) !== item.file) throw Error('Invalid release filename.')
    const filename = path.join(source, item.file)
    const data = await readFile(filename)
    if (sha256(data) !== item.sha256 || data.length !== item.bytes) throw Error('Installer artifact checksum mismatch.')
    await cp(filename, path.join(destination, item.file))
  }
  await cp(path.join(source, 'RELEASE-MANIFEST.json'), path.join(destination, 'RELEASE-MANIFEST.json'))
  await cp(path.join(source, 'SHA256SUMS.txt'), path.join(destination, 'SHA256SUMS.txt'))
  console.log(`Staged verified Windows installer ${version}.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await stageInstaller()
