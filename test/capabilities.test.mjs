import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { promises as fs } from 'node:fs'
import { CapabilityDiscovery, evaluateCandidates, extractTarGz, DEFAULT_PYPI_INDEXES, normalizePypiIndexes, autoApprovalPolicy } from '../lib/capabilities.mjs'
import { normalizeCapabilityNeeds, normalizeResult, normalizeTriage, normalizeReview } from '../lib/validation.mjs'

const NOW = new Date('2026-12-27T02:00:00.000Z')
const COMMIT = 'b'.repeat(40)

function jsonResponse(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })
}

async function fakeDiscovery() {
  const calls = { fetch: [], marketSearch: [], install: [] }
  const raw = { full_name: 'acme/pdf-skill', html_url: 'https://github.com/acme/pdf-skill', description: 'Extract tables from PDF for agents', stargazers_count: 123, forks_count: 8, language: 'Python', license: { spdx_id: 'MIT' }, updated_at: '2026-12-01T00:00:00Z', archived: false, fork: false, topics: ['pdf', 'skill'], default_branch: 'main' }
  const fetchImpl = async (url) => {
    calls.fetch.push(url)
    if (url.includes('/search/repositories?')) return jsonResponse({ items: [raw] })
    if (url.includes(`/repos/acme/pdf-skill/commits/main`)) return jsonResponse({ sha: COMMIT })
    if (url.includes(`/repos/acme/pdf-skill/git/trees/${COMMIT}?recursive=1`)) return jsonResponse({ tree: [{ path: 'package.json', type: 'blob' }, { path: 'SKILL.md', type: 'blob' }, { path: 'scripts/pdf.py', type: 'blob' }] })
    if (url.includes('/raw.githubusercontent.com/acme/pdf-skill/')) {
      if (url.endsWith('/SKILL.md')) return new Response('---\nname: pdf-skill\ndescription: Extract PDF tables\n---\n# PDF skill\n', { status: 200 })
      if (url.endsWith('/package.json')) return jsonResponse({ name: 'pdf-skill', version: '1.0.0', license: 'MIT', description: 'PDF helper' })
    }
    throw new Error(`unexpected fake URL ${url}`)
  }
  const market = {
    listIndexes: () => [{ url: 'https://market.example/index.json', title: { en: 'Example Market' } }],
    search: async (url, query) => {
      calls.marketSearch.push({ url, query })
      return {
        url, title: { en: 'Example Market' }, fetchedAt: Date.now(), total: 1, nextOffset: null, metadata: {},
        entries: [{ name: '@acme/dsh-pdf', title: { en: 'PDF Helper' }, description: { en: 'PDF tools for DSH' }, defaultVersion: '1.2.3', installation: { status: 'not-installed' }, metadata: { keywords: ['pdf'] }, repository: { url: 'https://github.com/acme/dsh-pdf' }, versions: [{ version: '1.2.3', publishTimestamp: Date.parse('2026-12-01T00:00:00Z'), install: { spec: '@acme/dsh-pdf@1.2.3', registry: 'https://registry.npmjs.org' }, compatibility: { compatible: true } }] }],
      }
    },
  }
  const ctx = { get: (name) => name === 'pluginMarket' ? market : undefined }
  // This legacy fixture isolates external GitHub/market retrieval; bundled catalog is covered by catalog.test.mjs.
  const discovery = new CapabilityDiscovery(ctx, { fetch: fetchImpl, now: () => NOW, sleep: async () => {}, minGithubSearchIntervalMs: 0, githubToken: null, catalog: false })
  return { discovery, calls, ctx }
}

test('能力需求契约：类型、通用检索词与 blocking 被严格规范化', () => {
  assert.deepEqual(normalizeCapabilityNeeds(undefined), [])
  const need = normalizeCapabilityNeeds([{ kind: 'skill', need: 'PDF 技能', why: '读取附件', search_queries: ['pdf extraction', ' pdf   extraction '], blocking: true }])
  assert.equal(need.length, 1)
  assert.deepEqual(need[0].search_queries, ['pdf extraction'])
  assert.equal(need[0].blocking, true)
  assert.throws(() => normalizeCapabilityNeeds([{ kind: 'random_junk', need: 'x', search_queries: ['q'] }]), /kind 必须是/)
  assert.throws(() => normalizeCapabilityNeeds([{ kind: 'skill', need: 'x', search_queries: [] }]), /至少包含一项/)
  assert.throws(() => normalizeCapabilityNeeds([{ kind: 'skill', need: 'x', search_queries: ['a\nb'] }]), /换行/)
  // Existing model outputs without the new field remain readable; explicit value is preserved.
  assert.deepEqual(normalizeResult({ summary: 'ok', content: 'x' }).capability_needs, [])
  assert.equal(normalizeResult({ summary: 'ok', content: 'x', capability_needs: [{ kind: 'code_package', need: 'pypdf', why: 'PDF', search_queries: ['pypdf'], blocking: false }] }).capability_needs[0].kind, 'code_package')
  assert.deepEqual(normalizeTriage({ verdict: 'proceed', assessment: 'ok', capability_needs: [] }, {}).capability_needs, [])
  assert.deepEqual(normalizeReview({ verdict: 'pass', capability_needs: [] }).capability_needs, [])
})

