/**
 * Persistent, reusable capability library.
 *
 * The library is deliberately separate from a mission's task-isolated runtime:
 * only a successful, explicitly user-approved installation/download is copied
 * here. Every object is immutable-by-convention, content-addressed for
 * verification, and registered with provenance + license metadata. A later
 * similar need can reuse an intact object without another network download.
 */
import fsSync from 'node:fs'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const LIBRARY_DIR_NAME = 'capability-library'
export const LIBRARY_SCHEMA_VERSION = 1

export class LibraryError extends Error {
  constructor(message, code = 'ZONGCAI_EN_LIBRARY_ERROR') {
    super(message)
    this.name = 'LibraryError'
    this.code = code
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex')
const nowIso = () => new Date().toISOString()
const posix = value => value.replaceAll('\\', '/')
const LIBRARY_STOPWORDS = new Set(['the','and','for','with','from','that','this','into','using','use','used','need','needs','skill','skills','package','packages','library','tool','tools','task','work','workflow','file','files','data','python','javascript','code','open','source','github','create','make','build','run','running','about','without','based'])
function assertFreeOpenSourceLicense(candidate) {
  if (candidate?.freeOpenSource === false) throw new LibraryError('非免费开源或许可受限的候选不写入持久能力库', 'ZONGCAI_EN_LIBRARY_LICENSE_NOT_FREE')
  if (candidate?.source === 'bundled_catalog') return
  const license = String(candidate?.license ?? '').trim()
  if (!license || /unknown|unclear|other|noassertion|未确认|未找到|非商业|noncommercial|proprietary|source.available|仅参考/i.test(license)) throw new LibraryError('许可证未确认是免费开源，不写入可自动复用的持久能力库', 'ZONGCAI_EN_LIBRARY_LICENSE_UNCLEAR')
}

/** Resolve the shared library path: explicit config > environment > package-local default. */
export function resolveLibraryDir({ config = {}, env = process.env } = {}) {
  const raw = config.capabilityLibraryDir ?? config.libraryDir ?? config.capability?.libraryDir ?? env?.ZONGCAI_EN_LIBRARY_DIR ?? path.join(PACKAGE_ROOT, LIBRARY_DIR_NAME)
  if (typeof raw !== 'string' || !raw.trim()) throw new LibraryError('持久能力库路径必须是非空字符串。', 'ZONGCAI_EN_LIBRARY_BAD_PATH')
  return path.resolve(raw.trim())
}

export function defaultLibraryDir() { return path.join(PACKAGE_ROOT, LIBRARY_DIR_NAME) }

function libraryReadme(root) {
  return [
    '# 总裁智囊团 · 持久开源能力库',
    '',
    `此目录由总裁智囊团 v0.9.0 创建，默认位于插件安装目录内。当前库路径：${root}`,
    '',
    '- `library.json`：已审核并成功下载/安装的能力索引（来源仓库、固定提交、许可、版本、路径、校验值）。',
    '- `objects/<编号>/payload/`：真实保存的能力内容。Python 为已安装的 site-packages，Node 为 runtime 树，技能为其目录，源码为固定提交的解压树。',
    '- `objects/<编号>/integrity.json`：逐文件 SHA-256、大小与整树校验根。复用时先验证，损坏/被改动的对象不会被自动调用或安装。',
    '- 只有任务中经用户明确批准且执行成功的免费开源能力才会存入；非商用/许可未明/manual未下载项目不存；模型权重、API密钥、商业软件本体不在本库。',
    '- 后续类似任务由目录优先发现本地匹配，验证完整后直接复用库内路径（技能则从库复制到当前工作区技能目录），不从网络重新下载安装。',
    '- 这里是本机可写数据目录，不属于 npm/GitHub 发布的静态包；不要提交到版本库、不要随意手工修改 payload/索引。删除本目录等于清空持久库。',
    '- 自定义位置：环境变量 `ZONGCAI_EN_LIBRARY_DIR`，或插件配置 `capabilityLibraryDir` / `capability.libraryDir`；优先级为显式配置 > 环境变量 > 插件目录默认值。',
    '',
  ].join('\n')
}

export class CapabilityLibrary {
  constructor({ root, log = () => {} } = {}) {
    if (typeof root !== 'string' || !root.trim()) throw new LibraryError('CapabilityLibrary 缺少根目录', 'ZONGCAI_EN_LIBRARY_BAD_PATH')
    this.root = path.resolve(root)
    this.indexPath = path.join(this.root, 'library.json')
    this.objectsDir = path.join(this.root, 'objects')
    this.log = log
    this._lock = Promise.resolve()
    this.error = null
    this._initialized = false
  }

  /**
   * Create/validate the library only when this plugin is actually used.
   * Plugin activation stays free of synchronous disk I/O, which matters on
   * slow disks and for sessions that never touch this preset.
   */
  _init() {
    if (this._initialized) return
    this._initialized = true
    try {
      fsSync.mkdirSync(this.root, { recursive: true })
      fsSync.mkdirSync(this.objectsDir, { recursive: true })
      const readme = path.join(this.root, 'README.md')
      if (!fsSync.existsSync(readme)) fsSync.writeFileSync(readme, libraryReadme(this.root), 'utf8')
      if (!fsSync.existsSync(this.indexPath)) {
        fsSync.writeFileSync(this.indexPath, JSON.stringify({ schema_version: LIBRARY_SCHEMA_VERSION, updated_at: nowIso(), entries: [] }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
      } else {
        // Validate eagerly, without overwriting a possibly valuable damaged index.
        const parsed = JSON.parse(fsSync.readFileSync(this.indexPath, 'utf8'))
        if (!parsed || parsed.schema_version !== LIBRARY_SCHEMA_VERSION || !Array.isArray(parsed.entries)) throw new LibraryError('library.json 版本/结构不受支持', 'ZONGCAI_EN_LIBRARY_INDEX_INVALID')
      }
    } catch (error) {
      this.error = String(error?.message ?? error)
      this.log(`持久能力库不可用（${this.root}）：${this.error}`)
    }
  }

  get available() { this._init(); return !this.error }
  info() {
    this._init()
    return this.error ? { enabled: true, available: false, path: this.root, error: this.error } : { enabled: true, available: true, path: this.root, index: this.indexPath }
  }
  async _exclusive(work) {
    const previous = this._lock
    let release
    this._lock = new Promise(resolve => { release = resolve })
    await previous
    try { return await work() } finally { release() }
  }
  async _readIndex() {
    if (!this.available) throw new LibraryError(`持久能力库不可用：${this.error}`, 'ZONGCAI_EN_LIBRARY_UNAVAILABLE')
    let parsed
    try { parsed = JSON.parse(await fsp.readFile(this.indexPath, 'utf8')) } catch (error) { throw new LibraryError(`library.json 无法读取：${error?.message ?? error}`, 'ZONGCAI_EN_LIBRARY_INDEX_INVALID') }
    if (!parsed || parsed.schema_version !== LIBRARY_SCHEMA_VERSION || !Array.isArray(parsed.entries)) throw new LibraryError('library.json 结构损坏或版本不符', 'ZONGCAI_EN_LIBRARY_INDEX_INVALID')
    return parsed
  }
  async _writeIndex(index) {
    index.schema_version = LIBRARY_SCHEMA_VERSION
    index.updated_at = nowIso()
    const temp = `${this.indexPath}.${process.pid}.${Date.now()}.tmp`
    await fsp.writeFile(temp, JSON.stringify(index, null, 2) + '\n', 'utf8')
    await fsp.rename(temp, this.indexPath)
  }
  objectDir(id) {
    if (!/^[a-z0-9][a-z0-9._-]{2,150}$/.test(id)) throw new LibraryError('非法能力库编号', 'ZONGCAI_EN_LIBRARY_BAD_ID')
    return path.join(this.objectsDir, id)
  }
  async _hashTree(root) {
    const files = []
    async function walk(dir, rel = '') {
      const entries = await fsp.readdir(dir, { withFileTypes: true })
      entries.sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        const childRel = rel ? `${rel}/${entry.name}` : entry.name
        const childAbs = path.join(dir, entry.name)
        if (entry.isDirectory()) await walk(childAbs, childRel)
        else if (entry.isFile()) {
          const data = await fsp.readFile(childAbs)
          files.push({ path: childRel, size: data.length, sha256: sha256(data) })
        } else if (entry.isSymbolicLink()) throw new LibraryError(`能力对象含符号链接，拒绝存入/校验：${childRel}`, 'ZONGCAI_EN_LIBRARY_SYMLINK')
      }
    }
    await walk(root)
    files.sort((a, b) => a.path.localeCompare(b.path))
    const totalBytes = files.reduce((n, f) => n + f.size, 0)
    const rootHash = sha256(files.map(f => `${f.path}\0${f.size}\0${f.sha256}`).join('\n'))
    return { algorithm: 'sha256', files, fileCount: files.length, totalBytes, root: rootHash }
  }
  async _verifyOnDisk(entry) {
    if (!entry?.storage || entry.storage.type !== 'payload') throw new LibraryError('该索引项没有可复用载荷', 'ZONGCAI_EN_LIBRARY_NO_PAYLOAD')
    const dir = this.objectDir(entry.id)
    const payloadDir = path.join(dir, 'payload')
    const integrityFile = path.join(dir, 'integrity.json')
    let trusted
    try { trusted = JSON.parse(await fsp.readFile(integrityFile, 'utf8')) } catch (error) { throw new LibraryError(`缺少或无法读取完整性清单 ${entry.id}：${error?.message ?? error}`, 'ZONGCAI_EN_LIBRARY_INTEGRITY_MISSING') }
    if (trusted.root !== entry.integrityRoot || trusted.root !== entry.storage.integrityRoot) throw new LibraryError(`能力库索引与完整性清单不一致 ${entry.id}`, 'ZONGCAI_EN_LIBRARY_INTEGRITY_MISMATCH')
    let actual
    try { actual = await this._hashTree(payloadDir) } catch (error) { if (error instanceof LibraryError) throw error; throw new LibraryError(`能力载荷缺失/不可读 ${entry.id}：${error?.message ?? error}`, 'ZONGCAI_EN_LIBRARY_PAYLOAD_MISSING') }
    if (actual.root !== trusted.root || actual.fileCount !== trusted.fileCount || actual.totalBytes !== trusted.totalBytes) throw new LibraryError(`能力载荷完整性验证失败 ${entry.id}：内容已被修改或损坏`, 'ZONGCAI_EN_LIBRARY_INTEGRITY_FAILED')
    return { dir, payloadDir, integrity: actual }
  }

  /** Inspect an object without changing it. Used by tests/admin status; throws on tamper. */
  async verifyEntry(id) {
    const index = await this._readIndex()
    const entry = index.entries.find(e => e.id === id)
    if (!entry) throw new LibraryError(`能力库无此条目 ${id}`, 'ZONGCAI_EN_LIBRARY_NOT_FOUND')
    return this._verifyOnDisk(entry)
  }

  _identity(candidate, installMode, installedPackages, commit, extra) {
    const repo = String(candidate.name ?? candidate.repo ?? '').trim()
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new LibraryError('仅可保存具有明确 GitHub 仓库名的开源能力', 'ZONGCAI_EN_LIBRARY_BAD_REPO')
    const wanted = String(candidate.installPackage ?? '').toLowerCase().replace(/[-_]+/g, '')
    const primary = installedPackages.find(p => String(p.name).toLowerCase().replace(/[-_]+/g, '') === wanted)
    const version = installMode === 'python-wheel' || installMode === 'npm-package'
      ? primary?.version ?? candidate.installVersion ?? 'resolved'
      : commit ?? candidate.installVersion ?? 'unversioned'
    if (!version || !/^[A-Za-z0-9_.+!@/-]{1,100}$/.test(String(version))) throw new LibraryError('无法为能力库对象确定安全的版本/提交标识', 'ZONGCAI_EN_LIBRARY_BAD_VERSION')
    const identity = `${repo.toLowerCase()}|${installMode}|${candidate.installPackage ?? ''}|${version}|${commit ?? ''}`
    const slug = repo.split('/').at(-1).toLowerCase().replace(/[^a-z0-9_.-]/g, '-').slice(0, 44).replace(/^-+|-+$/g, '') || 'package'
    const id = `${slug}-${sha256(identity).slice(0, 14)}`
    return { id, repo, version, commit: commit ?? null, identityHash: sha256(identity) }
  }

  /**
   * Copy a successfully installed/downloaded payload into an immutable object.
   * `sourcePaths` is one tree, or a list of {name,path} trees (skills).
   */
  async store({ candidate, application, installMode, sourcePath, sourcePaths, installedPackages = [], skills = [], extra = {} }) {
    if (!this.available) throw new LibraryError(`持久能力库不可用：${this.error}`, 'ZONGCAI_EN_LIBRARY_UNAVAILABLE')
    assertFreeOpenSourceLicense(candidate)
    const commit = candidate.commit ?? null
    if (!['python-wheel', 'npm-package', 'skill', 'source'].includes(installMode)) throw new LibraryError(`该安装方式不写入可复用载荷：${installMode}`, 'ZONGCAI_EN_LIBRARY_UNSUPPORTED_MODE')
    if (['skill', 'source'].includes(installMode) && !/^[0-9a-f]{40}$/.test(commit ?? '')) throw new LibraryError('技能/源码持久保存需要固定提交 SHA', 'ZONGCAI_EN_LIBRARY_UNPINNED')
    const identity = this._identity(candidate, installMode, installedPackages, commit, extra)
    const { id } = identity
    const stage = path.join(this.objectsDir, `.staging-${id}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)
    const stagePayload = path.join(stage, 'payload')
    try {
      await fsp.mkdir(stage, { recursive: true })
      if (Array.isArray(sourcePaths)) {
        await fsp.mkdir(stagePayload, { recursive: true })
        for (const item of sourcePaths) {
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.name)) throw new LibraryError(`不安全的技能名 ${item.name}`, 'ZONGCAI_EN_LIBRARY_BAD_SKILL')
          const target = path.join(stagePayload, 'skills', item.name)
          await fsp.mkdir(path.dirname(target), { recursive: true })
          await fsp.cp(item.path, target, { recursive: true, dereference: true, errorOnExist: true, force: false })
        }
      } else {
        if (typeof sourcePath !== 'string' || !sourcePath) throw new LibraryError('缺失安装载荷路径', 'ZONGCAI_EN_LIBRARY_NO_PAYLOAD')
        await fsp.cp(sourcePath, stagePayload, { recursive: true, dereference: true })
      }
      const integrity = await this._hashTree(stagePayload)
      if (!integrity.fileCount) throw new LibraryError('安装载荷为空，不写入持久能力库', 'ZONGCAI_EN_LIBRARY_EMPTY')
      await fsp.writeFile(path.join(stage, 'integrity.json'), JSON.stringify(integrity, null, 2) + '\n', 'utf8')
      return await this._exclusive(async () => {
        const index = await this._readIndex()
        const existing = index.entries.find(e => e.id === id)
        if (existing && ['ready', 'reference'].includes(existing.status)) {
          try {
            if (existing.status === 'ready') await this._verifyOnDisk(existing)
            await fsp.rm(stage, { recursive: true, force: true })
            return { saved: true, alreadyPresent: true, entry: existing, public: this._publicEntry(existing) }
          } catch { /* Existing copy damaged: replace below with fresh approved payload. */ }
        }
        const target = this.objectDir(id)
        await fsp.rm(target, { recursive: true, force: true })
        await fsp.rename(stage, target)
        const entry = {
          id, status: 'ready', repo: identity.repo, title: candidate.title ?? identity.repo,
          url: candidate.url ?? `https://github.com/${identity.repo}`,
          description: typeof candidate.description === 'string' ? candidate.description.slice(0, 1200) : null,
          license: candidate.license ?? null, freeOpenSource: true, stars: candidate.stars ?? null,
          commit: identity.commit, version: identity.version, installMode,
          installPackage: candidate.installPackage ?? null, installedPackages: installedPackages.slice(0, 120),
          detectedKinds: [...new Set([...(candidate.detectedKinds ?? []), application.need.kind, ...(installMode === 'skill' ? ['skill'] : [])])],
          skillPaths: candidate.skillPaths ?? [], skillPack: candidate.skillPack === true,
          skills: skills.map(s => ({ name: s.name, skillFile: s.skillFile ?? null })),
          searchQueries: [...new Set((application.need.search_queries ?? []).map(x => String(x).toLowerCase()))].slice(0, 12),
          categories: candidate.categories ?? [], approvedInApplication: application.id,
          savedAt: nowIso(), storage: { type: 'payload', relativePath: `objects/${id}/payload`, integrityRoot: integrity.root, fileCount: integrity.fileCount, totalBytes: integrity.totalBytes },
          integrityRoot: integrity.root, ...(extra.pythonExecutable ? { pythonExecutable: extra.pythonExecutable } : {}),
          ...(extra.packageSpec ? { packageSpec: extra.packageSpec } : {}), ...(extra.skillPack ? { skillPack: true } : {}),
        }
        index.entries = [...index.entries.filter(e => e.id !== id), entry]
        await this._writeIndex(index)
        return { saved: true, alreadyPresent: false, entry, public: this._publicEntry(entry) }
      })
    } catch (error) {
      await fsp.rm(stage, { recursive: true, force: true }).catch(() => {})
      throw error instanceof LibraryError ? error : new LibraryError(`存入持久能力库失败：${error?.message ?? error}`, 'ZONGCAI_EN_LIBRARY_STORE_FAILED')
    }
  }

