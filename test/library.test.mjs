import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { CapabilityLibrary, resolveLibraryDir, defaultLibraryDir, PACKAGE_ROOT } from '../lib/library.mjs'
import { CapabilityDiscovery } from '../lib/capabilities.mjs'
import { Coordinator } from '../lib/coordinator.mjs'

const tmp = prefix => fs.mkdtemp(path.join(os.tmpdir(), `zongcai-${prefix}-`))
const COMMIT = 'c'.repeat(40)
const noNetwork = async () => { throw new Error('unexpected network call; persistent library should be used locally') }
function disc(root, extra = {}) {
  return new CapabilityDiscovery({ get: () => undefined, logger: { warn() {} } }, { libraryDir: root, fetch: noNetwork, catalog: false, minGithubSearchIntervalMs: 0, sleep: async () => {}, log: () => {}, ...extra })
}
function skillFixture() {
  return {
    candidate: { name: 'acme/pdf-skill', title: 'PDF Skill', url: 'https://github.com/acme/pdf-skill', description: 'Extract PDF tables', license: 'MIT', commit: COMMIT, stars: 123, detectedKinds: ['skill'], skillPaths: ['SKILL.md'] },
    need: { kind: 'skill', need: 'PDF table extraction', why: 'parse pdf tables from attachments', search_queries: ['pdf table extraction skill'], blocking: true },
  }
}
async function installSkill(root, workspace) {
  const { candidate, need } = skillFixture()
  const d = disc(root)
  d.downloadGithubArchive = async (c, destDir) => {
    const extractRoot = path.join(destDir, 'source')
    await fs.mkdir(extractRoot, { recursive: true })
    await fs.writeFile(path.join(extractRoot, 'SKILL.md'), '---\nname: pdf-skill\ndescription: Extract PDF tables\n---\n# PDF tables\n', 'utf8')
    await fs.writeFile(path.join(extractRoot, 'helper.py'), 'print("local skill helper")\n', 'utf8')
    return { archivePath: path.join(destDir, 'archive.tar.gz'), extractRoot, archiveBytes: 100, archiveSha256: 'fixture', extractedFiles: 2, commit: c.commit, url: `https://codeload.github.com/${c.name}/tar.gz/${c.commit}` }
  }
  const state = { id: 'zc-library-one', run_dir: path.join(workspace, '.zongcai-en/runs/zc-library-one') }
  const app = { id: 'APP-001', need }
  const result = await d.executeApproved(workspace, state, app, candidate)
  return { d, candidate, need, app, state, result }
}

test('持久库默认位于插件目录，自定义配置/环境优先，并在首次使用前创建索引与说明', async () => {
  assert.equal(defaultLibraryDir(), path.join(PACKAGE_ROOT, 'capability-library'))
  const custom = path.join(await tmp('custom-root'), 'my-lib')
  assert.equal(resolveLibraryDir({ config: {}, env: {} }), defaultLibraryDir())
  assert.equal(resolveLibraryDir({ config: {}, env: { ZONGCAI_EN_LIBRARY_DIR: custom } }), custom)
  assert.equal(resolveLibraryDir({ config: { capabilityLibraryDir: 'D:/explicit' }, env: { ZONGCAI_EN_LIBRARY_DIR: custom } }), path.resolve('D:/explicit'))
  assert.equal(resolveLibraryDir({ config: { capability: { libraryDir: 'E:/nested' } }, env: { ZONGCAI_EN_LIBRARY_DIR: custom } }), path.resolve('E:/nested'))
  const lib = new CapabilityLibrary({ root: custom })
  assert.equal(lib.available, true)
  assert.match(await fs.readFile(lib.indexPath, 'utf8'), /"entries":\s*\[\]/)
  assert.match(await fs.readFile(path.join(custom, 'README.md'), 'utf8'), /持久开源能力库/)
  assert.ok((await fs.stat(path.join(custom, 'objects'))).isDirectory())
})