test('候选排序偏好类型匹配/兼容的市场插件，并保留候选理由与风险提示', () => {
  const need = { kind: 'skill', need: 'PDF extraction skill', search_queries: ['pdf extraction skill'], blocking: true }
  const raw = [
    { candidateId: 'C?', source: 'dsh_plugin_market', name: '@acme/pdf-plugin', title: 'PDF plugin', detectedKinds: ['dsh_plugin'], compatibility: { compatible: true }, installationStatus: 'not-installed', scoreBase: 1, updatedAt: '2026-12-01T00:00:00Z' },
    { candidateId: 'C?', source: 'github', name: 'acme/pdf-skill', title: 'acme/pdf-skill', detectedKinds: ['skill', 'code_package'], stars: 120, license: 'MIT', archived: false, fork: false, commit: COMMIT, skillFiles: ['SKILL.md'], updatedAt: '2026-12-01T00:00:00Z' },
    { candidateId: 'C?', source: 'github', name: 'old/irrelevant', title: 'old/irrelevant', detectedKinds: ['code_package'], stars: 5, archived: true, fork: true, license: null, updatedAt: '2020-01-01T00:00:00Z' },
  ]
  const ranked = evaluateCandidates(need, raw, NOW)
  assert.equal(ranked.length, 3)
  assert.equal(ranked[0].candidateId, 'C1')
  assert.ok(ranked[0].reasons.some(r => /类型匹配/.test(r)))
  assert.ok(ranked[0].caveats.some(r => /第三方软件/.test(r)))
  assert.equal(ranked[0].name, 'acme/pdf-skill')
  const dsh = evaluateCandidates({ kind: 'dsh_plugin', search_queries: ['pdf plugin'] }, [raw[0], raw[1]], NOW)
  assert.equal(dsh[0].name, '@acme/pdf-plugin')
  assert.ok(dsh[0].score > dsh[1].score)
})

test('自动检索：同时查询 GitHub 与用户配置的 DSH 插件市场，固定提交并识别技能/插件类型', async () => {
  const { discovery, calls } = await fakeDiscovery()
  const skill = await discovery.discover({ kind: 'skill', need: '解析 PDF 表格', why: '读取附件', search_queries: ['pdf table extraction skill'], blocking: true })
  assert.equal(skill.github.status, 'ok')
  assert.equal(skill.github.candidateCount, 1)
  assert.equal(skill.pluginMarket.status, 'ok')
  assert.equal(skill.pluginMarket.candidateCount, 1)
  assert.equal(skill.recommendedCandidateId, 'C1')
  const rec = skill.candidates.find(c => c.candidateId === 'C1')
  assert.equal(rec.source, 'github')
  assert.equal(rec.name, 'acme/pdf-skill')
  assert.equal(rec.commit, COMMIT)
  assert.deepEqual(rec.detectedKinds.sort(), ['code_package', 'skill'])
  assert.equal(rec.skillFiles[0], 'SKILL.md')
  assert.ok(rec.reasons.some(r => /GitHub 星标约 123/.test(r)))
  assert.ok(skill.candidates.some(c => c.source === 'dsh_plugin_market' && c.name === '@acme/dsh-pdf'))
  assert.ok(skill.requestedActions.some(x => /SKILL\.md/.test(x)))
  assert.equal(skill.risk.level, 'medium')
  assert.ok(calls.fetch.some(u => u.includes('/search/repositories?q=pdf%20table%20extraction%20skill')))
  assert.equal(calls.marketSearch.length, 1)
  assert.equal(calls.marketSearch[0].query.text, 'pdf table extraction skill')

  const plugin = await discovery.discover({ kind: 'dsh_plugin', need: '官方 PDF 插件', why: '缺插件', search_queries: ['pdf plugin'], blocking: true })
  const rec2 = plugin.candidates.find(c => c.candidateId === plugin.recommendedCandidateId)
  assert.equal(rec2.source, 'dsh_plugin_market')
  assert.equal(rec2.name, '@acme/dsh-pdf')
  assert.equal(rec2.installSpec, '@acme/dsh-pdf@1.2.3')
  assert.equal(rec2.compatibility.compatible, true)
  assert.match(plugin.suggestion, /DSH 插件市场索引|建议优先评估/)
})