  /** DSH plugins are managed globally by DSH; keep only a provenance record, not a duplicate payload. */
  async recordNative({ candidate, application, version, installMode = 'dsh_plugin' }) {
    if (!this.available) throw new LibraryError(`持久能力库不可用：${this.error}`, 'ZONGCAI_EN_LIBRARY_UNAVAILABLE')
    assertFreeOpenSourceLicense(candidate)
    const repo = String(candidate.name ?? candidate.repo ?? '').trim()
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new LibraryError('原生插件缺少 GitHub 仓库名，无法登记', 'ZONGCAI_EN_LIBRARY_BAD_REPO')
    const identity = this._identity(candidate, installMode, [], candidate.commit ?? null, {})
    return this._exclusive(async () => {
      const index = await this._readIndex()
      const existing = index.entries.find(e => e.id === identity.id)
      if (existing) return { saved: true, alreadyPresent: true, entry: existing, public: this._publicEntry(existing) }
      const entry = {
        id: identity.id, status: 'reference', repo, title: candidate.title ?? repo, url: candidate.url ?? `https://github.com/${repo}`,
        license: candidate.license ?? null, freeOpenSource: true, stars: candidate.stars ?? null, commit: identity.commit, version: version ?? identity.version,
        installMode, detectedKinds: [...new Set([...(candidate.detectedKinds ?? []), 'dsh_plugin'])], searchQueries: [...new Set((application.need.search_queries ?? []).map(x => String(x).toLowerCase()))].slice(0, 12),
        categories: candidate.categories ?? [], approvedInApplication: application.id, savedAt: nowIso(), storage: { type: 'native-manager', note: 'DSH原生插件全局安装，由DSH插件管理器持有，不在能力库存放重复副本' },
      }
      index.entries.push(entry)
      await this._writeIndex(index)
      return { saved: true, alreadyPresent: false, entry, public: this._publicEntry(entry) }
    })
  }

