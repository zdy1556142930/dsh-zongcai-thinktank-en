import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { promises as fs } from 'node:fs'
import { repairSessionLogText, repairSessionFile, zstdSupported } from '../lib/session-repair.mjs'

const line = value => JSON.stringify(value)
const header = line({ type: 'session', version: 4, id: 'session-test', createdAt: 0, cwd: 'E:\\test', isSeeded: false, agentPreset: 'zongcai-en' })
const valid = line({ type: 'user/message', seq: 3, time: 0, data: { content: [{ type: 'text', text: 'already valid' }], source: { kind: 'user' }, role: 'user', id: 'existing-id' }, surfaceOp: 'append' })
const badUser = line({ type: 'user/message', seq: 1, time: 0, data: { content: [{ type: 'text', text: '用户点击继续任务' }], source: { kind: 'user' } }, surfaceOp: 'append' })
const badSplice = line({ type: 'agent/inbox/spliced', seq: 2, time: 0, data: { target: 'next-turn', start: 0, inserted: [{ content: [{ type: 'text', text: 'wakeup' }], source: { kind: 'user' } }] } })

test('旧唤醒消息修复：同时补齐 user/message 与 inbox splice 的 role/id，保留正常行', () => {
  let n = 0
  const raw = [header, badUser, badSplice, valid, ''].join('\n')
  const result = repairSessionLogText(raw, { createId: () => `fixed-${++n}` })
  assert.equal(result.repairedEvents, 2)
  assert.equal(result.repairedMessages, 2)
  const events = result.text.split('\n').filter(Boolean).map(line => JSON.parse(line))
  assert.equal(events[1].data.role, 'user')
  assert.match(events[1].data.id, /^fixed-/)
  assert.equal(events[2].data.inserted[0].role, 'user')
  assert.match(events[2].data.inserted[0].id, /^fixed-/)
  assert.equal(events[2].data.inserted[0].source.kind, 'user')
  assert.ok(result.text.includes(valid), 'already-valid line must stay byte-for-byte unchanged')
})

test('压缩会话文件修复：写回前生成备份，修复后可正常解压并保留原有事件', async () => {
  assert.equal(zstdSupported(), true, 'Node 24+ zstd is required for this test')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-repair-'))
  const file = path.join(dir, 'session.v4.jsonl.zstd')
  const raw = [header, badUser, valid, ''].join('\n')
  const nl = raw.indexOf('\n')
  const options = { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } }
  const compressed = Buffer.concat([
    zlib.zstdCompressSync(Buffer.from(raw.slice(0, nl + 1)), options),
    zlib.zstdCompressSync(Buffer.from(raw.slice(nl + 1)), options),
  ])
  await fs.writeFile(file, compressed)
  const result = repairSessionFile(file, { createId: () => 'repaired-id' })
  assert.equal(result.repairedMessages, 1)
  assert.ok(result.backup)
  const backup = await fs.readFile(result.backup)
  assert.deepEqual(backup, compressed)
  const repaired = zlib.zstdDecompressSync(await fs.readFile(file)).toString('utf8')
  const events = repaired.split('\n').filter(Boolean).map(line => JSON.parse(line))
  assert.equal(events[1].data.role, 'user')
  assert.equal(events[1].data.id, 'repaired-id')
  assert.deepEqual(events[2], JSON.parse(valid))
})
