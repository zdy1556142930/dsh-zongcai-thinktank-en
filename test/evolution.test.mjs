import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { promises as fs } from 'node:fs'
import { EvolutionEngine, compareVersions } from '../lib/evolution.mjs'

const BRAND = 'zongcai-en'
const PKG = '@local/dsh-zongcai-thinktank-en'
const temp = prefix => fs.mkdtemp(path.join(os.tmpdir(), `${prefix}-`))
const J = value => JSON.stringify(value)
const sha = value => crypto.createHash('sha256').update(value).digest('hex')

test('版本比较：稳定版高于预发行版，数字段按数值比较', () => {
  assert.equal(compareVersions('0.10.0', '0.9.4-rc.1'), 1)
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1)
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
  assert.equal(compareVersions('1.0.0-rc.2', '1.0.0-rc.10'), -1)
  assert.throws(() => compareVersions('x', '1.0.0'), /无法比较版本号/)
})

test('经验只记录统计，不保存任务正文；成功与失败均可统计', async () => {
  const dataDir = await temp('evolution-exp')
  const engine = new EvolutionEngine({ brand: BRAND, packageName: PKG, version: '1.0.0', dataDir, autoCheckUpdates: false })
  const base = { id: 'mission-1', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:10.000Z', status: 'delivered', triage: { workflow_mode: 'direct', complexity: 'simple', estimated_nodes: 1 }, nodes: {}, capabilities: { applications: [] } }
  await engine.recordOutcome('/tmp/ws', base)
  await engine.recordOutcome('/tmp/ws', { ...base, id: 'mission-2', status: 'cancelled' })
  const rows = await engine.readExperiences()
  assert.equal(rows.length, 2)
  assert.equal(rows[0].workflow_mode, 'direct')
  assert.equal(rows[0].delivered, true)
  assert.equal(rows[1].delivered, false)
  assert.equal(rows[0].duration_ms, 10000)
  assert.ok(!Object.hasOwn(rows[0], 'title'))
  assert.ok(!Object.hasOwn(rows[0], 'mission'))
})

test('空闲门：忙碌、刚有活动或资源不足时跳过，不运行周期', async () => {
  const dataDir = await temp('evolution-idle')
  const engine = new EvolutionEngine({
    brand: BRAND, packageName: PKG, version: '1.0.0', dataDir,
    idleAfterMs: 60_000, autoCheckUpdates: false, minFreeMemPercent: 0, minFreeMemMb: 1024,
    resources: { cpus: () => [], freemem: () => 1024 ** 3, totalmem: () => 8 * 1024 ** 3 },
  })
  engine._isBusy = () => true
  engine._lastActivity = Date.now() - 10 * 60_000
  assert.equal((await engine.tick()).reason, 'busy')
  engine._isBusy = () => false
  engine._lastActivity = Date.now()
  assert.equal((await engine.tick()).reason, 'not_idle')
  engine._lastActivity = Date.now() - 10 * 60_000
  engine.resources = { cpus: () => [], freemem: () => 0, totalmem: () => 8 * 1024 ** 3 }
  const blocked = await engine.tick()
  assert.equal(blocked.reason, 'resources')
  assert.match(blocked.detail, /空闲内存/)
  assert.equal((await engine.readState()).totalCycles ?? 0, 0)
})

test('从历史统计学习规则，快照可回滚，并在成功率明显下降时自动回滚', async () => {
  const dataDir = await temp('evolution-learn')
  const engine = new EvolutionEngine({ brand: BRAND, packageName: PKG, version: '1.0.0', dataDir, minSamples: 8, autoCheckUpdates: false })
  const base = { id: 'm', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:05.000Z', triage: { workflow_mode: 'direct', complexity: 'simple', estimated_nodes: 1 }, nodes: {}, capabilities: { applications: [] } }
  for (let i = 0; i < 10; i++) await engine.recordOutcome('/tmp/ws', { ...base, id: `ok-${i}`, status: 'delivered' })
  const first = await engine.runCycle('manual', { force: true })
  assert.equal(first.ran, true)
  assert.equal(first.changed, true)
  assert.equal(first.revision, 1)
  const profile = await engine.loadProfile()
  assert.ok(profile.rules.some(r => r.id === 'direct-trust'))
  assert.match(engine.playbookFor(), /direct/)
  assert.match(await fs.readFile(engine.playbookFile, 'utf8'), /自进化方法手册/)
  assert.ok((await engine.listSnapshots()).length >= 1)
  const rolledBack = await engine.rollbackProfile('manual')
  assert.equal(rolledBack.revision, 2)
  assert.ok(!(await engine.loadProfile()).rules.some(r => r.id === 'direct-trust'))
  // Re-apply, then simulate a post-apply quality regression.
  const state = await engine.readState()
  state.rejected = {}
  await engine.writeJson(engine.stateFile, state)
  const second = await engine.runCycle('manual', { force: true })
  assert.equal(second.changed, true)
  assert.ok((await engine.loadProfile()).rules.some(r => r.id === 'direct-trust'))
  for (let i = 0; i < 10; i++) await engine.recordOutcome('/tmp/ws', { ...base, id: `bad-${i}`, status: 'cancelled' })
  const regression = await engine.runCycle('manual', { force: true })
  assert.equal(regression.rolledBack, true)
  assert.ok(!(await engine.loadProfile()).rules.some(r => r.id === 'direct-trust'))
})

test('自更新：本地更新包经哈希/包名版本/验证门后暂存，应用保留运行数据并可回滚', async () => {
  const root = await temp('evolution-update')
  const pkgDir = path.join(root, 'plugin')
  const updatesDir = path.join(root, 'dist')
  const fakeTree = path.join(root, 'fake-extract')
  await fs.mkdir(path.join(pkgDir, 'lib'), { recursive: true })
  await fs.mkdir(path.join(pkgDir, 'evolution'), { recursive: true })
  await fs.mkdir(path.join(pkgDir, 'capability-library'), { recursive: true })
  await fs.mkdir(updatesDir, { recursive: true })
  await fs.mkdir(path.join(fakeTree, 'zongcai-thinktank-en', 'lib'), { recursive: true })
  await fs.writeFile(path.join(pkgDir, 'package.json'), J({ name: PKG, version: '1.0.0' }))
  await fs.writeFile(path.join(pkgDir, 'README.md'), 'old readme')
  await fs.writeFile(path.join(pkgDir, 'lib', 'old-only.txt'), 'old')
  await fs.writeFile(path.join(pkgDir, 'evolution', 'keep.json'), '{"keep":true}')
  await fs.writeFile(path.join(pkgDir, 'capability-library', 'keep.txt'), 'keep')
  await fs.writeFile(path.join(fakeTree, 'zongcai-thinktank-en', 'package.json'), J({ name: PKG, version: '2.0.0' }))
  await fs.writeFile(path.join(fakeTree, 'zongcai-thinktank-en', 'README.md'), 'new readme')
  await fs.writeFile(path.join(fakeTree, 'zongcai-thinktank-en', 'lib', 'added.txt'), 'new')
  const archiveName = `总裁智囊团-dsh-portable-2.0.0.zip`
  const archiveBytes = Buffer.from('not-a-real-zip-for-logic-test')
  await fs.writeFile(path.join(updatesDir, archiveName), archiveBytes)
  await fs.writeFile(path.join(updatesDir, `${archiveName}.sha256`), `${sha(archiveBytes)}  ${archiveName}\n`)
  const engine = new EvolutionEngine({
    brand: BRAND, packageName: PKG, version: '1.0.0', packageDir: pkgDir,
    dataDir: path.join(pkgDir, 'evolution'), updateDir: updatesDir,
    extractArchive: async (_archive, staging) => { await fs.cp(fakeTree, staging, { recursive: true }) },
    verifyUpdate: async () => ({ ok: true, tests: 3, output: 'verified in test' }),
    autoCheckUpdates: false,
  })
  const info = await engine.checkUpdate()
  assert.equal(info.available, true)
  assert.equal(info.latest, '2.0.0')
  assert.equal(info.source, 'local')
  const staged = await engine.stageUpdate(info)
  assert.equal(staged.ok, true)
  assert.match(staged.packageRoot, /staging/)
  const applied = await engine.applyStagedUpdate()
  assert.equal(applied.restart_required, true)
  assert.equal(JSON.parse(await fs.readFile(path.join(pkgDir, 'package.json'), 'utf8')).version, '2.0.0')
  assert.equal(await fs.readFile(path.join(pkgDir, 'README.md'), 'utf8'), 'new readme')
  assert.equal(await fs.readFile(path.join(pkgDir, 'lib', 'added.txt'), 'utf8'), 'new')
  await assert.rejects(() => fs.stat(path.join(pkgDir, 'lib', 'old-only.txt')), /ENOENT/)
  assert.equal(await fs.readFile(path.join(pkgDir, 'evolution', 'keep.json'), 'utf8'), '{"keep":true}')
  assert.equal(await fs.readFile(path.join(pkgDir, 'capability-library', 'keep.txt'), 'utf8'), 'keep')
  const rollback = await engine.rollbackPackage()
  assert.equal(rollback.restart_required, true)
  assert.equal(JSON.parse(await fs.readFile(path.join(pkgDir, 'package.json'), 'utf8')).version, '1.0.0')
  assert.equal(await fs.readFile(path.join(pkgDir, 'README.md'), 'utf8'), 'old readme')
  await assert.rejects(() => fs.stat(path.join(pkgDir, 'lib', 'added.txt')), /ENOENT/)
  assert.equal(await fs.readFile(path.join(pkgDir, 'evolution', 'keep.json'), 'utf8'), '{"keep":true}')
})

test('自更新：SHA-256 不匹配时拒绝暂存', async () => {
  const root = await temp('evolution-badhash')
  const updatesDir = path.join(root, 'dist')
  await fs.mkdir(updatesDir, { recursive: true })
  const archiveName = `总裁智囊团-dsh-portable-2.0.0.zip`
  const archiveBytes = Buffer.from('tampered')
  await fs.writeFile(path.join(updatesDir, archiveName), archiveBytes)
  await fs.writeFile(path.join(updatesDir, `${archiveName}.sha256`), `${'0'.repeat(64)}  ${archiveName}\n`)
  const engine = new EvolutionEngine({
    brand: BRAND, packageName: PKG, version: '1.0.0', packageDir: root, dataDir: path.join(root, 'evolution'),
    updateDir: updatesDir, autoCheckUpdates: false,
  })
  const info = await engine.checkUpdate()
  assert.equal(info.available, true)
  await assert.rejects(() => engine.stageUpdate(info), /SHA-256 校验失败/)
})

test('内置自进化能力包登记了用户列出的仓库与 SkillOpt-Sleep', async () => {
  const engine = new EvolutionEngine({ brand: BRAND, packageName: PKG, version: '1.0.0' })
  const kit = await engine.kit()
  assert.equal(kit.available, true)
  assert.ok(kit.repos.length >= 14)
  const repos = new Set(kit.repos.map(r => r.repo))
  for (const repo of [
    'Across2005/harness-self-evolution', 'csiroqa/self-iteration-forge', 'jianghuife/dsh-self-evolve',
    'william-jin-cmu/dsh-evolve', 'Junkrat9527/dsh-double', 'A-EVO-Lab/a-evolve', 'zzatpku/AgentFactory',
    'garyqlin/gbase', 'Coder-Beam/Quick-Agents-for-Z.AI-GLM', 'LilMGenius/paperthin', 'aro-brez/weevolve',
    'microsoft/SkillOpt', 'zhao-wuyan/self-evolving-workflow',
  ]) assert.ok(repos.has(repo), `kit must register ${repo}`)
  assert.ok(kit.repos.some(r => r.kitId === 'skillopt-sleep'))
})
