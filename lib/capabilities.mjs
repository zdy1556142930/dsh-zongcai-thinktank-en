/**
 * Capability scouting for 总裁智囊团 v0.4.
 *
 * A role that lacks a software capability reports a structured need. This
 * module then AUTOMATICALLY searches:
 *   1. the bundled catalog of free/open-source projects from the research report,
 *   2. GitHub public repositories (REST search + pinned commit/tree metadata), and
 *   3. every user-configured DSH plugin market index.
 *
 * It only reads metadata during discovery. No repository code is executed and
 * no archive is downloaded until the task proposer explicitly approves a
 * concrete application. Search terms come from the role's generic
 * `search_queries` only, never the full mission text or credentials.
 */
import { promises as fsp } from 'node:fs'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { searchCatalog, catalogStats } from './catalog.mjs'
import { CapabilityLibrary } from './library.mjs'

export const CAPABILITY_KIND_LABELS = {
  code_package: '代码包',
  skill: '技能包（skill）',
  dsh_plugin: 'DSH 插件',
  model_api: '模型 API / 官方 SDK',
}

/** PyPI simple indexes first; mirrors are tried in order before any configured fallback. */
export const DEFAULT_PYPI_INDEXES = [
  'https://mirrors.tuna.tsinghua.edu.cn/pypi/web/simple',
  'https://mirrors.aliyun.com/pypi/simple',
  'https://mirrors.cloud.tencent.com/pypi/simple',
  'https://repo.huaweicloud.com/repository/pypi/simple',
  'https://mirrors.ustc.edu.cn/pypi/web/simple',
]

/** Sites the user asked to prefer; only simple indexes above are valid pip --index-url targets. */
export const PREFERRED_MIRROR_SITES = [
  ...DEFAULT_PYPI_INDEXES,
  'https://mirrors.ustc.edu.cn/',
  'https://mirror.sjtu.edu.cn/',
  'https://mirrors.nju.edu.cn/',
  'https://mirrors.bfsu.edu.cn/',
  'https://mirrors.zju.edu.cn/',
  'https://developer.aliyun.com/mirror/',
  'https://mirrors.huaweicloud.com/',
  'https://mirrors.tencent.com/',
]

export function normalizePypiIndexes(value) {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const cleaned = raw.map(item => String(item).trim()).filter(item => /^https:\/\/[^\s]+$/i.test(item)).map(item => item.replace(/\/+$/, '')).slice(0, 12)
  return cleaned.length ? [...new Set(cleaned)] : [...DEFAULT_PYPI_INDEXES]
}

function clearlyFreeLicense(candidate) {
  if (candidate?.freeOpenSource === false) return false
  if (candidate?.source === 'bundled_catalog') return true
  const license = String(candidate?.license ?? '').trim()
  return Boolean(license) && !/unknown|unclear|other|noassertion|未确认|未找到|非商业|noncommercial|proprietary|source.available|仅参考/i.test(license)
}

/** Policy used to skip human confirmation only for concrete, bounded install modes. */
export function autoApprovalPolicy(need, candidate) {
  if (!eligible(need, candidate)) return { auto: false, reason: '候选不满足该类型的安全执行条件' }
  if (need.kind === 'code_package' && candidate.source === 'bundled_catalog' && candidate.installMode === 'python-wheel' && clearlyFreeLicense(candidate)) {
    return { auto: true, policy: 'trusted_python_wheel', label: '受信镜像二进制wheel自动安装', reason: '内置免费开源目录的Python二进制wheel，仅安装到任务隔离目录，不构建sdist、不改系统Python' }
  }
  if (need.kind === 'skill' && candidate.installMode === 'skill' && ['bundled_catalog', 'github'].includes(candidate.source) && clearlyFreeLicense(candidate)) {
    return { auto: true, policy: 'trusted_github_skill', label: 'GitHub固定提交技能自动安装', reason: '许可清晰的GitHub SKILL.md技能包，固定提交下载后仅安装到当前工作区.dsh/skills' }
  }
  if (need.kind === 'code_package' && candidate.source === 'bundled_catalog' && candidate.installMode === 'source' && need.workflow_algorithm === true && clearlyFreeLicense(candidate)) {
    return { auto: true, policy: 'workflow_algorithm_source', label: '工作流算法免费源码自动下载', reason: '用户已明确要求任务前自动下载所选免费开源算法包；仅按固定提交下载解压到任务隔离 vendor，不执行构建、安装或启动脚本，并存入持久能力库供后续校验复用' }
  }
  return { auto: false, reason: '该类型仍需要人工批准（例如DSH插件、模型API、Node包、源码/manual或来源/许可不清晰）' }
}

const SEARCHABLE_KINDS = ['code_package', 'skill', 'dsh_plugin', 'model_api']
const MAX_TEXT_BYTES = 256 * 1024