test('插件市场未启用或未配置索引时如实标记，不伪造候选；GitHub 结果仍可用', async () => {
  const { discovery } = await fakeDiscovery()
  discovery.ctx = { get: () => undefined }
  let res = await discovery.discover({ kind: 'code_package', need: 'pdf helper', why: 'x', search_queries: ['pdf table extraction'], blocking: false })
  assert.equal(res.pluginMarket.status, 'unavailable')
  assert.match(res.pluginMarket.reason, /未启用/)
  assert.ok(res.candidates.some(c => c.source === 'github'))
  discovery.ctx = { get: () => ({ listIndexes: () => [] }) }
  res = await discovery.discover({ kind: 'code_package', need: 'pdf helper', why: 'x', search_queries: ['pdf table extraction'], blocking: false })
  assert.equal(res.pluginMarket.status, 'not_configured')
  assert.match(res.pluginMarket.reason, /尚未配置/)
})

test('插件批准执行：交由 DSH 原生 pluginManager；需重启或挂起构建时保持人工门', async () => {
  let response = { changed: true, application: 'applied', target: '@acme/dsh-pdf', bundle: '@acme/dsh-pdf', version: '1.2.3', warnings: [] }
  const seen = []
  const ctx = { get: (name) => name === 'pluginManager' ? { installBundle: async (spec, opts) => { seen.push({ spec, opts }); return response } } : undefined }
  const d = new CapabilityDiscovery(ctx)
  const app = { id: 'APP-001', need: { kind: 'dsh_plugin' } }
  const candidate = { source: 'dsh_plugin_market', installSpec: '@acme/dsh-pdf@1.2.3', registry: 'https://registry.npmjs.org', compatibility: { compatible: true } }
  let out = await d.installDshPlugin(app, candidate)
  assert.equal(out.status, 'installed')
  assert.deepEqual(seen[0], { spec: '@acme/dsh-pdf@1.2.3', opts: { enabled: true, registry: 'https://registry.npmjs.org' } })
  response = { changed: true, application: 'restart-required', target: '@acme/dsh-pdf', bundle: '@acme/dsh-pdf', version: '1.2.3', restartReason: 'no-hmr', warnings: [] }
  out = await d.installDshPlugin(app, candidate)
  assert.equal(out.status, 'installed_restart_required')
  response = { changed: false, application: 'failed', error: { code: 'operation-error', diagnostic: 'blocked builds' }, pendingBuilds: ['native-dep@1.0.0'] }
  out = await d.installDshPlugin(app, candidate)
  assert.equal(out.status, 'awaiting_manual_install')
  assert.match(out.detail, /不会自动批准/)
  const model = await d.executeApproved(process.cwd(), { run_dir: path.join(os.tmpdir(), 'zongcai-model-app') }, { id: 'APP-002', need: { kind: 'model_api' } }, {})
  assert.equal(model.status, 'awaiting_manual_install')
})

