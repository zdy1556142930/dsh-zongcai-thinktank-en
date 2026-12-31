#!/usr/bin/env node
/** Offline preflight for the English package. Runtime model/search checking is done by DSH after install. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const notes = []
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const need = (p) => { if (!fs.existsSync(path.join(root, p))) problems.push(`Missing required file: ${p}`) }
for (const p of ['package.json', 'cordis.patch.yml', 'index.js', 'client.js', 'portable.json', 'README.md', 'docs/User-Manual.md', 'docs/DETAIL.md', 'docs/Install-and-Port.md', 'docs/Verification.md', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'skills/zongcai-thinktank-en/SKILL.md', 'catalog/free-capabilities.json', 'evolution-kit.json', 'workflow-algorithms.json']) need(p)
let pkg, manifest
try { pkg = JSON.parse(read('package.json')); manifest = JSON.parse(read('portable.json')) } catch (e) { problems.push(`Unable to parse manifest JSON: ${e.message}`) }
if (pkg && manifest) {
  if (pkg.name !== '@local/dsh-zongcai-thinktank-en') problems.push('Unexpected English package name')
  if (pkg.name !== manifest.name) problems.push('package.json and portable.json package names differ')
  if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') problems.push('package.json does not declare the ./cordis.patch.yml bundle patch')
  if (pkg.dsh?.client?.platform !== 'web') problems.push('package.json does not declare a web Client module')
  if (pkg.exports?.['./client'] !== './client.js') problems.push('package.json does not export ./client.js')
  if (!pkg.engines?.dsh) notes.push('No engines.dsh constraint is declared; compatibility is verified by runtime behavior and tests')
  const patch = read('cordis.patch.yml')
  if (!patch.includes('id: preset-zongcai-en') || !patch.includes('id: zongcai-en') || !patch.includes('id: zongcai-en-role')) problems.push('Patch is missing the zongcai-en or zongcai-en-role preset')
  if (patch.includes('id: preset-zongcai\n') || patch.includes('id: preset-zongcai-role\n')) problems.push('Patch still exposes a Chinese-edition preset identifier')
  if (!patch.includes('@local/dsh-zongcai-thinktank-en')) problems.push('Patch does not mount this English package')
  if (!patch.includes('id: zongcai-en-dashboard-client') || !patch.includes('dashboardClientOnly: true')) problems.push('Patch is missing the root-level side-effect-free Client carrier required by DSH 0.4')
  if (!patch.includes('zongcai_en_catalog_search')) notes.push('Root persona does not mention zongcai_en_catalog_search')
  const catalog = JSON.parse(read('catalog/free-capabilities.json'))
  if (!Array.isArray(catalog.entries) || catalog.entries.length < 852) problems.push('Bundled free-capability catalog is incomplete or damaged')
  else {
    if (new Set(catalog.entries.map(e => e.id)).size !== catalog.entries.length) problems.push('Bundled catalog contains duplicate ids')
    const free = catalog.entries.filter(e => e.freeOpenSource === true)
    if (free.length < 742) problems.push('Bundled catalog has too few free/open-source entries')
    if (catalog.entries.some(e => !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(e.url))) problems.push('Bundled catalog contains an invalid non-GitHub URL')
    notes.push(`Bundled catalog: ${catalog.entries.length} entries, ${free.length} free/open-source; the remaining ${catalog.entries.length - free.length} are reference-only (custom/non-commercial/unclear license/archived)`)
  }
  const kit = JSON.parse(read('evolution-kit.json'))
  if (!Array.isArray(kit.repos) || kit.repos.length < 14) problems.push('Evolution kit registry is incomplete')
  else if (!kit.repos.some(r => r.kitId === 'skillopt-sleep')) problems.push('Evolution kit is missing the SkillOpt-Sleep entry')
  else if (kit.repos.some(r => !r.repo || !r.url || !r.role)) problems.push('Evolution kit entry is missing repo/url/role')
  else notes.push(`Evolution kit: ${kit.repos.length} external repositories registered; the native engine lives in lib/evolution.mjs`)
  const html = read('icon.svg')
  const workflowAlgorithms = JSON.parse(read('workflow-algorithms.json'))
  if (!Array.isArray(workflowAlgorithms.items) || workflowAlgorithms.items.length < 12) problems.push('Workflow-algorithm registry is incomplete')
  else if (!workflowAlgorithms.items.some(i => i.status === 'commercial-not-open-source')) problems.push('Workflow-algorithm registry is missing the commercial-product annotation')
  else notes.push(`Workflow algorithms: ${workflowAlgorithms.items.length} entries; the native optimizers live in lib/workflow.mjs, while third-party packages are acquired on demand or kept as references`)
  if (!/<svg[^>]+viewBox="0 0 36 36"/.test(html) || /<script|<foreignObject/.test(html)) problems.push('icon.svg does not meet the self-contained 36×36 icon contract')
}
for (const forbidden of ['.env', '.credentials.yaml', 'credentials.json', '.zongcai-en', 'dist', 'test/probe.out.json', 'test/e2e-git.out.json']) {
  if (fs.existsSync(path.join(root, forbidden))) notes.push(`Runtime data or credential candidate present in this directory: ${forbidden}. The build excludes it; do not manually zip and distribute the whole working directory.`)
}
const major = Number(process.versions.node.split('.')[0])
if (major < 20) problems.push(`Node.js is too old (${process.versions.node}); use the Node runtime bundled with DSH for packaging and tests`)
for (const file of ['lib/validation.mjs', 'lib/store.mjs', 'lib/prompts.mjs', 'lib/schemas.mjs', 'lib/catalog.mjs', 'lib/library.mjs', 'lib/capabilities.mjs', 'lib/coordinator.mjs', 'lib/evolution.mjs', 'lib/workflow.mjs']) {
  try { await import(new URL(`../${file}`, import.meta.url)) } catch (e) { problems.push(`Unable to load module ${file}: ${e.message}`) }
}
console.log(JSON.stringify({
  package: pkg?.name,
  version: pkg?.version,
  dshEngine: pkg?.engines?.dsh,
  offlineChecks: problems.length ? 'failed' : 'passed',
  problems,
  notes,
  runtimeChecks: [
    'Install this directory in DSH, create a session, select "Zongcai Thinktank", and have the moderator call zongcai_en_routes to inspect real model routes.',
    'Confirm the search/fetch services work before asking experts to perform evidence-gathering tasks.',
  ],
}, null, 2))
if (problems.length) process.exit(1)