function iso(value) {
  if (value === undefined || value === null) return null
  const d = typeof value === 'number' ? new Date(value) : new Date(String(value))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function localize(value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return ''
  return value['zh-CN'] ?? value.zh ?? value.en ?? Object.values(value).find(v => typeof v === 'string') ?? ''
}

function cleanText(value, max = 500) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

function sha256(buffer) { return crypto.createHash('sha256').update(buffer).digest('hex') }

function daysSince(isoTime, now) {
  if (!isoTime) return null
  const t = Date.parse(isoTime)
  if (!Number.isFinite(t)) return null
  return Math.max(0, (now.getTime() - t) / 86_400_000)
}

function parseGitHubRaw(item) {
  const full = String(item.full_name ?? '')
  const [owner, repo] = full.split('/')
  return {
    id: `github:${full.toLowerCase()}`,
    source: 'github',
    sourceLabel: 'GitHub',
    name: full,
    title: full,
    owner: owner ?? '',
    repo: repo ?? full,
    url: item.html_url ?? `https://github.com/${full}`,
    description: cleanText(item.description, 1200),
    stars: Number.isFinite(item.stargazers_count) ? item.stargazers_count : null,
    forks: Number.isFinite(item.forks_count) ? item.forks_count : null,
    openIssues: Number.isFinite(item.open_issues_count) ? item.open_issues_count : null,
    language: item.language ?? null,
    license: item.license?.spdx_id ?? null,
    updatedAt: iso(item.updated_at ?? item.pushed_at),
    archived: item.archived === true,
    fork: item.fork === true,
    topics: Array.isArray(item.topics) ? item.topics.slice(0, 12) : [],
    defaultBranch: item.default_branch || null,
    detectedKinds: [],
    reasons: [],
    caveats: [],
  }
}

function parseFrontmatter(text) {
  const m = String(text ?? '').match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!m) return {}
  const out = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (!kv) continue
    out[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}

/** Pure ranking used after both sources have returned candidates. */
export function evaluateCandidates(need, rawCandidates, now = new Date()) {
  const kind = need.kind
  const out = []
  for (const c of rawCandidates) {
    let score = 0
    const reasons = []
    const caveats = []
    if (c.source === 'local_library') {
      score = 150 + (c.libraryMatch?.score ?? 0)
      reasons.push(...(c.libraryMatch?.reasons ?? ['持久能力库已有相关能力']))
      caveats.push(...(c.caveats ?? ['第三方开源能力仍受其原许可证约束；复用不绕过安全/真实性边界']))
      out.push({ ...c, score: Math.round(score * 10) / 10, reasons, caveats })
      continue
    }
    if (c.source === 'bundled_catalog') {
      score += c.catalogMatch?.score ?? 0
      reasons.push(...(c.catalogMatch?.reasons ?? []))
      caveats.push(...(c.catalogMatch?.caveats ?? []))
      out.push({ ...c, score: Math.round(score * 10) / 10, reasons, caveats })
      continue
    }
    const kinds = c.detectedKinds ?? []
    const kindMatch = kinds.includes(kind)
    if (kindMatch) {
      score += 50
      reasons.push(`类型匹配：识别为${CAPABILITY_KIND_LABELS[kind]}`)
    } else if (kind === 'model_api' && kinds.includes('code_package')) {
      score += 20
      reasons.push('可能是模型官方 SDK/接入代码，仍需人工核对官方来源')
    } else if (kinds.length) {
      score += 5
      caveats.push(`识别为 ${kinds.map(k => CAPABILITY_KIND_LABELS[k] ?? k).join('、')}，不是所请求类型的直接替代`)
    } else {
      caveats.push('未能确认包类型，仅作为仓库线索')
    }

    if (c.source === 'dsh_plugin_market') {
      score += 25
      reasons.push('来自用户配置的 DSH 插件市场索引')
      if (c.compatibility?.compatible === true) {
        score += 15
        reasons.push('市场标注：与本机 DSH 版本兼容')
      } else if (c.compatibility?.compatible === false) {
        score -= 45
        caveats.push('市场标注：与本机 DSH 版本不兼容，不应直接安装')
      }
      if (c.installationStatus === 'installed' || c.installationStatus === 'provided') {
        score += 5
        reasons.push(c.installationStatus === 'provided' ? 'DSH 已提供该插件' : '本机已安装该插件')
      }
      caveats.push('插件索引条目未签名，索引声明不等于已审计的安全或质量保证')
    } else {
      if (c.stars !== null) {
        score += Math.min(18, Math.log10(c.stars + 1) * 6)
        reasons.push(`GitHub 星标约 ${c.stars}（只能作热度参考，不代表适配或安全）`)
      }
      if (c.license) {
        score += 4
        reasons.push(`清单/接口声明许可证：${c.license}`)
      } else {
        caveats.push('未确认许可证，使用和再分发前需核对')
      }
      if (c.archived) { score -= 30; caveats.push('仓库已归档，可能无人维护') }
      if (c.fork) { score -= 10; caveats.push('这是 fork 仓库，需追溯原始上游') }
      if (c.installableDsh) reasons.push('根 package.json 声明了 DSH bundle，可作为插件候选')
      if (c.skillFiles?.length) reasons.push(`检测到 ${c.skillFiles.length} 个 SKILL.md`)
    }
    const days = daysSince(c.updatedAt, now)
    if (days !== null) {
      if (days <= 180) { score += 8; reasons.push('近 180 天内更新') }
      else if (days <= 365) { score += 4; reasons.push('近一年内更新') }
      else if (days > 730) { score -= 4; caveats.push('超过两年未更新') }
    }
    if (kind === 'dsh_plugin' && c.source === 'github' && kinds.includes('dsh_plugin') && !c.installableDsh) {
      caveats.push('检测到插件线索但未能确认根目录可安装 bundle')
    }
    if (c.source === 'github' && !c.commit) caveats.push('未能取得固定提交 SHA，不能自动下载，只能人工核验')
    caveats.push('第三方软件：主机只做元数据检索，未执行代码、未审计安全性')
    out.push({ ...c, score: Math.round(score * 10) / 10, reasons, caveats })
  }
  out.sort((a, b) => b.score - a.score || (b.stars ?? -1) - (a.stars ?? -1) || String(a.id).localeCompare(String(b.id)))
  for (const [i, c] of out.entries()) c.candidateId = `C${i + 1}`
  return out
}

function eligible(need, c) {
  if (!c || c.archived) return false
  if (c.source === 'local_library') {
    return ['python-wheel', 'npm-package', 'skill', 'source'].includes(c.installMode)
      && c.freeOpenSource !== false && (c.detectedKinds ?? []).includes(need.kind) && Boolean(c.libraryEntryId)
  }
  if (c.source === 'bundled_catalog') {
    if (c.freeOpenSource === false || c.installMode === 'reference') return false
    const mode = c.installMode
    if (!['python-wheel', 'npm-package', 'skill', 'dsh_plugin', 'source', 'manual'].includes(mode)) return false
    if (mode === 'dsh_plugin') return /^[0-9a-f]{40}$/.test(c.commit ?? '') || (/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(c.installPackage ?? '') && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(c.installVersion ?? ''))
    if (['skill', 'source'].includes(mode)) return /^[0-9a-f]{40}$/.test(c.commit ?? '')
    return (c.detectedKinds ?? []).includes(need.kind)
  }
  if (!(c.detectedKinds ?? []).includes(need.kind)) {
    if (!(need.kind === 'model_api' && (c.detectedKinds ?? []).includes('code_package'))) return false
  }
  if (need.kind === 'dsh_plugin' && c.source === 'dsh_plugin_market') return c.compatibility?.compatible !== false
  if (need.kind === 'dsh_plugin') return c.installableDsh === true
  if (need.kind === 'skill') return Array.isArray(c.skillFiles) && c.skillFiles.length > 0 && Boolean(c.commit)
  if (need.kind === 'code_package') return Boolean(c.commit)
  if (need.kind === 'model_api') return Boolean(c.source === 'github' && c.detectedKinds?.includes('code_package'))
  return false
}

function actionDescription(kind, recommended) {
  if (!recommended) return ['未找到足够匹配的候选；不得自动下载。请人工提供可信来源，或拒绝本申请。']
  if (recommended.source === 'local_library') return [`直接从插件持久能力库复用已验证的 ${recommended.title ?? recommended.name}（版本 ${recommended.version ?? '已记录'}；不重新下载、不重新执行安装器）`, '复用前重新核对完整性、原许可证与适用范围；技能将从库内复制到本任务工作区技能目录，Python/Node/源码直接使用库内路径']
  if (recommended.source === 'bundled_catalog') {
    const mode = recommended.installMode
    if (mode === 'python-wheel') return [`优先从受信国内PyPI镜像（清华/阿里云/腾讯云/华为云/中科大等）自动安装${recommended.installVersion ? `固定版本 ${recommended.installVersion}` : '当前解析到的版本'}的二进制wheel及其二进制依赖到当前任务隔离目录 runtime/python（禁止源码sdist构建），镜像不可用自动回退下一个`, '记录实际安装版本与所用镜像；只供本任务专家通过隔离Python路径使用，不修改系统Python/全局环境；本类型已按预授权免逐次确认']
    if (mode === 'npm-package') return [`在任务隔离目录 runtime/node 执行 npm install --ignore-scripts 安装 ${recommended.installPackage}，不运行任何第三方安装/构建生命周期脚本`, '记录实际解析版本；只供本任务使用，不修改全局Node环境']
    if (mode === 'skill') return [`下载固定提交 ${String(recommended.commit).slice(0, 12)}… 的GitHub归档，仅将所选SKILL.md技能目录安装到当前工作区 .dsh/skills/（不覆盖已有同名技能）`, '许可清晰的GitHub技能包已按用户预授权自动执行并记来源/固定提交；不意味着运行过技能附带脚本；许可不明或安装失败仍保留人工门']
    if (mode === 'dsh_plugin') return recommended.installPackage && recommended.installVersion
      ? [`由DSH原生pluginManager安装目录记录的官方npm包固定版本 ${recommended.installPackage}@${recommended.installVersion}（先核对与当前DSH引擎兼容；不自动批准第三方构建脚本）`, '安装后需验证加载；如要求重启，由用户重启并确认后才算生效；模型API Key/付费额度不自动配置']
      : ['下载并安装固定提交的DSH插件到当前profile（由DSH原生pluginManager执行）', '安装后需验证加载；如要求重启，由用户重启并确认后才算生效']
    if (mode === 'source') return ['下载固定提交的GitHub源码归档到任务隔离vendor目录；不执行任何安装或构建脚本', '后续仅可由获授权专家在DSH沙箱内按官方说明验证使用']
    if (mode === 'manual') return [`按目录记录的官方仓库/README人工安装（${recommended.title}）；程序不会自动执行其构建或系统安装步骤`, '完成后由用户明确确认能力可用']
  }
  switch (kind) {
    case 'dsh_plugin':
      return ['下载并安装推荐的 DSH 插件到当前 profile（固定版本/提交，由 DSH 插件管理器执行）', '安装后验证加载状态；若 DSH 要求重启，用户重启并确认后才算生效']
    case 'skill':
      return ['下载推荐仓库的固定提交归档并在任务目录校验后，将检测到的 SKILL.md 技能目录安装到当前工作区的 .dsh/skills/', '许可清晰的GitHub技能包命中用户预授权策略时自动批准；许可不清或安装失败仍由用户决定']
    case 'code_package':
      return ['下载推荐仓库固定提交的源码归档并解压到本任务隔离目录 .zongcai-en/runs/<任务>/vendor/；不自动执行安装脚本或构建脚本']
    case 'model_api':
      return ['可下载/参考候选的 SDK 或接入代码到任务环境（是否执行由用户另行决定）', '由用户在本机 DSH 手工配置模型 API/适配器，完成后确认能力已可用']
    default:
      return []
  }
}

function riskFor(kind, candidate = null) {
  if (candidate?.source === 'local_library') return { level: 'medium', notes: ['复用限于本机总裁智囊团持久能力库中此前经批准成功保存的内容；每次复用先验证逐文件SHA-256', '仍属第三方开源代码/说明，原许可证、平台wheel、依赖、模型权重与安全边界不因本地保存而消失；不自动联网或执行新安装脚本'] }
  if (candidate?.source === 'bundled_catalog') {
    const mode = candidate.installMode
    if (mode === 'python-wheel' || mode === 'npm-package') return { level: 'medium', notes: ['Python仅从受信PyPI镜像/官方包源解析二进制wheel，pip --only-binary=:all: 禁止sdist构建；Node仅npm --ignore-scripts，禁止生命周期脚本', '安装到任务隔离目录，记录解析版本与实际镜像；仍属第三方代码，运行前应审阅并限制权限；模型/权重/数据不在wheel内'] }
    if (mode === 'manual') return { level: 'medium', notes: ['该目录项需人工安装；程序不会自动下载执行安装器', '核对官方来源、许可证、系统/硬件兼容性并备份后再安装；完成后由用户确认'] }
    if (mode === 'source') return { level: 'medium', notes: ['仅下载固定提交源码，不执行安装或构建脚本', '需由获授权专家在DSH沙箱内审阅并验证；许可证/硬件可能限制'] }
  }
  if (kind === 'dsh_plugin') return { level: 'high', notes: ['插件代码进入 DSH Host，可影响当前 profile 的会话；必须核对来源、许可证并批准', '自动安装不批准任何第三方构建脚本；如被挂起需人工决定'] }
  if (kind === 'model_api') return { level: 'high', notes: ['需要用户手工提供 API 密钥/授权；密钥不得进入对话或任务档案', '向外部模型发送任务数据前需自行确认数据政策与费用'] }
  if (kind === 'skill') return { level: 'medium', notes: ['技能说明会进入模型上下文，可能影响后续行为；安装前请审阅 SKILL.md 及其附带脚本/资源', '只安装到当前工作区，不覆盖已存在的同名技能'] }
  if (kind === 'code_package') return { level: 'medium', notes: ['源码可能含安装/构建脚本；本包只下载解压，不自动执行它们', '运行第三方代码必须遵守 DSH 沙箱权限；建议先审阅源码和许可证'] }
  return { level: 'unknown', notes: [] }
}

/** No-shell subprocess helper used by task-local package installation. */
function runChildProcess(command, args, { cwd, env, timeoutMs = 600000, signal } = {}) {
  return new Promise(resolve => {
    let done = false, stdout = '', stderr = ''
    const finish = (value) => { if (!done) { done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', abort); resolve(value) } }
    let child
    try { child = spawn(command, args, { cwd, env: { ...process.env, ...(env ?? {}) }, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }) }
    catch (error) { resolve({ code: null, stdout: '', stderr: '', spawnError: cleanText(error?.message ?? error, 800) }); return }
    const limit = (text, chunk) => (text + String(chunk)).slice(-160000)
    child.stdout?.on('data', d => { stdout = limit(stdout, d) })
    child.stderr?.on('data', d => { stderr = limit(stderr, d) })
    const timer = setTimeout(() => { try { child.kill() } catch {} finish({ code: null, stdout, stderr, spawnError: 'timeout', timedOut: true }) }, timeoutMs)
    const abort = () => { try { child.kill() } catch {} finish({ code: null, stdout, stderr, spawnError: 'aborted', aborted: true }) }
    if (signal?.aborted) abort()
    else signal?.addEventListener?.('abort', abort, { once: true })
    child.on('error', error => finish({ code: null, stdout, stderr, spawnError: cleanText(error?.message ?? error, 800) }))
    child.on('close', code => finish({ code, stdout, stderr }))
  })
}

export class CapabilityDiscovery {
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.fetchImpl = config.fetch ?? globalThis.fetch
    this.now = config.now ?? (() => new Date())
    this.sleep = config.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.githubToken = config.githubToken ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? null
    this.githubApiBase = (config.githubApiBase ?? 'https://api.github.com').replace(/\/$/, '')
    this.githubRawBase = (config.githubRawBase ?? 'https://raw.githubusercontent.com').replace(/\/$/, '')
    this.codeloadBase = (config.codeloadBase ?? 'https://codeload.github.com').replace(/\/$/, '')
    this.minGithubSearchIntervalMs = config.minGithubSearchIntervalMs ?? (this.githubToken ? 2200 : 6500)
    this.githubSearchPerQuery = config.githubSearchPerQuery ?? 5
    this.maxGithubCandidates = config.maxGithubCandidates ?? 6
    this.requestTimeoutMs = config.requestTimeoutMs ?? 15000
    this.maxArchiveBytes = config.maxArchiveBytes ?? 25 * 1024 * 1024
    this.maxExtractedBytes = config.maxExtractedBytes ?? 80 * 1024 * 1024
    this.maxExtractFiles = config.maxExtractFiles ?? 4000
    this.catalogEnabled = config.catalog !== false
    this.maxCatalogCandidates = config.maxCatalogCandidates ?? 4
    this.catalogMatchThreshold = config.catalogMatchThreshold ?? 60
    this.pythonExecutable = config.pythonExecutable ?? process.env.ZONGCAI_EN_PYTHON ?? process.env.DSH_PYTHON ?? null
    this.npmExecutable = config.npmExecutable ?? process.env.ZONGCAI_EN_NPM ?? null
    this.commandRunner = config.commandRunner ?? runChildProcess
    this.packageInstallTimeoutMs = config.packageInstallTimeoutMs ?? 10 * 60 * 1000
    this.pypiIndexes = normalizePypiIndexes(config.pypiIndexUrls ?? process.env.ZONGCAI_EN_PYPI_INDEXES)
    this.pypiAttemptTimeoutMs = config.pypiAttemptTimeoutMs ?? 3 * 60 * 1000
    this.cache = new Map()
    this.lastGithubSearchAt = 0
    this.log = config.log ?? (() => {})
    this.library = config.library === false ? null : config.library ?? (config.libraryDir ? new CapabilityLibrary({ root: config.libraryDir, log: message => this.log(message) }) : null)
  }

  libraryInfo() { return this.library?.info?.() ?? { enabled: false, available: false } }

  /** Reuse a locally saved, integrity-checked capability without network download. */
  async reuseFromLibrary(candidate, { workspace }) {
    if (!this.library || candidate?.source !== 'local_library' || !candidate.libraryEntryId) throw new Error('候选不是持久能力库的可复用条目')
    return this.library.reuse(candidate.libraryEntryId, { workspace })
  }

  catalogInfo() {
    return this.catalogEnabled ? catalogStats() : null
  }

  /** Offline, local-only catalog ranking. `contextText` is never sent out. */
  catalogCandidates(need, contextText = '', { limit = this.maxCatalogCandidates } = {}) {
    if (!this.catalogEnabled) return { status: 'disabled', offline: true, matchedCategories: [], taskCategories: [], candidates: [] }
    try { return searchCatalog(need, contextText, { limit }) }
    catch (error) { return { status: 'error', reason: cleanText(error?.message ?? error, 400), offline: true, matchedCategories: [], taskCategories: [], candidates: [] } }
  }

  async hydrateCatalogCandidates(catalog, signal) {
    for (const c of catalog.candidates ?? []) {
      if (!['skill', 'source'].includes(c.installMode) && !(c.installMode === 'dsh_plugin' && !c.installPackage)) continue
      if (/^[0-9a-f]{40}$/.test(c.commit ?? '')) continue
      try {
        const commit = await this.resolveCommit({ full_name: c.name, default_branch: c.defaultBranch || 'main' }, signal)
        if (commit) c.commit = commit
        else c.catalogMatch.caveats.push('未能解析固定提交，不能自动下载；请手工处理或拒绝')
      } catch (error) {
        c.catalogMatch.caveats.push(`固定提交解析失败：${cleanText(error?.message ?? error, 240)}`)
      }
    }
    return catalog
  }

  headers(extra = {}) {
    return {
      'user-agent': 'zongcai-thinktank-en/0.4 capability-scout',
      'accept': 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(this.githubToken ? { authorization: `Bearer ${this.githubToken}` } : {}),
      ...extra,
    }
  }

  async httpFetch(url, { signal, headers, maxBytes = 5 * 1024 * 1024, timeoutMs = this.requestTimeoutMs } = {}) {
    if (typeof this.fetchImpl !== 'function') throw new Error('当前 Node 运行环境没有 fetch，无法自动检索')
    const timeout = AbortSignal.timeout(timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    const res = await this.fetchImpl(url, { signal: combined, headers: { 'user-agent': 'zongcai-thinktank-en/0.4', ...headers }, redirect: 'follow' })
    if (!res.ok) {
      let detail = ''
      try { detail = cleanText(await res.text(), 500) } catch {}
      const err = new Error(`HTTP ${res.status}${detail ? `：${detail}` : ''}`)
      err.status = res.status
      if (res.status === 429 || (res.status === 403 && (/rate limit/i.test(detail) || res.headers?.get?.('x-ratelimit-remaining') === '0'))) err.code = 'GITHUB_RATE_LIMITED'
      throw err
    }
    const len = Number(res.headers?.get?.('content-length') ?? NaN)
    if (Number.isFinite(len) && len > maxBytes) throw new Error(`响应过大（${len} > ${maxBytes} 字节）`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > maxBytes) throw new Error(`响应超过上限 ${maxBytes} 字节`)
    return buf
  }

  async fetchJson(url, { signal, headers, maxBytes = 4 * 1024 * 1024 } = {}) {
    const buf = await this.httpFetch(url, { signal, headers, maxBytes })
    try { return JSON.parse(buf.toString('utf8')) } catch { throw new Error('上游返回了非 JSON 内容') }
  }

  async fetchText(url, { signal, headers, maxBytes = MAX_TEXT_BYTES } = {}) {
    const buf = await this.httpFetch(url, { signal, headers, maxBytes })
    return buf.toString('utf8')
  }

  async searchGithub(query, signal) {
    const cacheKey = query.toLowerCase()
    const cached = this.cache.get(cacheKey)
    if (cached && this.now().getTime() - cached.at < 10 * 60 * 1000) return cached.value
    const wait = this.lastGithubSearchAt + this.minGithubSearchIntervalMs - this.now().getTime()
    if (wait > 0) await this.sleep(wait)
    this.lastGithubSearchAt = this.now().getTime()
    const url = `${this.githubApiBase}/search/repositories?q=${encodeURIComponent(query)}&per_page=${this.githubSearchPerQuery}&page=1`
    const json = await this.fetchJson(url, { signal, headers: this.headers() })
    const value = Array.isArray(json.items) ? json.items : []
    this.cache.set(cacheKey, { at: this.now().getTime(), value })
    return value
  }

  async resolveCommit(raw, signal) {
    const full = raw.full_name
    const ref = raw.default_branch || 'main'
    try {
      const data = await this.fetchJson(`${this.githubApiBase}/repos/${full}/commits/${encodeURIComponent(ref)}`, { signal, headers: this.headers() })
      if (typeof data.sha === 'string' && /^[0-9a-f]{40}$/.test(data.sha)) return data.sha
    } catch {}
    return null
  }

  async repoTree(raw, commit, signal) {
    const full = raw.full_name
    const rev = commit || raw.default_branch || 'main'
    try {
      const data = await this.fetchJson(`${this.githubApiBase}/repos/${full}/git/trees/${encodeURIComponent(rev)}?recursive=1`, { signal, headers: this.headers(), maxBytes: 8 * 1024 * 1024 })
      if (Array.isArray(data.tree)) return data.tree.filter(x => x && typeof x.path === 'string').map(x => ({ path: x.path, type: x.type, size: x.size ?? 0 }))
    } catch {}
    return []
  }

  async rawText(full, ref, relativePath, signal) {
    const encoded = relativePath.split('/').map(encodeURIComponent).join('/')
    return this.fetchText(`${this.githubRawBase}/${full}/${encodeURIComponent(ref)}/${encoded}`, { signal })
  }

  async enrichGithub(raw, signal) {
    const c = parseGitHubRaw(raw)
    const commit = await this.resolveCommit(raw, signal)
    c.commit = commit
    const tree = await this.repoTree(raw, commit, signal)
    const files = tree.filter(x => x.type === 'blob').map(x => x.path)
    c.treeTruncated = tree.length >= 100000
    const skillFiles = files.filter(f => /(^|\/)SKILL\.md$/i.test(f)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, 8)
    c.skillFiles = skillFiles
    const rootPackage = files.includes('package.json') ? 'package.json' : null
    if (rootPackage) {
      try {
        const txt = await this.rawText(c.name, commit || c.defaultBranch || 'main', rootPackage, signal)
        if (Buffer.byteLength(txt) <= MAX_TEXT_BYTES) {
          const pkg = JSON.parse(txt)
          c.packageManifest = { name: cleanText(pkg.name, 180), version: cleanText(pkg.version, 80), description: cleanText(pkg.description, 500), license: typeof pkg.license === 'string' ? pkg.license : null }
          if (pkg.dsh?.bundle) c.installableDsh = true
          if (!c.license && typeof pkg.license === 'string') c.license = pkg.license
        }
      } catch {}
    }
    const pyManifests = ['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt'].filter(f => files.includes(f))
    c.manifestFiles = [...(rootPackage ? ['package.json'] : []), ...pyManifests]
    c.ecosystems = [...(rootPackage ? ['node'] : []), ...((pyManifests.length) ? ['python'] : [])]
    if (skillFiles.length) {
      c.skillEntries = []
      for (const sf of skillFiles.slice(0, 5)) {
        let front = {}
        try { front = parseFrontmatter(await this.rawText(c.name, commit || c.defaultBranch || 'main', sf, signal)) } catch {}
        c.skillEntries.push({ path: sf, name: cleanText(front.name, 80), description: cleanText(front.description, 500) })
      }
      if (!c.description && c.skillEntries.some(s => s.description)) c.description = c.skillEntries.find(s => s.description).description
    }
    const detected = new Set()
    if (skillFiles.length) detected.add('skill')
    if (c.installableDsh) detected.add('dsh_plugin')
    const codeFiles = files.filter(f => /\.(py|js|mjs|cjs|ts|tsx|jsx|go|rs|java|kt|rb|php|c|cc|cpp|h|cs|sh|ps1)$/i.test(f)).length
    if (rootPackage || pyManifests.length || codeFiles > 0) detected.add('code_package')
    c.detectedKinds = [...detected]
    c.updatedAt = c.updatedAt || iso(raw.pushed_at)
    return c
  }

  async searchGithubQueries(queries, signal) {
    const attempts = []
    const rawByFull = new Map()
    let anyOk = false
    for (const query of queries) {
      try {
        const items = await this.searchGithub(query, signal)
        attempts.push({ query, ok: true, count: items.length })
        anyOk = true
        for (const item of items) {
          if (item?.full_name && !rawByFull.has(item.full_name)) rawByFull.set(item.full_name, item)
        }
      } catch (error) {
        attempts.push({ query, ok: false, error: cleanText(error?.message ?? error, 400), ...(error?.code ? { code: error.code } : {}) })
      }
    }
    const selected = [...rawByFull.values()].slice(0, this.maxGithubCandidates)
    const candidates = []
    for (const raw of selected) {
      try { candidates.push(await this.enrichGithub(raw, signal)) }
      catch (error) { const c = parseGitHubRaw(raw); c.classificationError = cleanText(error?.message ?? error, 300); c.caveats = [`仓库元数据读取失败：${c.classificationError}`]; candidates.push(c) }
    }
    return {
      status: anyOk ? (attempts.some(a => !a.ok) ? 'partial' : 'ok') : (attempts.length ? 'error' : 'no_queries'),
      attempts,
      candidates,
      auth: this.githubToken ? 'token-present' : 'anonymous',
    }
  }

  async searchPluginMarket(queries, signal) {
    const market = this.ctx.get?.('pluginMarket')
    if (!market) return { status: 'unavailable', reason: 'DSH 插件市场服务未启用（pluginMarket 未挂载）。启用插件市场 bundle 并配置索引后，本步骤会自动查询。', attempts: [], candidates: [], indexes: [] }
    let indexes
    try { indexes = await market.listIndexes() } catch (error) { return { status: 'error', reason: cleanText(error?.message ?? error, 400), attempts: [], candidates: [], indexes: [] } }
    if (!Array.isArray(indexes) || indexes.length === 0) return { status: 'not_configured', reason: 'DSH 插件市场已启用，但尚未配置任何索引。请用户在 DSH 插件市场设置中添加索引 URL。', attempts: [], candidates: [], indexes: [] }
    const candidates = []
    const attempts = []
    const usedQueries = queries.slice(0, 2)
    let okCount = 0
    for (const summary of indexes.slice(0, 6)) {
      for (const query of usedQueries) {
        try {
          const result = await market.search(summary.url, { text: query, sort: { kind: 'relevance' }, offset: 0, limit: 5 })
          okCount += 1
          const entries = Array.isArray(result?.entries) ? result.entries : []
          attempts.push({ index: summary.url, query, ok: true, count: entries.length })
          for (const entry of entries) {
            if (!entry || typeof entry.name !== 'string') continue
            const versionName = entry.defaultVersion || entry.versions?.[0]?.version || null
            const ver = (entry.versions ?? []).find(v => v.version === versionName) ?? null
            candidates.push({
              id: `dsh-plugin-market:${summary.url}:${entry.name}`.toLowerCase(),
              source: 'dsh_plugin_market',
              sourceLabel: 'DSH 插件市场',
              indexUrl: summary.url,
              indexTitle: localize(result.title ?? summary.title) || summary.url,
              name: entry.name,
              title: localize(entry.title) || entry.name,
              description: cleanText(localize(entry.description), 1200),
              author: cleanText(entry.author, 160) || null,
              repository: entry.repository?.url ?? null,
              homepage: entry.homepage ?? null,
              version: versionName,
              installSpec: ver?.install?.spec ?? null,
              registry: ver?.install?.registry ?? null,
              compatibility: ver?.compatibility ?? null,
              installationStatus: entry.installation?.status ?? 'unknown',
              installedVersion: entry.installation?.installedVersion ?? null,
              updatedAt: iso(ver?.publishTimestamp ?? entry.updatedAt ?? null) ?? null,
              detectedKinds: ['dsh_plugin'],
            })
          }
        } catch (error) {
          attempts.push({ index: summary.url, query, ok: false, error: cleanText(error?.message ?? error, 400) })
        }
      }
    }
    const status = okCount === 0 ? 'error' : attempts.some(a => !a.ok) ? 'partial' : 'ok'
    return { status, indexes: indexes.map(x => ({ url: x.url, title: localize(x.title) || x.title || x.url, description: localize(x.description) || x.description || '', ...(x.error ? { error: cleanText(x.error, 300) } : {}) })), attempts, candidates }
  }

  /** One gap → bundled catalog first; only fall back to GitHub + configured market when no confident catalog match exists. */
  async discover(need, { signal, contextText = '' } = {}) {
    const queries = need.search_queries.slice(0, 3)
    let local = []
    let libraryStatus = this.library ? 'ok' : 'disabled'
    if (this.library) {
      try { local = await this.library.findMatches(need) } catch (error) { libraryStatus = 'error'; this.log(`持久能力库检索失败：${error?.message ?? error}`) }
    }
    const localHit = local.length > 0
    const catalog = localHit
      ? { status: 'skipped_local_library_match', candidates: [], matchedCategories: [], taskCategories: [], reason: '持久能力库已有完整且与当前需求匹配的已批准能力，先直接复用。' }
      : await this.hydrateCatalogCandidates(this.catalogCandidates(need, contextText, { limit: this.maxCatalogCandidates }), signal)
    const catalogHit = catalog.candidates?.some(c => eligible(need, c) && (c.catalogMatch?.score ?? 0) >= this.catalogMatchThreshold) ?? false
    const skipSearch = localHit || catalogHit
    const skipStatus = localHit ? 'skipped_local_library_match' : 'skipped_catalog_match'
    const github = skipSearch ? { status: skipStatus, attempts: [], candidates: [], auth: 'not_queried' } : await this.searchGithubQueries(queries, signal)
    const market = skipSearch ? { status: skipStatus, attempts: [], candidates: [], indexes: [], reason: localHit ? '持久能力库已有验证通过的同类本地能力，优先复用，无需外查。' : '内置免费开源目录已有符合任务类型/需求且可执行的候选，未外查插件市场。' } : await this.searchPluginMarket(queries, signal)
    // Market entries are already typed as DSH plugins. For non-plugin needs they
    // still appear as lower-ranked leads, but can never be auto-installed as skills.
    const raw = [...local, ...catalog.candidates, ...github.candidates, ...market.candidates]
    // Deduplicate by response id while preserving source provenance.
    const seen = new Set()
    const repoSeen = new Set()
    const deduped = raw.filter(c => {
      if (seen.has(c.id)) return false
      seen.add(c.id)
      if (c.source === 'bundled_catalog' || c.source === 'github' || c.source === 'local_library') {
        const key = String(c.name).toLowerCase()
        if (repoSeen.has(key)) return false
        repoSeen.add(key)
      }
      return true
    })
    const ranked = evaluateCandidates(need, deduped, this.now())
    const recommended = ranked.find(c => eligible(need, c)) ?? null
    let suggestion
    const autoPolicy = recommended ? autoApprovalPolicy(need, recommended) : { auto: false }
    if (recommended) suggestion = recommended.source === 'local_library'
      ? `已命中本地持久能力库 ${recommended.candidateId}「${recommended.title || recommended.name}」（${recommended.installMode}，版本 ${recommended.version}）：完整性校验通过后直接复用已保存的开源能力，无需重新下载/安装；仍遵守原许可证与安全边界。`
      : `建议优先评估 ${recommended.candidateId}「${recommended.title || recommended.name}」${recommended.source === 'bundled_catalog' ? '（来自内置免费开源能力目录）' : ''}：${recommended.reasons.slice(0, 4).join('；')}。${autoPolicy.auto ? `该候选命中用户预先授权的免确认策略（${autoPolicy.label}），主机将在任务隔离范围自动批准并执行，仍保留来源/许可/版本校验与安全边界。` : '该候选未命中免确认策略，下载/安装须由用户批准。'}`
    else if (ranked.length) suggestion = '找到了一些相关仓库/插件，但没有足够符合所需类型、固定提交或兼容性要求的候选；不建议自动下载，请人工审阅或拒绝。'
    else suggestion = '本次自动检索没有找到可用候选；可能是网络受限、检索词过窄，或 GitHub/插件市场未配置。请人工提供来源或拒绝。'
    return {
      searchedAt: this.now().toISOString(),
      queries,
      library: { status: libraryStatus, available: Boolean(this.library?.available), path: this.library?.root ?? null, candidateCount: local.length, matched: localHit, reusePreferred: localHit },
      catalog: { status: catalog.status, offline: true, candidateCount: catalog.candidates?.length ?? 0, matchedCategories: catalog.matchedCategories ?? [], taskCategories: catalog.taskCategories ?? [], matched: catalogHit, fallbackTriggered: !catalogHit, threshold: this.catalogMatchThreshold, ...(catalog.reason ? { reason: catalog.reason } : {}) },
      github: { status: github.status, attempts: github.attempts, candidateCount: github.candidates.length, auth: github.auth },
      pluginMarket: { status: market.status, ...(market.reason ? { reason: market.reason } : {}), indexes: market.indexes ?? [], attempts: market.attempts, candidateCount: market.candidates?.length ?? 0 },
      suggestion,
      recommendedCandidateId: recommended?.candidateId ?? null,
      candidates: ranked,
      requestedActions: actionDescription(need.kind, recommended),
      risk: riskFor(need.kind, recommended),
    }
  }

  /** Download a GitHub archive for a pinned commit and safely extract it to destDir. */
  async downloadGithubArchive(candidate, destDir, { signal } = {}) {
    if (!['github', 'bundled_catalog'].includes(candidate.source)) throw new Error('只有 GitHub 或内置目录候选可通过此函数下载归档')
    if (!/^[0-9a-f]{40}$/.test(candidate.commit ?? '')) throw new Error('候选缺少固定提交 SHA，拒绝下载会漂移的分支')
    const full = candidate.name
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(full)) throw new Error('无效 GitHub 仓库名')
    const url = `${this.codeloadBase}/${full}/tar.gz/${candidate.commit}`
    const archive = await this.httpFetch(url, { signal, maxBytes: this.maxArchiveBytes, timeoutMs: 30000 })
    const digest = sha256(archive)
    await fsp.mkdir(destDir, { recursive: true })
    const archivePath = path.join(destDir, 'archive.tar.gz')
    await fsp.writeFile(archivePath, archive)
    const extractRoot = path.join(destDir, 'source')
    // Clean only our own previously extracted staging directory for this app.
    await fsp.rm(extractRoot, { recursive: true, force: true })
    await fsp.mkdir(extractRoot, { recursive: true })
    const count = extractTarGz(archive, extractRoot, { maxExtractedBytes: this.maxExtractedBytes, maxFiles: this.maxExtractFiles, stripFirstComponent: true })
    return { archivePath, extractRoot, archiveBytes: archive.length, archiveSha256: digest, extractedFiles: count, commit: candidate.commit, url }
  }

  /**
   * Execute only the action explicitly approved for one concrete candidate.
   * Returns a structured status patch; never called without user approval.
   */
  async executeApproved(workspace, state, application, candidate, { signal } = {}) {
    const kind = application.need.kind
    const appDir = path.join(state.run_dir, 'capabilities', application.id)
    let result
    if (candidate?.source === 'local_library') {
      try { result = await this.reuseFromLibrary(candidate, { workspace }) } catch (error) { return { status: 'execution_failed', error: `持久能力库复用失败：${cleanText(error?.message ?? error, 900)}`, code: error?.code ?? 'ZONGCAI_EN_LIBRARY_REUSE_FAILED', requestedSteps: ['运行 zongcai_en_status 查看能力库状态；损坏/缺失对象不会被自动使用', '可拒绝该本地候选，或重新由用户批准从上游下载安装'] } }
    } else if (candidate.installMode === 'manual') result = this.manualCatalogInstall(candidate)
    else if (kind === 'dsh_plugin') result = await this.installDshPlugin(application, candidate)
    else if (kind === 'skill') result = await this.installSkillFromGithub(workspace, state, application, candidate, appDir)
    else if (kind === 'code_package') {
      if (candidate.installMode === 'python-wheel') result = await this.installTaskLocalPython(workspace, state, application, candidate, appDir, signal)
      else if (candidate.installMode === 'npm-package') result = await this.installTaskLocalNode(workspace, state, application, candidate, appDir, signal)
      else if (candidate.installMode === 'manual') result = this.manualCatalogInstall(candidate)
      else result = await this.vendorGithubSource(workspace, state, application, candidate, appDir)
    } else if (kind === 'model_api') result = { status: 'awaiting_manual_install', detail: '模型 API 凭据必须由用户在 DSH 设置中人工接入。若候选是 SDK/接入代码，可按需下载审阅；主机不会自动接管密钥或调用未授权模型。', requestedSteps: ['在 DSH 中配置供应商 API/适配器后，验证 zongcai_en_routes 出现目标模型', '完成后由用户明确确认已安装/已接入'] }
    else result = { status: 'execution_failed', error: `未实现的审批执行类型：${kind}` }
    if (this.library && candidate?.source !== 'local_library' && ['installed', 'downloaded', 'installed_restart_required'].includes(result.status)) {
      try { result.library = await this.persistInstalled(workspace, state, application, candidate, result) }
      catch (error) { result.library = { saved: false, available: this.library.available, path: this.library.root, error: cleanText(error?.message ?? error, 900) }; this.log(`安装成功但持久能力库保存失败：${error?.message ?? error}`) }
    } else if (candidate?.source === 'local_library' && result.library) {
      // Reuse already carries the public library descriptor.
    }
    return result
  }

  /** Persist only an actually successful approved download/install; library errors never fake install failure. */
  async persistInstalled(workspace, state, application, candidate, result) {
    const mode = result.installMode ?? candidate.installMode ?? (application.need.kind === 'skill' ? 'skill' : application.need.kind === 'dsh_plugin' ? 'dsh_plugin' : undefined)
    let saved
    if (mode === 'python-wheel') {
      saved = await this.library.store({ candidate, application, installMode: mode, sourcePath: path.resolve(workspace, result.pythonPath), installedPackages: result.installedPackages ?? [], extra: { pythonExecutable: result.pythonExecutable, packageSpec: result.packageSpec } })
    } else if (mode === 'npm-package') {
      saved = await this.library.store({ candidate, application, installMode: mode, sourcePath: path.resolve(workspace, result.runtimeRoot), installedPackages: result.installedPackages ?? [], extra: { packageSpec: result.packageName } })
    } else if (mode === 'skill') {
      const sourcePaths = (result.installedSkills ?? []).map(s => ({ name: s.name, path: path.resolve(workspace, s.path) }))
      saved = await this.library.store({ candidate, application, installMode: mode, sourcePaths, skills: result.installedSkills ?? [], extra: { skillPack: candidate.skillPack === true } })
    } else if (mode === 'source') {
      saved = await this.library.store({ candidate, application, installMode: mode, sourcePath: path.resolve(workspace, result.vendorPath) })
    } else if (mode === 'dsh_plugin') {
      saved = await this.library.recordNative({ candidate, application, version: result.version ?? result.dshResult?.version ?? null })
    } else throw new Error(`安装方式 ${mode} 不可持久保存`)
    if (!saved.saved) throw new Error('能力库未确认保存')
    return { saved: true, alreadyPresent: saved.alreadyPresent === true, ...saved.public, scope: 'persistent-library', reusableInFutureTasks: saved.public.status === 'ready' }
  }

  manualCatalogInstall(candidate) {
    return {
      status: 'awaiting_manual_install',
      detail: `内置目录将 ${candidate.title} 标记为需人工安装：${candidate.installReason ?? '请按官方仓库说明安装。'} 程序没有自动执行安装器。`,
      catalogId: candidate.catalogId ?? null, sourceUrl: candidate.url ?? null, installMode: 'manual',
      requestedSteps: [`打开官方仓库 ${candidate.url}，阅读当前版本的安装/许可/硬件要求`, '由用户在获授权的环境中完成安装并验证可用（不要盲跑未知脚本）', '完成后由用户明确告知主持人，再调用 confirm_installed'],
    }
  }

  async findCommand(kind, signal) {
    const opts = []
    if (kind === 'python') {
      if (this.pythonExecutable) opts.push({ cmd: this.pythonExecutable, prefix: [], label: this.pythonExecutable })
      else {
        opts.push({ cmd: 'python', prefix: [], label: 'python' }, { cmd: 'python3', prefix: [], label: 'python3' })
        if (process.platform === 'win32') opts.push({ cmd: 'py', prefix: ['-3'], label: 'py -3' })
      }
    } else if (kind === 'npm') {
      if (this.npmExecutable) opts.push({ cmd: this.npmExecutable, prefix: [], label: this.npmExecutable })
      else opts.push({ cmd: process.platform === 'win32' ? 'npm.cmd' : 'npm', prefix: [], label: process.platform === 'win32' ? 'npm.cmd' : 'npm' })
    }
    for (const item of opts) {
      const r = await this.commandRunner(item.cmd, [...item.prefix, '--version'], { cwd: process.cwd(), timeoutMs: 10000, signal })
      if (r && r.code === 0) return item
    }
    return null
  }

  /** Install only binary wheels into a task-local target. Never build sdists or run setup hooks. */
  async installTaskLocalPython(workspace, state, application, candidate, appDir, signal) {
    const pkg = String(candidate.installPackage ?? '').trim()
    if (!/^[A-Za-z0-9_.+\-\[\],<>=!~]+$/.test(pkg)) return { status: 'execution_failed', error: '目录中的Python包标识不合法，拒绝执行' }
    if (candidate.installVersion && !/^[A-Za-z0-9_.+!-]+$/.test(candidate.installVersion)) return { status: 'execution_failed', error: '目录中的Python版本标识不合法，拒绝执行' }
    const spec = `${pkg}${candidate.installVersion ? `==${candidate.installVersion}` : ''}`
    const python = await this.findCommand('python', signal)
    if (!python) return { status: 'awaiting_manual_install', detail: `本机未找到可用Python（可在DSH主机配置 ZONGCAI_EN_PYTHON 指向项目/隔离的Python）。请按官方安装说明在虚拟环境安装 ${pkg}。`, requestedSteps: [`手工创建任务隔离venv并安装 ${spec}`, '确认所需依赖/模型可用后向主持人确认'], installMode: 'python-wheel', packageSpec: spec }
    const target = path.join(state.run_dir, 'runtime', 'python', 'site-packages')
    await fsp.mkdir(target, { recursive: true })
    await fsp.mkdir(appDir, { recursive: true })
    const reportPath = path.join(appDir, 'pip-install-report.json')
    const baseArgs = [...python.prefix, '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--no-cache-dir', '--only-binary=:all:', '--target', target, '--report', reportPath]
    const attempts = []
    let cmd
    let indexUrl
    for (const index of this.pypiIndexes) {
      try { await fsp.rm(reportPath, { force: true }) } catch { /* first attempt has no report */ }
      let current
      try {
        current = await this.commandRunner(python.cmd, [...baseArgs, '--retries', '1', '--index-url', index, '--timeout', '25', spec], {
          cwd: state.run_dir,
          env: { PIP_DISABLE_PIP_VERSION_CHECK: '1', PIP_NO_INPUT: '1' },
          timeoutMs: Math.min(this.packageInstallTimeoutMs, this.pypiAttemptTimeoutMs),
          signal,
        })
      } catch (error) {
        attempts.push({ index_url: index, ok: false, error: cleanText(error?.message ?? error, 500) })
        continue
      }
      cmd = current
      if (current?.code === 0) {
        attempts.push({ index_url: index, ok: true })
        indexUrl = index
        break
      }
      const msg = cleanText(current?.stderr || current?.stdout || current?.spawnError || '未知错误', 1600)
      attempts.push({ index_url: index, ok: false, code: current?.code ?? null, error: msg, ...(current?.timedOut ? { timed_out: true } : {}) })
      if (current?.aborted || signal?.aborted) break
      if (/No module named pip|No module named 'pip'|ENOENT/i.test(msg)) return { status: 'awaiting_manual_install', detail: `本机Python缺少pip/无法启动：${msg}。请手工安装 ${spec} 后确认。`, requestedSteps: [`在项目虚拟环境按官方说明安装 ${spec}`, '确认依赖/硬件满足后向主持人确认'], packageSpec: spec, mirror_attempts: attempts }
    }
    if (!indexUrl) {
      const msg = cleanText(cmd?.stderr || cmd?.stdout || cmd?.spawnError || attempts.at(-1)?.error || '未知错误', 1600)
      return {
        status: 'execution_failed', error: `pip仅二进制wheel安装失败（未执行源码构建；已按顺序尝试 ${attempts.length} 个受信镜像）：${msg}`, packageSpec: spec,
        mirror_attempts: attempts, requestedSteps: ['查看是否没有对应平台二进制wheel或各镜像网络/权限问题', '由用户决定重试/人工安装后确认/拒绝'],
      }
    }
    let report = null
    try { report = JSON.parse(await fsp.readFile(reportPath, 'utf8')) } catch {}
    const installedPackages = (report?.install ?? []).map(x => ({ name: cleanText(x.metadata?.name, 160), version: cleanText(x.metadata?.version, 80) })).filter(x => x.name).slice(0, 80)
    const pythonPath = path.relative(workspace, target).replaceAll('\\', '/')
    return {
      status: 'installed', detail: `已从受信PyPI镜像 ${indexUrl} 仅安装二进制wheel到任务隔离目录 ${pythonPath}（Python: ${python.label}；未构建源码、未修改系统Python）。`, installMode: 'python-wheel', packageSpec: spec, installScope: 'task-local', pythonPath, pythonExecutable: python.label, installedPackages,
      indexUrl, mirror_attempts: attempts,
      usageHint: `仅本任务专家使用：在Python中 sys.path.insert(0, ${JSON.stringify(path.resolve(target))}) 或设置 PYTHONPATH；不会自动进入全局环境。`,
    }
  }

  /** npm install into a task-local prefix with all lifecycle scripts disabled. */
  async installTaskLocalNode(workspace, state, application, candidate, appDir, signal) {
    const pkg = String(candidate.installPackage ?? '').trim()
    if (!/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(pkg)) return { status: 'execution_failed', error: '目录中的Node包标识不合法，拒绝执行' }
    const npm = await this.findCommand('npm', signal)
    if (!npm) return { status: 'awaiting_manual_install', detail: `本机未找到npm（可在DSH主机配置 ZONGCAI_EN_NPM）。请在独立Node项目按官方文档安装 ${pkg}。`, requestedSteps: [`创建任务隔离Node项目并安装 ${pkg}`, '确认可用后向主持人确认'], installMode: 'npm-package', packageName: pkg }
    const runtimeRoot = path.join(state.run_dir, 'runtime', 'node')
    await fsp.mkdir(runtimeRoot, { recursive: true })
    const existingPkg = path.join(runtimeRoot, 'package.json')
    if (!fs.existsSync(existingPkg)) await fsp.writeFile(existingPkg, JSON.stringify({ name: 'zongcai-task-runtime', private: true, version: '1.0.0' }, null, 2) + '\n')
    const args = [...npm.prefix, 'install', '--prefix', runtimeRoot, '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev', '--save-exact', pkg]
    let cmd
    try { cmd = await this.commandRunner(npm.cmd, args, { cwd: runtimeRoot, env: { npm_config_ignore_scripts: 'true' }, timeoutMs: this.packageInstallTimeoutMs, signal }) }
    catch (error) { return { status: 'execution_failed', error: `隔离Node安装异常：${cleanText(error?.message ?? error, 800)}`, packageName: pkg } }
    if (cmd?.code !== 0) return { status: 'execution_failed', error: `npm --ignore-scripts 安装失败：${cleanText(cmd?.stderr || cmd?.stdout || cmd?.spawnError || '未知错误', 1600)}`, packageName: pkg, requestedSteps: ['查看是否原生包需要构建脚本/网络问题；本包不会自动启用脚本', '由用户决定手工安装后确认/拒绝'] }
    let installed = []
    try { const pj = JSON.parse(await fsp.readFile(existingPkg, 'utf8')); installed = Object.entries(pj.dependencies ?? {}).map(([name, version]) => ({ name, version: String(version).replace(/^[~^]/, '') })) } catch {}
    const nodeModulesPath = path.relative(workspace, path.join(runtimeRoot, 'node_modules')).replaceAll('\\', '/')
    return { status: 'installed', detail: `已在任务隔离目录 ${path.relative(workspace, runtimeRoot).replaceAll('\\', '/')} 用 npm --ignore-scripts 安装 ${pkg}；未运行第三方生命周期脚本，未修改全局Node/npm环境。`, installMode: 'npm-package', packageName: pkg, installScope: 'task-local', nodeModulesPath, runtimeRoot: path.relative(workspace, runtimeRoot).replaceAll('\\', '/'), installedPackages: installed, usageHint: `仅本任务使用：设置 NODE_PATH=${nodeModulesPath} 或在任务目录下 require/import；不保证需原生构建脚本的包可用。` }
  }

  async installDshPlugin(application, candidate) {
    const manager = this.ctx.get?.('pluginManager')
    if (!manager || typeof manager.installBundle !== 'function') return { status: 'awaiting_manual_install', detail: '当前 DSH 未提供 pluginManager 安装服务，请由用户在插件页面按申请中的来源手工安装，完成后确认。', requestedSteps: ['使用 DSH 插件管理器安装申请指定的候选版本/提交', '验证插件已启用并确认'] }
    if (candidate.installationStatus === 'installed' || candidate.installationStatus === 'provided') return { status: 'installed', detail: '目标 DSH 已安装/内置该插件，无需重复安装；请由用户确认启用和功能可用。', alreadyPresent: true }
    let spec, registry
    if (candidate.source === 'dsh_plugin_market') { spec = candidate.installSpec; registry = candidate.registry ?? undefined }
    else if (candidate.source === 'bundled_catalog' && candidate.installMode === 'dsh_plugin' && candidate.installPackage && candidate.installVersion && /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(candidate.installPackage) && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(candidate.installVersion)) { spec = `${candidate.installPackage}@${candidate.installVersion}` }
    else if ((candidate.source === 'github' && candidate.installableDsh && candidate.commit) || (candidate.source === 'bundled_catalog' && candidate.installMode === 'dsh_plugin' && candidate.commit)) { spec = `git+https://github.com/${candidate.name}.git#${candidate.commit}` }
    if (!spec) return { status: 'awaiting_manual_install', detail: '该候选缺少可由 DSH 插件管理器直接安装的固定版本/提交规范，请人工核验并安装，完成后确认。', requestedSteps: ['手工核对来源并安装匹配本机 DSH 版本的插件', '确认插件已实际加载'] }
    let result
    try {
      result = await manager.installBundle(spec, { enabled: true, ...(registry ? { registry } : {}) })
    } catch (error) {
      return { status: 'execution_failed', error: cleanText(error?.message ?? error, 1200), installSpec: spec, requestedSteps: ['查看 DSH 插件管理诊断；不要批准不认识的构建脚本', '如需重试须由用户再次明确批准'] }
    }
    const compact = {
      changed: result?.changed === true,
      application: result?.application ?? 'unknown',
      target: result?.target ?? null,
      bundle: result?.bundle ?? null,
      version: result?.version ?? null,
      warnings: Array.isArray(result?.warnings) ? result.warnings.slice(0, 20) : [],
      ...(result?.restartReason ? { restartReason: result.restartReason } : {}),
      ...(result?.error ? { error: { code: result.error.code, diagnostic: cleanText(result.error.diagnostic, 1000) } } : {}),
      ...(Array.isArray(result?.pendingBuilds) ? { pendingBuilds: result.pendingBuilds } : []),
    }
    if (Array.isArray(result?.pendingBuilds) && result.pendingBuilds.length) return { status: 'awaiting_manual_install', detail: 'DSH 插件安装器要求人工决定第三方构建脚本；本能力包不会自动批准它们。', requestedSteps: ['在 DSH 插件页查看构建脚本审批；不认识的脚本不要批准', '完成或拒绝后向主持人确认结果'], installSpec: spec, dshResult: compact }
    if (result?.changed === true && result?.application === 'applied') return { status: 'installed', detail: 'DSH 插件已安装并生效。可继续任务；后续专家会在下一次工具调用中看到可用工具。', installSpec: spec, dshResult: compact }
    if (result?.changed === true && result?.application === 'restart-required') return { status: 'installed_restart_required', detail: 'DSH 插件已安装，但必须重启 DSH 才生效。重启后回到本任务，由用户确认已生效后才能继续。', installSpec: spec, dshResult: compact, requestedSteps: ['重启 DSH 并恢复本会话', '确认插件已加载后告诉主持人，主持人记录 confirm_installed'] }
    return { status: 'execution_failed', error: result?.error?.diagnostic ?? result?.error?.code ?? 'DSH 插件管理器未确认安装成功', installSpec: spec, dshResult: compact, requestedSteps: ['查看诊断；如需重试须由用户再次明确批准'] }
  }

  async installSkillFromGithub(workspace, state, application, candidate, appDir) {
    const downloaded = await this.downloadGithubArchive(candidate, appDir)
    const root = downloaded.extractRoot
    const skillFiles = await findFiles(root, name => name.toLowerCase() === 'skill.md', 10, 4000)
    let valid = []
    for (const sf of skillFiles) {
      const text = await fsp.readFile(sf, 'utf8')
      const fm = parseFrontmatter(text)
      const name = String(fm.name ?? '').trim()
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue
      const sourceDir = path.dirname(sf)
      valid.push({ name, description: cleanText(fm.description, 500), sourceDir, skillFile: path.relative(root, sf).replaceAll('\\', '/') })
    }
    if (Array.isArray(candidate.skillPaths) && candidate.skillPaths.length) {
      const wanted = new Set(candidate.skillPaths.map(x => String(x).replaceAll('\\', '/')))
      valid = valid.filter(v => wanted.has(v.skillFile))
      if (!valid.length) return { status: 'execution_failed', error: '下载成功但目录指定的 SKILL.md 未找到或 frontmatter.name 不合法；未安装任何技能。', download: downloaded, requestedSteps: ['人工核对候选的 skillPaths 是否仍与上游结构匹配；可拒绝或手工安装后确认'] }
    }
    if (!valid.length) return { status: 'execution_failed', error: '下载成功但未找到带合法 name 的 SKILL.md，未安装任何技能。', download: downloaded, requestedSteps: ['人工查看下载目录中的技能格式；可拒绝或手工安装后确认'] }
    if (candidate.skillPack === true) {
      // Large skill libraries are never installed wholesale by default.
      const queryTokens = [...new Set(`${application.need?.need ?? ''} ${application.need?.why ?? ''} ${(application.need?.search_queries ?? []).join(' ')}`.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) ?? [])].filter(t => !['the', 'and', 'for', 'with', 'skill', 'skills', 'library', 'package', 'need', 'use', 'using', 'from'].includes(t))
      const ranked = valid.map(v => ({ ...v, relevance: queryTokens.reduce((n, t) => n + (String(v.skillFile + ' ' + v.name + ' ' + v.description).toLowerCase().includes(t) ? 1 : 0), 0) })).sort((a, b) => b.relevance - a.relevance || a.skillFile.localeCompare(b.skillFile))
      const maxSkills = Math.max(1, Math.min(5, Number(candidate.maxSkills) || 3))
      const matched = ranked.filter(v => v.relevance > 0)
      if (!matched.length) return { status: 'awaiting_manual_install', detail: `该仓库是大型技能包（检测到 ${valid.length} 个 SKILL.md），未能把当前缺口关键词可靠匹配到具体技能；为避免一次安装大量无关技能，未自动安装。请用户指定所需技能后再处理。`, download: downloaded, availableSkills: valid.slice(0, 30).map(v => v.name), requestedSteps: ['查看申请中的 availableSkills 或官方仓库，指定需要的技能名', '可手工复制到 .dsh/skills 后确认，或拒绝'] }
      valid = matched.slice(0, maxSkills)
      downloaded.selectedSkills = valid.map(v => ({ name: v.name, skillFile: v.skillFile, relevance: v.relevance }))
    }
    const skillsRoot = path.join(workspace, '.dsh', 'skills')
    const selected = valid.filter((v, i, arr) => arr.findIndex(x => x.name === v.name) === i)
    // Pre-flight: never overwrite existing skills or collide during this install.
    for (const item of selected) {
      const target = path.join(skillsRoot, item.name)
      if (fs.existsSync(target)) return { status: 'awaiting_manual_install', detail: `目标技能 ${item.name} 已存在于 .dsh/skills，未覆盖。请人工核对后确认。`, download: downloaded, requestedSteps: ['检查已有同名技能是否就是所需能力', '如需人工更新请备份后处理，再向主持人确认'] }
    }
    await fsp.mkdir(skillsRoot, { recursive: true })
    const installed = []
    try {
      for (const item of selected) {
        const target = path.join(skillsRoot, item.name)
        await fsp.cp(item.sourceDir, target, { recursive: true, force: false, errorOnExist: true })
        installed.push({ name: item.name, description: item.description, path: path.relative(workspace, target).replaceAll('\\', '/'), skillFile: item.skillFile })
      }
    } catch (error) {
      return { status: 'execution_failed', error: `安装技能到 .dsh/skills 失败：${cleanText(error?.message ?? error, 500)}`, download: downloaded, partiallyInstalled: installed }
    }
    return { status: 'installed', detail: `已从固定提交 ${downloaded.commit} 下载并安装 ${installed.length} 个技能到当前工作区 .dsh/skills。新技能会在 DSH 下一次技能目录刷新/下一步模型请求可用。`, download: downloaded, installedSkills: installed }
  }

  async vendorGithubSource(workspace, state, application, candidate, appDir) {
    const downloaded = await this.downloadGithubArchive(candidate, appDir)
    const slug = String(candidate.repo || candidate.name.split('/').at(-1) || 'package').replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 60) || 'package'
    const destRoot = path.join(state.run_dir, 'vendor', application.id)
    await fsp.rm(destRoot, { recursive: true, force: true })
    await fsp.mkdir(destRoot, { recursive: true })
    const dest = path.join(destRoot, slug)
    await fsp.cp(downloaded.extractRoot, dest, { recursive: true })
    const fsPath = path.relative(workspace, dest).replaceAll('\\', '/')
    const hints = []
    if (candidate.ecosystems?.includes('node')) hints.push(`Node 包：可检查 ${fsPath}/package.json，再由获授权的专家/用户在任务环境安装；本包未执行 npm install。`)
    if (candidate.ecosystems?.includes('python')) hints.push(`Python 包：可检查 ${fsPath} 的 pyproject.toml/setup.py/requirements.txt，再由获授权的专家/用户在任务环境安装；本包未执行 pip install。`)
    if (!hints.length) hints.push('该仓库未识别到标准 Node/Python 清单；请把源码目录当 vendored 参考或由专家在沙箱内按其构建说明验证。')
    return { status: 'downloaded', detail: `已把固定提交 ${downloaded.commit} 的源码下载并解压到任务隔离目录 ${fsPath}。未执行任何安装/构建脚本。`, download: downloaded, vendorPath: fsPath, installHints: hints }
  }
}