test('免确认策略只覆盖受信Python二进制wheel与许可清晰的GitHub技能包', () => {
  assert.deepEqual(normalizePypiIndexes().slice(0, 5), [
    'https://mirrors.tuna.tsinghua.edu.cn/pypi/web/simple',
    'https://mirrors.aliyun.com/pypi/simple',
    'https://mirrors.cloud.tencent.com/pypi/simple',
    'https://repo.huaweicloud.com/repository/pypi/simple',
    'https://mirrors.ustc.edu.cn/pypi/web/simple',
  ])
  assert.equal(normalizePypiIndexes('http://insecure.example/simple,https://mirror.example/simple')[0], 'https://mirror.example/simple')
  const pyNeed = { kind: 'code_package', search_queries: ['opencv'] }
  const pyCandidate = { source: 'bundled_catalog', installMode: 'python-wheel', installPackage: 'opencv-python-headless', installVersion: '4.10.0', detectedKinds: ['code_package'], freeOpenSource: true, license: 'Apache-2.0' }
  assert.equal(autoApprovalPolicy(pyNeed, pyCandidate).policy, 'trusted_python_wheel')
  const skillNeed = { kind: 'skill', search_queries: ['pdf skill'] }
  const skillCandidate = { source: 'github', installMode: 'skill', skillFiles: ['SKILL.md'], commit: COMMIT, detectedKinds: ['skill'], license: 'MIT' }
  assert.equal(autoApprovalPolicy(skillNeed, skillCandidate).policy, 'trusted_github_skill')
  assert.equal(autoApprovalPolicy(skillNeed, { ...skillCandidate, license: null }).auto, false)
  assert.equal(autoApprovalPolicy({ kind: 'code_package', search_queries: ['node'] }, { source: 'bundled_catalog', installMode: 'npm-package', installPackage: 'left-pad', detectedKinds: ['code_package'], freeOpenSource: true, license: 'MIT' }).auto, false)
  assert.equal(autoApprovalPolicy({ kind: 'dsh_plugin', search_queries: ['plugin'] }, { source: 'github', installMode: 'dsh_plugin', commit: COMMIT, detectedKinds: ['dsh_plugin'], license: 'MIT', installableDsh: true }).auto, false)
  assert.equal(autoApprovalPolicy({ kind: 'reference', search_queries: ['awesome'] }, { source: 'bundled_catalog', installMode: 'reference', detectedKinds: ['reference'], freeOpenSource: false, license: 'CC-BY-4.0' }).auto, false)
})

test('Python wheel安装按顺序优先使用国内PyPI镜像，失败自动回退下一个', async () => {
  const calls = []
  const runner = async (_cmd, args) => {
    if (args.includes('--version')) return { code: 0, stdout: 'Python 3.12', stderr: '' }
    const index = args[args.indexOf('--index-url') + 1]
    calls.push({ index, args })
    assert.ok(args.includes('--only-binary=:all:'))
    assert.ok(!args.join(' ').includes('--extra-index-url'))
    if (calls.length === 1) return { code: 1, stdout: '', stderr: 'first mirror unavailable' }
    const report = args[args.indexOf('--report') + 1]
    await fs.writeFile(report, JSON.stringify({ install: [{ metadata: { name: 'opencv-python-headless', version: '4.10.0' } }] }))
    return { code: 0, stdout: 'Successfully installed', stderr: '' }
  }
  const discovery = new CapabilityDiscovery({}, { commandRunner: runner, pythonExecutable: 'python-test', pypiIndexUrls: DEFAULT_PYPI_INDEXES, library: false })
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-pypi-'))
  try {
    const state = { run_dir: path.join(workspace, '.zongcai-en', 'runs', 'zc-pypi') }
    const application = { id: 'APP-OPENCV', need: { kind: 'code_package' } }
    const candidate = { source: 'bundled_catalog', installMode: 'python-wheel', installPackage: 'opencv-python-headless', installVersion: '4.10.0', detectedKinds: ['code_package'], freeOpenSource: true, license: 'Apache-2.0' }
    const out = await discovery.executeApproved(workspace, state, application, candidate)
    assert.equal(out.status, 'installed')
    assert.equal(out.indexUrl, DEFAULT_PYPI_INDEXES[1])
    assert.equal(calls.length, 2)
    assert.deepEqual(calls.map(c => c.index), DEFAULT_PYPI_INDEXES.slice(0, 2))
    assert.equal(out.mirror_attempts.length, 2)
    assert.equal(out.mirror_attempts[0].ok, false)
    assert.equal(out.mirror_attempts[1].ok, true)
    assert.equal(out.installedPackages[0].name, 'opencv-python-headless')
    assert.equal(out.installedPackages[0].version, '4.10.0')
    assert.match(out.detail, /受信PyPI镜像/)
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})

function tarHeader(name, size, type = '0') {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100, 'utf8')
  h.write('0000644\0', 100, 8, 'ascii')
  h.write('0000000\0', 108, 8, 'ascii')
  h.write('0000000\0', 116, 8, 'ascii')
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii')
  h.write('00000000000\0', 136, 12, 'ascii')
  h.fill(32, 148, 156)
  h.write(type, 156, 1, 'ascii')
  h.write('ustar\0', 257, 6, 'ascii')
  h.write('00', 263, 2, 'ascii')
  return h
}
function tarEntry(name, text, type = '0') {
  const data = Buffer.from(text, 'utf8')
  const h = tarHeader(name, data.length, type)
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([h, data, pad])
}
function tarGz(entries) {
  return zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))
}