  _publicEntry(entry) {
    const dir = this.objectDir(entry.id)
    return { id: entry.id, repo: entry.repo, installMode: entry.installMode, version: entry.version, commit: entry.commit, license: entry.license, integrityRoot: entry.integrityRoot ?? null, fileCount: entry.storage?.fileCount ?? null, totalBytes: entry.storage?.totalBytes ?? null, panelDir: dir, payloadDir: entry.storage?.type === 'payload' ? path.join(dir, 'payload') : null, status: entry.status }
  }
  async entries() { return (await this._readIndex()).entries }

  /** Return intact entries relevant to a need, strongest lexical matches first. */
  async findMatches(need, { limit = 4 } = {}) {
    if (!this.available) return []
    let index
    try { index = await this._readIndex() } catch { return [] }
    const query = `${need.need ?? ''} ${need.why ?? ''} ${(need.search_queries ?? []).join(' ')}`.toLowerCase()
    const qt = new Set((query.match(/[a-z0-9][a-z0-9_.+-]{1,}/g) ?? []).filter(token => token.length >= 3 && !LIBRARY_STOPWORDS.has(token)))
    const cjk = query.match(/[\u3400-\u9fff]{2,}/g) ?? []
    const hits = []
    for (const entry of index.entries) {
      if (entry.status !== 'ready' || entry.storage?.type !== 'payload') continue
      if (!['python-wheel', 'npm-package', 'skill', 'source'].includes(entry.installMode)) continue
      if (entry.freeOpenSource !== true) continue
      const kindOk = entry.detectedKinds?.includes(need.kind) || (need.kind === 'model_api' && entry.detectedKinds?.includes('code_package'))
      if (!kindOk) continue
      const hay = `${entry.repo} ${entry.title ?? ''} ${entry.description ?? ''} ${(entry.searchQueries ?? []).join(' ')} ${(entry.categories ?? []).join(' ')} ${(entry.installedPackages ?? []).map(p => p.name).join(' ')}`.toLowerCase()
      let score = 0
      const reasons = []
      for (const token of qt) if (hay.includes(token)) score += 6
      for (const phrase of cjk) if (hay.includes(phrase)) score += 4
      // Exact generic capability query reuse is strongest; even partial overlap
      // can qualify when the stored kind is the same.
      if ((entry.searchQueries ?? []).length && entry.searchQueries.some(q => query.includes(q.toLowerCase()))) score += 16
      if (score <= 0) continue
      try { await this._verifyOnDisk(entry) } catch (error) { this.log(`跳过损坏的持久库条目 ${entry.id}：${error.message}`); continue }
      hits.push({ entry, score })
    }
    hits.sort((a, b) => b.score - a.score || String(b.entry.savedAt).localeCompare(String(a.entry.savedAt)))
    return hits.slice(0, limit).map(({ entry, score }) => ({
      id: `library:${entry.id}`, candidateId: 'C?', source: 'local_library', sourceLabel: '持久能力库（已验证，可直接复用）',
      name: entry.repo, title: entry.title ?? entry.repo, description: entry.description ?? '本地持久能力库中已保存并通过完整性校验的开源能力',
      url: entry.url ?? `https://github.com/${entry.repo}`, commit: entry.commit, version: entry.version, stars: entry.stars ?? 0,
      license: entry.license ?? '按原批准记录（复用时再核对）', archived: false, fork: false,
      detectedKinds: entry.detectedKinds ?? [], installMode: entry.installMode, installScope: 'persistent-library',
      ...(entry.installPackage ? { installPackage: entry.installPackage } : {}), ...(entry.installVersion ? { installVersion: entry.installVersion } : {}),
      skillFiles: entry.installMode === 'skill' ? (entry.skills ?? []).map(s => s.skillFile).filter(Boolean) : [],
      skillPaths: entry.skillPaths ?? [], skillPack: entry.skillPack === true, categories: entry.categories ?? [],
      libraryEntryId: entry.id, libraryVersion: entry.version, libraryMatch: { score, reasons: [`持久能力库已有同类型且相关的已批准能力（匹配分 ${score}）`, `已保存版本 ${entry.version}${entry.commit ? ` @ ${String(entry.commit).slice(0, 12)}` : ''}`, '复用前重新计算 SHA-256 校验，无新下载/安装'] },
      reasons: [`命中本地持久能力库：${entry.repo}（${entry.installMode}）`, '同类型且任务关键词相关', '校验通过后直接调用库内已保存内容'], caveats: ['复用自己的已保存能力仍须遵守原许可证与使用边界；不会绕过模型凭据、商业软件授权或真机安全审批'],
    }))
  }