test('技能安装成功后保存到持久库；新任务自动从库校验复用并复制到新工作区，不访问网络', async () => {
  const root = path.join(await tmp('lib-skill'), 'capability-library')
  const workspace1 = await tmp('task-one')
  const { d, result, candidate, need, app, state } = await installSkill(root, workspace1)
  assert.equal(result.status, 'installed')
  assert.equal(result.library.saved, true)
  assert.equal(result.library.reusableInFutureTasks, true)
  assert.equal(result.library.scope, 'persistent-library')
  assert.ok(result.library.integrityRoot && result.library.fileCount >= 2)
  const savedFile = path.join(root, 'objects', result.library.id, 'payload/skills/pdf-skill/helper.py')
  assert.match(await fs.readFile(savedFile, 'utf8'), /local skill helper/)
  const index = JSON.parse(await fs.readFile(path.join(root, 'library.json'), 'utf8'))
  assert.equal(index.schema_version, 1); assert.equal(index.entries.length, 1)
  const entry = index.entries[0]
  assert.equal(entry.repo, 'acme/pdf-skill'); assert.equal(entry.commit, COMMIT); assert.equal(entry.license, 'MIT'); assert.equal(entry.installMode, 'skill'); assert.equal(entry.status, 'ready')
  assert.deepEqual(entry.searchQueries, ['pdf table extraction skill'])
  // New discovery/library instance = later task/session. No network is allowed.
  const later = disc(root)
  const found = await later.discover(need)
  assert.equal(found.library.matched, true); assert.equal(found.recommendedCandidateId, 'C1')
  assert.equal(found.candidates[0].source, 'local_library'); assert.equal(found.candidates[0].libraryEntryId, entry.id)
  assert.equal(found.github.status, 'skipped_local_library_match'); assert.equal(found.pluginMarket.status, 'skipped_local_library_match'); assert.equal(found.catalog.status, 'skipped_local_library_match')
  // Real Coordinator: same-kind relevant need is automatically satisfied from the verified library, without approval/install.
  const workspace2 = await tmp('task-two')
  const ctx = { logger: { warn() {} }, get: () => undefined }
  const coordinator = new Coordinator(ctx, { capability: { libraryDir: root, catalog: false, fetch: noNetwork } })
  const state2 = { id: 'zc-library-two', run_dir: path.join(workspace2, '.zongcai-en/runs/zc-library-two'), mission: { title: '第二个PDF任务', background: '解析PDF表格', objective: '提取数据', deliverables: ['表格'], acceptance_criteria: ['完整'] }, capabilities: { next_id: 1, applications: [] } }
  const applications = await coordinator.processCapabilityNeeds(workspace2, state2, [need], { side: 'expert', node_id: 'T1' }, { agent: { id: 'moderator-session' }, signal: new AbortController().signal })
  assert.equal(applications.length, 1); assert.equal(applications[0].status, 'installed'); assert.equal(applications[0].auto_reused_from_library, true)
  assert.equal(applications[0].recommendation.source, 'local_library'); assert.equal(applications[0].recommendation.source_label, '持久能力库（已验证，可直接复用）')
  assert.equal(state2.capabilities.applications[0].user_decision, null, 'local verified reuse needs no new download/install approval')
  assert.equal(state2.capabilities.applications[0].execution.result.reusedFromLibrary, true)
  assert.match(await fs.readFile(path.join(workspace2, '.dsh/skills/pdf-skill/helper.py'), 'utf8'), /local skill helper/)
  const ledger = await fs.readFile(path.join(state2.run_dir, 'ledger.jsonl'), 'utf8'); assert.match(ledger, /capability\/library-reused/); assert.match(ledger, /"auto_reused":true/)
  const summary = coordinator.capabilitiesSummary(state2); assert.equal(summary.library.available, true); assert.equal(summary.library.path, root); assert.equal(summary.applications[0].auto_reused_from_library, true)
})

