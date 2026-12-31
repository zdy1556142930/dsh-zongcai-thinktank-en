import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readyNodeIds, markDependencySkips, allNodesSettled, countNodeStatuses,
  isUsableNodeStatus, isTerminalNodeStatus,
} from '../lib/resilience.mjs'

const node = (id, extra = {}) => ({
  id, title: id, status: 'pending', depends_on: [], critical_depends_on: [], ...extra,
})

test('依赖感知调度：软依赖未完成仍继续，关键依赖未完成自动跳过并可传递', () => {
  const state = {
    status: 'executing',
    nodes: {
      T1: node('T1'),
      T2: node('T2', { depends_on: ['T1'], critical_depends_on: [] }),
      T3: node('T3', { depends_on: ['T1'], critical_depends_on: ['T1'] }),
      T4: node('T4', { depends_on: ['T3'], critical_depends_on: ['T3'] }),
    },
  }
  // Every dependency (soft or critical) waits for its predecessor to become terminal.
  assert.deepEqual(readyNodeIds(state), ['T1'])
  state.nodes.T1.status = 'incomplete'
  state.nodes.T1.incomplete_reason = '关键数据源不可获得'
  const skipped = markDependencySkips(state)
  assert.deepEqual(skipped, ['T3', 'T4'])
  assert.equal(state.nodes.T3.status, 'skipped')
  assert.equal(state.nodes.T4.status, 'skipped')
  assert.match(state.nodes.T3.skip_reason, /T1/)
  assert.match(state.nodes.T4.skip_reason, /T3/)
  // The soft dependent still runs and will receive T1's gap report.
  assert.deepEqual(readyNodeIds(state), ['T2'])
  state.nodes.T2.status = 'passed'
  assert.equal(allNodesSettled(state), true)
})

test('状态统计：带缺口通过属于可用终态，未完成与跳过单列且不阻塞结算', () => {
  const state = {
    status: 'executing',
    nodes: {
      T1: node('T1', { status: 'passed' }),
      T2: node('T2', { status: 'passed_with_gaps' }),
      T3: node('T3', { status: 'incomplete' }),
      T4: node('T4', { status: 'skipped' }),
    },
  }
  assert.equal(isUsableNodeStatus('passed_with_gaps'), true)
  assert.equal(isUsableNodeStatus('incomplete'), false)
  assert.equal(isTerminalNodeStatus('skipped'), true)
  const counts = countNodeStatuses(state)
  assert.equal(counts.passed, 1)
  assert.equal(counts.passed_with_gaps, 1)
  assert.equal(counts.incomplete, 1)
  assert.equal(counts.skipped, 1)
  assert.equal(allNodesSettled(state), true)
})
