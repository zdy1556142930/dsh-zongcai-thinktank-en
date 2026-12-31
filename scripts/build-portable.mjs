#!/usr/bin/env node
/** Build an English dsh-portable ZIP from the allow-listed dsh-bag contents. No dependencies. */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'portable.json'), 'utf8'))
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const dist = path.resolve(root, '..', 'dist')
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'zongcai-en-portable-'))
const bag = path.join(stage, 'zongcai-thinktank-en')
fs.mkdirSync(bag, { recursive: true })

function copy(relative) {
  const src = path.join(root, relative)
  const dst = path.join(bag, relative)
  if (!fs.existsSync(src)) throw new Error(`Missing file to package: ${relative}`)
  const stat = fs.statSync(src)
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true })
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db' || entry.name.endsWith('.tmp')) continue
      copy(path.join(relative, entry.name))
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    fs.copyFileSync(src, dst)
  }
}

for (const relative of manifest.include) copy(relative)
if (!fs.existsSync(path.join(bag, 'docs', 'DETAIL.md'))) throw new Error('Missing technical documentation: docs/DETAIL.md')
if (!fs.existsSync(path.join(bag, pkg.dsh.bundle.patch.replace(/^\.\//, '')))) throw new Error('Missing bundle patch')

const readme = [
  '# Zongcai Thinktank · dsh-portable (English edition)',
  '',
  `Version ${pkg.version}. DSH engine policy: ${pkg.engines?.dsh ?? 'no hard engines.dsh gate; verify against the DSH runtime you use'}.`,
  '',
  'This archive contains the independently installable English edition. The Chinese edition uses different package, preset, tool, data-directory and dashboard identifiers, so both editions can be installed side by side.',
  '',
  '## Install and start',
  '',
  '1. Extract the archive and keep the `zongcai-thinktank-en` folder in a stable location.',
  '2. In DSH, open Plugins → add a plugin / local directory and install that folder. The package name is `@local/dsh-zongcai-thinktank-en`.',
  '3. Configure model routes and any search/fetch credentials in DSH settings. This archive contains no credentials.',
  '4. Create a new session and select "Zongcai Thinktank". Ask it to list the available routes, then configure one President and at least three experts using real provider/model routes.',
  '5. Review the triage result, choose a team, and let the moderator advance the controlled workflow. Review and approve any capability requests that require approval.',
  '',
  '## Verify before installing',
  '',
  '```text',
  'cd zongcai-thinktank-en',
  'node scripts/doctor.mjs',
  'node --test test/*.test.mjs',
  '```',
  '',
  '`doctor` is an offline preflight. It checks package identity, preset isolation, the bundled catalog, documentation and module loading. The test suite exercises validation, orchestration, capability discovery, the dashboard host, catalog selection, evolution, workflow optimization, resilience and session repair.',
  '',
  '## Capability and safety boundaries',
  '',
  '- Built-in catalog: 852 entries, including 742 free/open-source entries. The catalog stores metadata and download links; it does not embed third-party code.',
  '- Preapproved automatic acquisition is limited to licensed Python binary wheels from the bundled catalog, fixed-commit skills with clear licenses, and selected open-source workflow algorithms required by the task. DSH plugins, model APIs/SDKs, Node/npm packages, arbitrary source archives, manual services and unclear-license candidates still require explicit user approval.',
  '- Installations are isolated to the task. Unknown build and lifecycle scripts are not executed. Manual services such as SearXNG and Jina Reader are documented for self-hosting and are not deployed automatically.',
  '- No DSH runtime, API key, login state, cache or mission data is included. `SHA256SUMS.txt` lets you verify file integrity after transfer.',
  '',
  '## Documentation',
  '',
  '- `README.md` — overview, capabilities, domains, installation and usage.',
  '- `docs/User-Manual.md` — complete user manual; a packaged PDF/DOCX is also provided in release distributions.',
  '- `docs/DETAIL.md` — architecture and technical details.',
  '- `docs/Install-and-Port.md` — installation, porting, environment variables and troubleshooting.',
  '- `docs/Verification.md` — verification scope and commands.',
  '- `skills/zongcai-thinktank-en/SKILL.md` — moderator operating instructions.',
  '',
  'After installing or updating a plugin, restart DSH completely so the Host and Client modules reload.',
  '',
].join('\n')
fs.writeFileSync(path.join(stage, 'START-HERE-dsh-portable.md'), readme, 'utf8')

const files = listFiles(bag)
const sums = files.map(relative => {
  const data = fs.readFileSync(path.join(bag, ...relative.split('/')))
  return `${crypto.createHash('sha256').update(data).digest('hex')}  ${relative}`
})
fs.writeFileSync(path.join(stage, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`, 'utf8')
const info = {
  schemaVersion: 1,
  kind: 'dsh-portable',
  title: 'Zongcai Thinktank (English edition)',
  version: pkg.version,
  dshEngine: pkg.engines?.dsh ?? null,
  builtAt: new Date().toISOString(),
  containsSecrets: false,
  bag: 'zongcai-thinktank-en',
  fileCount: files.length + 1,
  checksumsFile: 'SHA256SUMS.txt',
  note: 'Contains code, documentation, examples and tests only. It does not contain DSH itself, API keys, login state, caches or mission data.',
}
fs.writeFileSync(path.join(stage, 'portable-info.json'), JSON.stringify(info, null, 2), 'utf8')

fs.mkdirSync(dist, { recursive: true })
const zipPath = path.join(dist, `Zongcai-Thinktank-dsh-portable-${pkg.version}.zip`)
if (fs.existsSync(zipPath)) fs.rmSync(zipPath)
let result
if (process.platform === 'win32') {
  result = spawnSync('tar.exe', ['-a', '-c', '-f', zipPath, '-C', stage, 'zongcai-thinktank-en', 'SHA256SUMS.txt', 'portable-info.json', 'START-HERE-dsh-portable.md'], { encoding: 'utf8' })
} else {
  result = spawnSync('zip', ['-qr', zipPath, 'zongcai-thinktank-en', 'SHA256SUMS.txt', 'portable-info.json', 'START-HERE-dsh-portable.md'], { cwd: stage, encoding: 'utf8' })
}
if (result.status !== 0) {
  console.error(result.stderr || result.stdout || 'Unable to create ZIP')
  console.error(`The staging directory was kept at ${stage}; you can compress it manually and remove it afterward.`)
  process.exit(1)
}
fs.rmSync(stage, { recursive: true, force: true })
const size = fs.statSync(zipPath).size
const sha = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex')
fs.writeFileSync(`${zipPath}.sha256`, `${sha}  ${path.basename(zipPath)}\n`, 'utf8')
console.log(JSON.stringify({ zip: zipPath, bytes: size, files: info.fileCount, sha256: sha }, null, 2))

function listFiles(dir, prefix = '') {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out.sort()
}