test('Python/npm安装成功后各存独立不可变版本，复用返回持久库绝对路径而非任务临时目录；Node强制无脚本', async () => {
  const root = path.join(await tmp('lib-code'), 'capability-library')
  const workspace = await tmp('code-task')
  const d = disc(root)
  const state = { id: 'zc-code', run_dir: path.join(workspace, '.zongcai-en/runs/zc-code') }
  const fakePython = async () => {
    const target = path.join(state.run_dir, 'runtime/python/site-packages')
    await fs.mkdir(path.join(target, 'tinydemo'), { recursive: true }); await fs.writeFile(path.join(target, 'tinydemo/__init__.py'), 'VALUE = 42\n')
    return { status: 'installed', installMode: 'python-wheel', packageSpec: 'tiny-demo==1.2.3', pythonExecutable: 'python-test', installedPackages: [{ name: 'tiny-demo', version: '1.2.3' }], pythonPath: path.relative(workspace, target).replaceAll('\\', '/') }
  }
  d.installTaskLocalPython = fakePython
  const pyCand = { name: 'acme/tiny-demo', title: 'tiny-demo', url: 'https://github.com/acme/tiny-demo', license: 'BSD-3-Clause', commit: COMMIT, stars: 99, installMode: 'python-wheel', installPackage: 'tiny-demo', installVersion: '1.2.3', detectedKinds: ['code_package'] }
  const pyNeed = { kind: 'code_package', need: 'tiny demo numerical helper', why: 'compute tiny demo', search_queries: ['tiny-demo python'], blocking: true }
  const pyApp = { id: 'APP-PY', need: pyNeed }
  const pyResult = await d.executeApproved(workspace, state, pyApp, pyCand)
  assert.equal(pyResult.status, 'installed'); assert.equal(pyResult.library.saved, true); assert.equal(pyResult.library.version, '1.2.3')
  assert.ok(pyResult.library.payloadDir.startsWith(root))
  assert.match(await fs.readFile(path.join(pyResult.library.payloadDir, 'tinydemo/__init__.py'), 'utf8'), /VALUE = 42/)
  const pyEntry = (await d.library.entries()).find(e => e.repo === 'acme/tiny-demo')
  const pyReuse = await d.reuseFromLibrary({ source: 'local_library', libraryEntryId: pyEntry.id }, { workspace: await tmp('reuse-py') })
  assert.equal(pyReuse.status, 'installed'); assert.equal(pyReuse.reusedFromLibrary, true); assert.equal(pyReuse.pythonPath, path.join(root, 'objects', pyEntry.id, 'payload')); assert.deepEqual(pyReuse.installedPackages, [{ name: 'tiny-demo', version: '1.2.3' }]); assert.match(pyReuse.usageHint, /无需重新pip安装/)
  // Node task-local install -> persisted runtime tree -> reused NODE_PATH path.
  const runtimeRoot = path.join(state.run_dir, 'runtime/node')
  await fs.mkdir(path.join(runtimeRoot, 'node_modules/tiny-node'), { recursive: true }); await fs.writeFile(path.join(runtimeRoot, 'node_modules/tiny-node/index.js'), 'module.exports = 7\n'); await fs.writeFile(path.join(runtimeRoot, 'package.json'), '{"dependencies":{"tiny-node":"2.4.0"}}')
  d.installTaskLocalNode = async () => ({ status: 'installed', installMode: 'npm-package', packageName: 'tiny-node', installedPackages: [{ name: 'tiny-node', version: '2.4.0' }], runtimeRoot: path.relative(workspace, runtimeRoot).replaceAll('\\', '/'), nodeModulesPath: path.relative(workspace, path.join(runtimeRoot, 'node_modules')).replaceAll('\\', '/') })
  const nodeCand = { name: 'acme/tiny-node', title: 'tiny-node', url: 'https://github.com/acme/tiny-node', license: 'MIT', commit: 'd'.repeat(40), stars: 50, installMode: 'npm-package', installPackage: 'tiny-node', installVersion: '2.4.0', detectedKinds: ['code_package'] }
  const nodeNeed = { kind: 'code_package', need: 'tiny node graph utility', why: 'process graph', search_queries: ['tiny-node javascript utility'], blocking: true }
  const nodeResult = await d.executeApproved(workspace, state, { id: 'APP-NODE', need: nodeNeed }, nodeCand)
  assert.equal(nodeResult.library.saved, true); assert.equal(nodeResult.library.version, '2.4.0')
  const nodeEntry = (await d.library.entries()).find(e => e.repo === 'acme/tiny-node')
  const nodeReuse = await d.library.reuse(nodeEntry.id, { workspace: await tmp('reuse-node') })
  assert.equal(nodeReuse.status, 'installed'); assert.equal(nodeReuse.nodeModulesPath, path.join(root, 'objects', nodeEntry.id, 'payload/node_modules')); assert.match(await fs.readFile(path.join(nodeReuse.nodeModulesPath, 'tiny-node/index.js'), 'utf8'), /module.exports = 7/); assert.match(nodeReuse.usageHint, /未重新执行npm安装/)
})

