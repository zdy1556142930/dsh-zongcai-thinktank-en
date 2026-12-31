/** File-backed mission store. No DSH imports; portable across machines. */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export class MissionStore {
  constructor(config = {}) {
    this.provider = config.provider ?? 'spawn'
    this.rolePreset = config.rolePreset === undefined ? 'zongcai-en-role' : config.rolePreset
    this.runsDir = config.runsDir ?? '.zongcai-en/runs'
  }

  runsRoot(workspace) { return path.join(workspace, ...this.runsDir.split('/')) }
  missionDir(workspace, id) {
    if (!/^zc-[a-z0-9-]+$/.test(id)) throw new Error('Invalid mission id')
    return path.join(this.runsRoot(workspace), id)
  }
  statePath(workspace, id) { return path.join(this.missionDir(workspace, id), 'mission.json') }
  indexFile(workspace) { return path.join(this.runsRoot(workspace), 'index.json') }
  filePath(workspace, id, relative) {
    const root = this.missionDir(workspace, id)
    const target = path.resolve(root, relative)
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error('Illegal mission file path')
    return target
  }

  newId() {
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
    return `zc-${stamp}-${crypto.randomBytes(3).toString('hex')}`
  }

  async init(workspace) { await fs.mkdir(this.runsRoot(workspace), { recursive: true }) }

  async create(workspace, state) {
    await this.init(workspace)
    const dir = this.missionDir(workspace, state.id)
    await fs.mkdir(dir, { recursive: true })
    await this.save(workspace, state)
    try { await this.indexMission(workspace, state) } catch { /* Index is a best-effort speed-up; mission.json remains authoritative. */ }
  }

  async save(workspace, state) {
    state.updated_at = new Date().toISOString()
    const target = this.statePath(workspace, state.id)
    await fs.mkdir(path.dirname(target), { recursive: true })
    const temp = `${target}.${process.pid}.tmp`
    await fs.writeFile(temp, JSON.stringify(state, null, 2), 'utf8')
    await fs.rename(temp, target)
  }

  async load(workspace, id) {
    try {
      const raw = await fs.readFile(this.statePath(workspace, id), 'utf8')
      return JSON.parse(raw)
    } catch (error) {
      if (error?.code === 'ENOENT') throw new Error(`Mission ${id} was not found. Check the mission id and the current workspace.`)
      throw error
    }
  }

  async writeText(workspace, id, relative, text) {
    const target = this.filePath(workspace, id, relative)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, text, 'utf8')
    return target
  }

  async writeJson(workspace, id, relative, value) {
    return this.writeText(workspace, id, relative, JSON.stringify(value, null, 2))
  }

  async readText(workspace, id, relative) {
    return fs.readFile(this.filePath(workspace, id, relative), 'utf8')
  }

  async ensureDir(workspace, id, relative) {
    const target = this.filePath(workspace, id, relative)
    await fs.mkdir(target, { recursive: true })
    return target
  }

  async appendEvent(workspace, id, event) {
    const dir = this.missionDir(workspace, id)
    await fs.mkdir(dir, { recursive: true })
    const record = { time: new Date().toISOString(), ...event }
    await fs.appendFile(path.join(dir, 'ledger.jsonl'), `${JSON.stringify(record)}\n`, 'utf8')
  }

  async latest(workspace) {
    await this.init(workspace)
    let entries
    try { entries = await fs.readdir(this.runsRoot(workspace), { withFileTypes: true }) } catch { return undefined }
    const candidates = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^zc-[a-z0-9-]+$/.test(entry.name)) continue
      try {
        const state = await this.load(workspace, entry.name)
        candidates.push(state)
      } catch { /* Ignore unrelated or incomplete directories. */ }
    }
    candidates.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    return candidates[0]
  }

  async readIndex(workspace) {
    try {
      const parsed = JSON.parse(await fs.readFile(this.indexFile(workspace), 'utf8'))
      if (parsed && parsed.schemaVersion === 1 && parsed.sessions && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions)) return parsed
    } catch { /* Missing or damaged indexes are rebuilt below. */ }
    return null
  }

  async writeIndex(workspace, index) {
    const target = this.indexFile(workspace)
    const temp = `${target}.${process.pid}.tmp`
    await fs.writeFile(temp, JSON.stringify(index), 'utf8')
    await fs.rename(temp, target)
  }

  /** Build a session -> mission-id index once for workspaces created before it existed. */
  async buildIndex(workspace) {
    await this.init(workspace)
    const index = { schemaVersion: 1, updatedAt: new Date().toISOString(), sessions: {} }
    let entries = []
    try { entries = await fs.readdir(this.runsRoot(workspace), { withFileTypes: true }) } catch { entries = [] }
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^zc-[a-z0-9-]+$/.test(entry.name)) continue
      try {
        const state = await this.load(workspace, entry.name)
        const key = state.controller_agent_id || '_unknown'
        if (!Array.isArray(index.sessions[key])) index.sessions[key] = []
        index.sessions[key].push(state.id)
      } catch { /* Ignore incomplete or unrelated task directories. */ }
    }
    try { await this.writeIndex(workspace, index) } catch { /* Keep the freshly built in-memory result even if the cache cannot be written. */ }
    return index
  }

  async indexMission(workspace, state) {
    let index = await this.readIndex(workspace)
    if (!index) { await this.buildIndex(workspace); return }
    const key = state.controller_agent_id || '_unknown'
    const ids = Array.isArray(index.sessions[key]) ? index.sessions[key] : []
    if (!ids.includes(state.id)) ids.push(state.id)
    index.sessions[key] = ids
    index.updatedAt = new Date().toISOString()
    await this.writeIndex(workspace, index)
  }

  /** Fast dashboard path: load only missions owned by this session using index.json. */
  async listForSession(workspace, sessionId) {
    await this.init(workspace)
    let index = await this.readIndex(workspace)
    if (!index) index = await this.buildIndex(workspace)
    const ids = Array.isArray(index.sessions[sessionId]) ? [...new Set(index.sessions[sessionId])] : []
    const result = []
    for (const id of ids) {
      if (!/^zc-[a-z0-9-]+$/.test(id)) continue
      try {
        const state = await this.load(workspace, id)
        if (state.controller_agent_id === sessionId) result.push(state)
      } catch { /* Deleted/incomplete tasks are skipped until the index is rebuilt. */ }
    }
    return result.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
  }

  /** Read every valid mission in this workspace, newest first. */
  async list(workspace) {
    await this.init(workspace)
    let entries
    try { entries = await fs.readdir(this.runsRoot(workspace), { withFileTypes: true }) } catch { return [] }
    const result = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^zc-[a-z0-9-]+$/.test(entry.name)) continue
      try { result.push(await this.load(workspace, entry.name)) } catch { /* Ignore incomplete or unrelated directories. */ }
    }
    return result.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
  }
}