test('安全解包：仅提取固定提交归档内的普通文件，剥离根目录并拒绝路径穿越/符号链接', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-tar-'))
  try {
    const archive = tarGz([
      tarEntry('repo-abc/SKILL.md', '---\nname: demo-skill\ndescription: demo\n---\nbody'),
      tarEntry('repo-abc/references/guide.txt', 'hello'),
      tarEntry('repo-abc/evil-link', '/etc/passwd', '2'),
    ])
    const dest = path.join(tmp, 'out')
    const count = extractTarGz(archive, dest, { stripFirstComponent: true })
    assert.equal(count, 2)
    assert.equal(await fs.readFile(path.join(dest, 'SKILL.md'), 'utf8').then(s => s.includes('demo-skill')), true)
    assert.equal(await fs.readFile(path.join(dest, 'references/guide.txt'), 'utf8'), 'hello')
    await assert.rejects(() => fs.access(path.join(dest, 'evil-link')))
    const traversal = tarGz([tarEntry('repo-abc/../outside.txt', 'bad')])
    await assert.rejects(() => Promise.resolve().then(() => extractTarGz(traversal, path.join(tmp, 'bad'))), /非法路径/)
  } finally { await fs.rm(tmp, { recursive: true, force: true }) }
})

test('技能安装：批准后从固定提交下载，只安装合法 SKILL.md 到工作区 .dsh/skills', async () => {
  const { discovery } = await fakeDiscovery()
  const archive = tarGz([
    tarEntry('pdf-skill-abc/SKILL.md', '---\nname: pdf-skill\ndescription: Extract PDF tables\n---\n# PDF skill'),
    tarEntry('pdf-skill-abc/scripts/read.py', 'print("read")\n'),
  ])
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-skill-'))
  try {
    const state = { run_dir: path.join(workspace, '.zongcai-en', 'runs', 'zc-test') }
    const application = { id: 'APP-001', need: { kind: 'skill' } }
    const candidate = { source: 'github', name: 'acme/pdf-skill', repo: 'pdf-skill', commit: COMMIT }
    discovery.codeloadBase = 'https://codeload.example'
    discovery.fetchImpl = async (url) => { assert.equal(url, `https://codeload.example/acme/pdf-skill/tar.gz/${COMMIT}`); return new Response(archive, { status: 200 }) }
    const out = await discovery.executeApproved(workspace, state, application, candidate)
    assert.equal(out.status, 'installed')
    assert.equal(out.installedSkills[0].name, 'pdf-skill')
    assert.equal(out.installedSkills[0].path, '.dsh/skills/pdf-skill')
    assert.match(await fs.readFile(path.join(workspace, '.dsh/skills/pdf-skill/SKILL.md'), 'utf8'), /Extract PDF tables/)
    assert.equal(out.download.commit, COMMIT)
    assert.equal(out.download.archiveSha256.length, 64)
    // 不覆盖已有同名技能。
    const again = await discovery.executeApproved(workspace, state, application, candidate)
    assert.equal(again.status, 'awaiting_manual_install')
    assert.match(again.detail, /未覆盖/)
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})

test('代码包批准执行：固定提交源码放入任务隔离 vendor，只下载解压，不执行安装脚本', async () => {
  const { discovery } = await fakeDiscovery()
  const archive = tarGz([tarEntry('lib-abc/package.json', '{"name":"pdf-lib"}'), tarEntry('lib-abc/index.js', 'module.exports={}')])
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-vendor-'))
  try {
    const state = { run_dir: path.join(workspace, '.zongcai-en', 'runs', 'zc-test') }
    discovery.codeloadBase = 'https://codeload.example'
    discovery.fetchImpl = async () => new Response(archive, { status: 200 })
    const out = await discovery.executeApproved(workspace, state, { id: 'APP-003', need: { kind: 'code_package' } }, { source: 'github', name: 'acme/pdf-lib', repo: 'pdf-lib', commit: COMMIT, ecosystems: ['node'] })
    assert.equal(out.status, 'downloaded')
    assert.equal(out.vendorPath, '.zongcai-en/runs/zc-test/vendor/APP-003/pdf-lib')
    assert.match(await fs.readFile(path.join(workspace, out.vendorPath, 'package.json'), 'utf8'), /pdf-lib/)
    assert.ok(out.installHints.some(h => /未执行 npm install/.test(h)))
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})