test('源码与原生插件登记：源码持久库可直接读；原生插件只保留来源记录并标明全局安装', async () => {
  const root = path.join(await tmp('lib-source'), 'capability-library')
  const workspace = await tmp('source-task'); const d = disc(root)
  d.downloadGithubArchive = async (c, destDir) => { const extractRoot = path.join(destDir, 'source'); await fs.mkdir(extractRoot, { recursive: true }); await fs.writeFile(path.join(extractRoot, 'README.md'), '# offline source\n'); return { archivePath: path.join(destDir, 'archive.tar.gz'), extractRoot, archiveBytes: 42, archiveSha256: 'fixture', extractedFiles: 1, commit: c.commit, url: `https://codeload.github.com/${c.name}/tar.gz/${c.commit}` } }
  const need = { kind: 'code_package', need: 'offline demo source toolkit', why: 'reference implementation', search_queries: ['offline demo toolkit'], blocking: true }
  const candidate = { name: 'acme/demo-toolkit', title: 'Demo toolkit', url: 'https://github.com/acme/demo-toolkit', license: 'Apache-2.0', commit: 'e'.repeat(40), stars: 77, detectedKinds: ['code_package'], installMode: 'source' }
  const state = { id: 'zc-src', run_dir: path.join(workspace, '.zongcai-en/runs/zc-src') }
  const r = await d.executeApproved(workspace, state, { id: 'APP-SRC', need }, candidate)
  assert.equal(r.status, 'downloaded'); assert.equal(r.library.saved, true)
  const entry = (await d.library.entries()).find(e => e.repo === 'acme/demo-toolkit')
  const reuse = await d.library.reuse(entry.id, { workspace: await tmp('reuse-src') })
  assert.equal(reuse.status, 'downloaded'); assert.equal(reuse.vendorPath, path.join(root, 'objects', entry.id, 'payload')); assert.match(await fs.readFile(path.join(reuse.vendorPath, 'README.md'), 'utf8'), /offline source/); assert.match(reuse.installHints.join(' '), /无需重新下载/)
  const native = await d.library.recordNative({ candidate: { ...candidate, installMode: 'dsh_plugin', name: 'acme/demo-dsh', detectedKinds: ['dsh_plugin'] }, application: { id: 'APP-PLUGIN', need: { ...need, kind: 'dsh_plugin', search_queries: ['offline demo dsh plugin'] } }, version: '0.4.2' })
  assert.equal(native.saved, true); assert.equal(native.entry.status, 'reference'); assert.equal(native.entry.storage.type, 'native-manager')
  const matches = await d.library.findMatches({ kind: 'dsh_plugin', need: 'offline demo dsh plugin', search_queries: ['offline demo dsh plugin'] })
  assert.equal(matches.some(x => x.name === 'acme/demo-dsh'), false, 'native-manager reference is not copied/reused as a payload')
})

test('完整性破坏或索引损坏时拒绝复用，不静默信任被篡改的本地包', async () => {
  const root = path.join(await tmp('lib-corrupt'), 'capability-library'); const workspace = await tmp('corrupt-task')
  const { d, result, need } = await installSkill(root, workspace)
  const entryId = result.library.id
  const payloadFile = path.join(root, 'objects', entryId, 'payload/skills/pdf-skill/helper.py')
  await fs.writeFile(payloadFile, 'print("TAMPERED")\n', 'utf8')
  await assert.rejects(() => d.library.verifyEntry(entryId), error => error.code === 'ZONGCAI_EN_LIBRARY_INTEGRITY_FAILED')
  const corruptTarget = await tmp('reuse-corrupt')
  await assert.rejects(() => d.library.reuse(entryId, { workspace: corruptTarget }), error => error.code === 'ZONGCAI_EN_LIBRARY_INTEGRITY_FAILED')
  const later = disc(root); const matches = await later.library.findMatches(need); assert.deepEqual(matches, [])
  // Discovery with a damaged local entry falls through to normal catalog/GitHub discovery, not auto-execution of tampered files.
  const fallback = await later.discover(need)
  assert.equal(fallback.library.matched, false); assert.notEqual(fallback.github.status, 'skipped_local_library_match')
  const unknownRoot = path.join(await tmp('lib-unknown-license'), 'capability-library'); const unknown = new CapabilityLibrary({ root: unknownRoot })
  await assert.rejects(() => unknown.recordNative({ candidate: { name: 'acme/no-license', license: null, detectedKinds: ['dsh_plugin'] }, application: { id: 'APP-X', need: { kind: 'dsh_plugin', search_queries: ['unknown license plugin'] } }, version: '1.0.0' }), error => error.code === 'ZONGCAI_EN_LIBRARY_LICENSE_UNCLEAR')
  assert.equal((await unknown.entries()).length, 0)
  await fs.writeFile(path.join(root, 'library.json'), '{broken', 'utf8')
  const broken = disc(root)
  assert.equal(broken.library.available, false, 'corrupt index makes library unavailable without overwriting it')
  await assert.rejects(() => broken.library.entries(), error => error.code === 'ZONGCAI_EN_LIBRARY_UNAVAILABLE')
  // Never silently overwrite damaged index.
  assert.equal(await fs.readFile(path.join(root, 'library.json'), 'utf8'), '{broken')
})
