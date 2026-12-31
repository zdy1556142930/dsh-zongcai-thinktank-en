/**
 * Repair session history written by an old dashboard wakeup bug.
 *
 * Old plugin builds called `agent.followup({ content, source })` without the
 * required UserMessage `role` and `id`. If that message reached the transcript,
 * every later model request could fail validation. This module adds the missing
 * fields to both `user/message` events and inbox splice events, preserving all
 * other bytes. It is intentionally run only while DSH is stopped.
 */
import { randomUUID } from 'node:crypto'
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const ZSTD_CHECKSUM = { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } }
const ZSTD_MAGIC = 0xfd2fb528
const ZSTD_SKIPPABLE_MAGIC = 0x184d2a50
const ZSTD_SKIPPABLE_MASK = 0xfffffff0

export function zstdSupported() {
  return typeof zlib.zstdDecompressSync === 'function' && typeof zlib.zstdCompressSync === 'function'
}

export function defaultSessionsRoot() {
  const home = process.env.DSH_HOME || path.join(homedir(), '.dsh')
  return path.join(home, 'sessions')
}

export function ensureUserMessage(message, createId = randomUUID) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return { message, changed: false }
  if (!('content' in message) && !('source' in message)) return { message, changed: false }
  const out = { ...message }
  let changed = false
  if (!out.role) { out.role = 'user'; changed = true }
  if (typeof out.id !== 'string' || out.id.length === 0) { out.id = createId(); changed = true }
  if (!out.source || typeof out.source !== 'object' || Array.isArray(out.source)) { out.source = { kind: 'user' }; changed = true }
  return { message: out, changed }
}

export function repairSessionEvent(event, { createId = randomUUID } = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return { event, repairedEvents: 0, repairedMessages: 0 }
  let repairedMessages = 0
  let next = { ...event }
  if (event.type === 'user/message' && event.data && typeof event.data === 'object') {
    const fixed = ensureUserMessage(event.data, createId)
    if (fixed.changed) { next.data = fixed.message; repairedMessages++ }
  }
  if (event.type === 'agent/inbox/spliced' && Array.isArray(event.data?.inserted)) {
    let changed = false
    const inserted = event.data.inserted.map(item => {
      const fixed = ensureUserMessage(item, createId)
      if (!fixed.changed) return item
      changed = true
      repairedMessages++
      return fixed.message
    })
    if (changed) next = { ...next, data: { ...event.data, inserted } }
  }
  return { event: next, repairedEvents: repairedMessages > 0 ? 1 : 0, repairedMessages }
}

export function repairSessionLogText(text, options = {}) {
  const lines = String(text).replace(/^\uFEFF/, '').split('\n')
  let repairedEvents = 0
  let repairedMessages = 0
  const out = []
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) { out.push(line); continue }
    let event
    try { event = JSON.parse(line) } catch (error) { throw new Error(`invalid JSON event at line ${index + 1}: ${error.message}`) }
    const result = repairSessionEvent(event, options)
    if (result.repairedMessages === 0) { out.push(line); continue }
    out.push(JSON.stringify(result.event))
    repairedEvents += result.repairedEvents
    repairedMessages += result.repairedMessages
  }
  return { text: out.join('\n'), repairedEvents, repairedMessages }
}

function splitZstdFrames(buffer) {
  const frames = []
  let offset = 0
  const truncated = () => new Error('truncated zstd frame')
  while (offset < buffer.length) {
    if (offset + 4 > buffer.length) throw truncated()
    const magic = buffer.readUInt32LE(offset)
    const start = offset
    offset += 4
    if ((magic & ZSTD_SKIPPABLE_MASK) === ZSTD_SKIPPABLE_MAGIC) {
      if (offset + 4 > buffer.length) throw truncated()
      const size = buffer.readUInt32LE(offset)
      offset += 4
      if (offset + size > buffer.length) throw truncated()
      offset += size
      continue
    }
    if (magic !== ZSTD_MAGIC) throw new Error('invalid zstd frame magic')
    if (offset >= buffer.length) throw truncated()
    const descriptor = buffer[offset++]
    if (descriptor & 0x08) throw new Error('invalid zstd frame header')
    const contentSizeFlag = descriptor >> 6
    const singleSegment = (descriptor >> 5) & 1
    const checksumFlag = (descriptor >> 2) & 1
    const dictionaryIdFlag = descriptor & 3
    if (!singleSegment) offset += 1
    offset += [0, 1, 2, 4][dictionaryIdFlag]
    offset += contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 2 ** contentSizeFlag
    if (offset > buffer.length) throw truncated()
    for (;;) {
      if (offset + 3 > buffer.length) throw truncated()
      const blockHeader = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = blockHeader & 1
      const blockType = (blockHeader >> 1) & 3
      const blockSize = blockHeader >> 3
      if (blockType === 3) throw new Error('invalid zstd block type')
      offset += blockType === 1 ? 1 : blockSize
      if (offset > buffer.length) throw truncated()
      if (lastBlock) break
    }
    if (checksumFlag) offset += 4
    if (offset > buffer.length) throw truncated()
    frames.push(buffer.subarray(start, offset))
  }
  return frames
}

function decodeSessionLog(buffer, file) {
  if (!file.endsWith('.zstd')) return buffer.toString('utf8')
  if (!zstdSupported()) throw new Error('this repair requires Node.js 24+ with built-in zstd support')
  const chunks = splitZstdFrames(buffer).map(frame => zlib.zstdDecompressSync(frame))
  return Buffer.concat(chunks).toString('utf8')
}

function encodeSessionLog(text, file) {
  if (!file.endsWith('.zstd')) return Buffer.from(text, 'utf8')
  if (!zstdSupported()) throw new Error('this repair requires Node.js 24+ with built-in zstd support')
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'), ZSTD_CHECKSUM)
}

export function findSessionLogs(root) {
  const out = []
  const walk = dir => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { walk(full); continue }
      if (/^session\.v\d+\.jsonl(?:\.zstd)?$/.test(entry.name)) out.push(full)
    }
  }
  walk(root)
  return out
}

/**
 * Repair one session log. The original file is copied to a timestamped backup
 * before any write; with dryRun nothing is written.
 */
export function repairSessionFile(file, { dryRun = false, backup = true, createId = randomUUID } = {}) {
  const original = readFileSync(file)
  const decoded = decodeSessionLog(original, file)
  const repaired = repairSessionLogText(decoded, { createId })
  const result = {
    file,
    changed: repaired.repairedMessages > 0,
    repairedEvents: repaired.repairedEvents,
    repairedMessages: repaired.repairedMessages,
  }
  if (!result.changed || dryRun) return result
  const encoded = encodeSessionLog(repaired.text, file)
  if (decodeSessionLog(encoded, file) !== repaired.text) throw new Error('repair round-trip validation failed')
  if (backup) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    result.backup = `${file}.poison-backup-${stamp}-${randomUUID().slice(0, 8)}`
    copyFileSync(file, result.backup)
  }
  writeFileSync(file, encoded)
  return result
}

export default {
  zstdSupported, defaultSessionsRoot, ensureUserMessage, repairSessionEvent,
  repairSessionLogText, findSessionLogs, repairSessionFile,
}