/** Recursively locate files under root (bounded). */
async function findFiles(root, predicate, maxDepth = 10, maxVisited = 4000) {
  const found = []
  let visited = 0
  async function walk(dir, depth) {
    if (depth > maxDepth || visited > maxVisited) return
    let entries
    try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name === '.git' || e.name === 'node_modules') continue
      visited += 1
      if (visited > maxVisited) return
      const full = path.join(dir, e.name)
      if (e.isDirectory()) await walk(full, depth + 1)
      else if (e.isFile() && predicate(e.name)) found.push(full)
    }
  }
  await walk(root, 0)
  return found
}

/**
 * Minimal safe tar.gz extractor for GitHub archive tarballs. Regular files and
 * directories only; symlinks/hardlinks/devices are ignored. Paths are stripped
 * of the GitHub top-level directory and confined below destination.
 * Returns number of extracted regular files.
 */
export function extractTarGz(gzipBuffer, destination, { maxExtractedBytes = 80 * 1024 * 1024, maxFiles = 4000, stripFirstComponent = true } = {}) {
  const tar = zlib.gunzipSync(gzipBuffer, { maxOutputLength: maxExtractedBytes + 1024 * 1024 })
  if (tar.length > maxExtractedBytes + 1024 * 1024) throw new Error('解压后内容超过大小上限')
  const dest = path.resolve(destination)
  fs.mkdirSync(dest, { recursive: true })
  const cstr = (buf, start, len) => { const slice = buf.subarray(start, start + len); const end = slice.indexOf(0); return slice.subarray(0, end < 0 ? lessThanLen(slice) : end).toString('utf8') }
  function lessThanLen(slice) { return slice.length }
  let offset = 0, extracted = 0, total = 0
  let pendingPath = null
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(b => b === 0)) break
    const name = cstr(header, 0, 100)
    const sizeText = cstr(header, 124, 12).trim().replace(/\0/g, '')
    const size = parseInt(sizeText || '0', 8)
    if (!Number.isFinite(size) || size < 0) throw new Error('非法 tar 文件大小')
    const typeflag = String.fromCharCode(header[156] || 48)
    const prefix = cstr(header, 345, 155)
    const rawPath = prefix ? `${prefix}/${name}` : name
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    if (dataEnd > tar.length) throw new Error('tar 文件截断')
    const data = tar.subarray(dataStart, dataEnd)
    if (typeflag === 'x' || typeflag === 'g') {
      const pax = data.toString('utf8')
      if (typeflag === 'x') {
        for (const line of pax.split('\n')) {
          const m = line.match(/^\d+ path=(.*)$/)
          if (m) pendingPath = m[1]
        }
      }
      offset = dataStart + Math.ceil(size / 512) * 512
      continue
    }
    if (typeflag === 'L') { pendingPath = data.toString('utf8').replace(/\0.*$/s, '').trim(); offset = dataStart + Math.ceil(size / 512) * 512; continue }
    let entryPath = pendingPath ?? rawPath
    pendingPath = null
    if (typeflag === '0' || typeflag === '\0' || typeflag === '5') {
      let segments = entryPath.replace(/\\/g, '/').split('/').filter(Boolean)
      if (stripFirstComponent) segments = segments.slice(1)
      if (segments.some(s => s === '..' || s === '.' || s.includes('\0'))) throw new Error('tar 内含非法路径')
      if (segments.length === 0) { offset = dataStart + Math.ceil(size / 512) * 512; continue }
      const target = path.resolve(dest, ...segments)
      if (target !== dest && !target.startsWith(dest + path.sep)) throw new Error('tar 路径越界')
      if (typeflag === '5') fs.mkdirSync(target, { recursive: true })
      else {
        if (extracted + 1 > maxFiles) throw new Error(`归档文件数量超过上限 ${maxFiles}`)
        total += size
        if (total > maxExtractedBytes) throw new Error(`解压内容超过上限 ${maxExtractedBytes} 字节`)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, data)
        extracted += 1
      }
    }
    // Hard links (1), symlinks (2), devices/FIFOs ignored intentionally.
    offset = dataStart + Math.ceil(size / 512) * 512
  }
  return extracted
}

export { actionDescription, riskFor, eligible, cleanText, parseFrontmatter }
