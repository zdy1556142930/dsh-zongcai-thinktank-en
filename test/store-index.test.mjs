import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { MissionStore } from '../lib/store.mjs'

async function workspace() { return fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-index-')) }
const base = (id, session, n) => ({
  id, controller_agent_id: session, title: `任务 ${n}`, created_at: `2026-01-01T00:00:0${n}.000Z`,
  updated_at: `2026-01-01T00:00:0${n}.000Z`, status: 'intake', nodes: {},
})

test('按会话索引只加载当前会话任务；旧工作区或损坏索引可自动重建', async () => {
  const ws = await workspace()
  const store = new MissionStore()
  const ids = []
  for (let i = 0; i < 4; i++) {
    const state = base(store.newId(), i % 2 ? 'session-a' : 'session-b', i)
    ids.push(state.id)
    await store.create(ws, state)
  }
  const a = await store.listForSession(ws, 'session-a')
  assert.equal(a.length, 2)
  assert.ok(a.every(s => s.controller_agent_id === 'session-a'))
  const indexFile = path.join(ws, '.zongcai-en', 'runs', 'index.json')
  const index = JSON.parse(await fs.readFile(indexFile, 'utf8'))
  assert.equal(index.sessions['session-a'].length, 2)
  assert.equal(index.sessions['session-b'].length, 2)

  // Simulate a workspace created before the index existed.
  await fs.rm(indexFile)
  const b = await store.listForSession(ws, 'session-b')
  assert.equal(b.length, 2)
  assert.ok(await fs.stat(indexFile))

  // Corrupt cache must not break the dashboard.
  await fs.writeFile(indexFile, '{broken', 'utf8')
  const aAgain = await store.listForSession(ws, 'session-a')
  assert.equal(aAgain.length, 2)

  // Full listing remains available for callers that need every mission.
  assert.equal((await store.list(ws)).length, 4)
})