  /** Reuse a verified stored payload in a later mission. Materializes only skills into that workspace. */
  async reuse(entryId, { workspace }) {
    return this._exclusive(async () => {
      const index = await this._readIndex()
      const entry = index.entries.find(e => e.id === entryId && e.status === 'ready')
      if (!entry) throw new LibraryError(`持久能力库没有可复用的 ${entryId}`, 'ZONGCAI_EN_LIBRARY_NOT_FOUND')
      const { payloadDir } = await this._verifyOnDisk(entry)
      const library = this._publicEntry(entry)
      const base = { reusedFromLibrary: true, library, installScope: 'persistent-library', libraryUsage: '直接从持久能力库验证后的路径使用；没有重新下载或执行安装器。' }
      if (entry.installMode === 'python-wheel') return { ...base, status: 'installed', installMode: 'python-wheel', packageSpec: entry.packageSpec ?? entry.installPackage, pythonExecutable: entry.pythonExecutable ?? null, installedPackages: entry.installedPackages ?? [], pythonPath: payloadDir, usageHint: `持久能力库复用：在Python中 sys.path.insert(0, ${JSON.stringify(payloadDir)}) 或设置 PYTHONPATH；无需重新pip安装。仍属第三方代码，首次使用请审阅/沙箱。` }
      if (entry.installMode === 'npm-package') {
        const runtimeRoot = payloadDir
        return { ...base, status: 'installed', installMode: 'npm-package', packageName: entry.installPackage, installedPackages: entry.installedPackages ?? [], runtimeRoot, nodeModulesPath: path.join(runtimeRoot, 'node_modules'), usageHint: `持久能力库复用：设置 NODE_PATH=${JSON.stringify(path.join(runtimeRoot, 'node_modules'))} 或在任务内导入；未重新执行npm安装。` }
      }
      if (entry.installMode === 'skill') {
        const skillsRoot = path.join(workspace, '.dsh', 'skills')
        await fsp.mkdir(skillsRoot, { recursive: true })
        const installedSkills = []
        for (const skill of entry.skills ?? []) {
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name)) continue
          const source = path.join(payloadDir, 'skills', skill.name)
          const target = path.join(skillsRoot, skill.name)
          const existed = fsSync.existsSync(target)
          if (!existed) await fsp.cp(source, target, { recursive: true, dereference: true, errorOnExist: true, force: false })
          installedSkills.push({ name: skill.name, description: entry.description ?? '', path: posix(path.relative(workspace, target)), skillFile: skill.skillFile ?? 'SKILL.md', reusedFromLibrary: true, alreadyPresent: existed })
        }
        if (!installedSkills.length) throw new LibraryError('持久能力库技能载荷中没有可复用技能名称', 'ZONGCAI_EN_LIBRARY_EMPTY')
        return { ...base, status: 'installed', installMode: 'skill', installedSkills, usageHint: '已从持久能力库校验后复用：无需重新下载；技能位于工作区 .dsh/skills，可用 skill 工具或按路径读取。' }
      }
      if (entry.installMode === 'source') return { ...base, status: 'downloaded', installMode: 'source', vendorPath: payloadDir, installHints: [`源码直接位于持久能力库 ${payloadDir}，无需重新下载。`, '如后续需要构建/安装依赖，仍须用户批准并遵守沙箱/许可证；库内没有自动执行任何安装脚本。'], usageHint: `直接读取持久能力库源码目录 ${payloadDir}。` }
      throw new LibraryError(`不支持的持久库复用方式 ${entry.installMode}`, 'ZONGCAI_EN_LIBRARY_UNSUPPORTED_MODE')
    })
  }
}
