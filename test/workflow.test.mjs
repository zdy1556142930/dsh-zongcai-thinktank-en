import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { WORKFLOW_ALGORITHMS, algorithmById, isWorkflowAlgorithm, workflowAcquisitionNeeds, selectWorkflowStrategy, optimizeWorkflowPlan } from '../lib/workflow.mjs'

test('算法注册表覆盖新调研方向，并标注开源许可与不可用/商业项', () => {
  assert.ok(WORKFLOW_ALGORITHMS.length >= 12)
  for (const id of ['dag-toposort', 'flash-dag-parallel', 'daao-difficulty-routing', 'aflow-mcts', 'evoagentx-evolve', 'todoevolve-meta-plan', 'agentforge-dag-plan', 'omninova-hierarchical', 'orchflows-compose', 'rein-orchestrator-gates', 'gh-aw-adaptive-routing']) {
    assert.ok(algorithmById(id), `missing algorithm ${id}`)
    assert.equal(isWorkflowAlgorithm(id), true, `${id} must be selectable`)
  }
  const fusion = algorithmById('copilot-fusion-routing')
  assert.equal(fusion.selectable, false)
  assert.match(fusion.license, /proprietary/)
  assert.equal(isWorkflowAlgorithm('copilot-fusion-routing'), false)
})

test('目录登记了算法对应的下载入口与许可证（人工/参考项不得冒充免费开源）', async () => {
  const cat = JSON.parse(await fs.readFile(new URL('../catalog/free-capabilities.json', import.meta.url), 'utf8'))
  const ids = new Set(cat.entries.map(e => e.id))
  const rows = [
    'evoagentx--evoagentx', 'foundationagents--aflow', 'ecthelionliu--todoevolve',
    'raja21068--agentforge-autocodeai', 'yashmhatre--agentforge', 'rahul1613--agentforge',
    'maluskarhrishikesh-afk--octamind', 'oppo-personalai--flash-searcher', 'autoagents-ai--daao',
    'superagentsys--omninoval', 'gmh5225--orchflows', 'dklymentiev--rein-orchestrator',
  ]
  for (const id of rows) {
    assert.ok(ids.has(id), `missing catalog entry ${id}`)
    const e = cat.entries.find(x => x.id === id)
    assert.ok(e.url.startsWith('https://github.com/'))
    assert.ok(e.download_url.startsWith('https://github.com/'))
    assert.match(e.install.commit ?? '0'.repeat(40), /^[0-9a-f]{40}$/)
    assert.equal(e.freeOpenSource, e.install.mode !== 'reference', `${id} free flag`)
  }
  const gh = cat.entries.find(e => e.id === 'github--agentic-workflows')
  assert.ok(gh.tags.some(t => /adaptive routing/i.test(t)))
})

test('按任务选择执行路径与算法：direct 不选优化器，并行/复杂/编码选择不同组合', () => {
  const direct = selectWorkflowStrategy({ text: '把这段文字翻译成英文', triage: { workflow_mode: 'direct', complexity: 'simple', estimated_nodes: 1 } })
  assert.equal(direct.mode, 'direct')
  assert.equal(direct.topology, 'single')
  assert.deepEqual(direct.algorithms, [])

  const parallel = selectWorkflowStrategy({ text: '并行检索 4 个独立来源，分别核验并对比后合并成一份报告', triage: { workflow_mode: 'workflow', complexity: 'moderate', estimated_nodes: 4 } })
  assert.equal(parallel.topology, 'parallel_dag')
  assert.ok(parallel.algorithms.includes('dag-toposort'))
  assert.ok(parallel.algorithms.includes('flash-dag-parallel'))
  assert.ok(parallel.algorithms.includes('daao-difficulty-routing'))

  const complex = selectWorkflowStrategy({ text: '需要搜索多种候选方案，做实验对比并迭代优化；结果要最严谨，团队有 4 位专家', triage: { workflow_mode: 'workflow', complexity: 'complex', estimated_nodes: 8, optimization_goal: 'quality' }, expertCount: 4 })
  assert.equal(complex.topology, 'hierarchical')
  assert.ok(complex.algorithms.includes('omninova-hierarchical'))
  assert.ok(complex.algorithms.includes('aflow-mcts'))
  assert.ok(complex.algorithms.includes('evoagentx-evolve'))
  assert.ok(complex.algorithms.length <= 6)

  const coding = selectWorkflowStrategy({ text: '修复这个仓库的 bug，改代码并运行测试', triage: { workflow_mode: 'workflow', complexity: 'moderate', estimated_nodes: 4 } })
  assert.ok(coding.algorithms.includes('agentforge-dag-plan'))

  const fast = selectWorkflowStrategy({ text: '时间很紧，尽快完成任务并控制成本', triage: { workflow_mode: 'workflow', complexity: 'moderate', estimated_nodes: 4, optimization_goal: 'speed' } })
  assert.ok(fast.algorithms.includes('gh-aw-adaptive-routing'))
})

test('计划优化：拓扑排序、传递约简、并行层、关键路径与难度提示', () => {
  const node = (id, owner, deps, task = '执行任务') => ({ id, title: id, owner, task, depends_on: deps, deliverable: '交付', acceptance_criteria: ['可检查'] })
  const plan = { nodes: [
    node('T1', 'a', [], '收集证据'),
    node('T2', 'b', ['T1'], '分析证据并形成结论'),
    node('T3', 'c', ['T1', 'T2'], '独立复核并指出缺口'),
    node('T4', 'a', [], '准备补充材料'),
  ] }
  const optimized = optimizeWorkflowPlan(plan, { triage: { workflow_mode: 'workflow', topology: 'parallel_dag', optimization_goal: 'speed', optimization_algorithms: ['dag-toposort', 'flash-dag-parallel', 'daao-difficulty-routing', 'gh-aw-adaptive-routing'] } })
  const t3 = optimized.nodes.find(n => n.id === 'T3')
  assert.deepEqual(t3.depends_on, ['T2'], 'T3 should drop redundant direct edge to T1')
  const o = optimized.optimization
  assert.equal(o.original_edges, 3)
  assert.equal(o.reduced_edges, 2)
  assert.equal(o.edge_reduction, 1)
  assert.equal(o.critical_path_length, 3)
  assert.equal(o.parallel_width, 2)
  assert.deepEqual(o.layers[0].sort(), ['T1', 'T4'])
  assert.equal(o.nodes_count ?? optimized.nodes.length, 4)
  assert.equal(o.selected_algorithms.includes('flash-dag-parallel'), true)
  assert.equal(o.difficulty.T1.tier, 'low')
  assert.ok(o.recommendations.some(x => /并行/.test(x)))
  assert.ok(o.recommendations.some(x => /难度/.test(x)))
  assert.ok(o.recommendations.some(x => /路由/.test(x)))
  assert.ok(o.selected_algorithms.includes('gh-aw-adaptive-routing'))
})

test('计划优化拒绝环与不存在的依赖', () => {
  assert.throws(() => optimizeWorkflowPlan({ nodes: [
    { id: 'T1', depends_on: ['T2'] }, { id: 'T2', depends_on: ['T1'] },
  ] }), /环/)
  assert.throws(() => optimizeWorkflowPlan({ nodes: [{ id: 'T1', depends_on: ['T9'] }] }), /依赖不存在/)
})

test('任务前自动获取计划只包含明确许可且可自动安装的所选算法', () => {
  const selected = [
    'dag-toposort', 'flash-dag-parallel', 'aflow-mcts', 'evoagentx-evolve', 'agentforge-dag-plan',
    'orchflows-compose', 'rein-orchestrator-gates', 'daao-difficulty-routing', 'todoevolve-meta-plan',
    'omninova-hierarchical', 'gh-aw-adaptive-routing', 'copilot-fusion-routing',
  ]
  const needs = workflowAcquisitionNeeds(selected)
  const ids = new Set(needs.map(n => n.algorithm_id))
  for (const id of ['dag-toposort', 'flash-dag-parallel', 'aflow-mcts', 'evoagentx-evolve', 'agentforge-dag-plan', 'orchflows-compose', 'rein-orchestrator-gates']) {
    assert.ok(ids.has(id), `auto-acquire ${id}`)
  }
  for (const id of ['daao-difficulty-routing', 'todoevolve-meta-plan', 'omninova-hierarchical', 'gh-aw-adaptive-routing', 'copilot-fusion-routing']) {
    assert.ok(!ids.has(id), `must not auto-acquire unlicensed/oversized/commercial ${id}`)
  }
  assert.equal(needs.length, 7)
  assert.equal(needs.filter(n => n.kind === 'skill').length, 1)
  assert.ok(needs.every(n => n.workflow_algorithm === true && n.blocking === false))
  assert.ok(needs.every(n => Array.isArray(n.search_queries) && n.search_queries.length >= 1))
})

test('传递约简保留 critical_depends_on 声明的关键边', () => {
  const plan = {
    nodes: [
      { id: 'T1', depends_on: [] },
      { id: 'T2', depends_on: ['T1'] },
      { id: 'T3', depends_on: ['T1', 'T2'], critical_depends_on: ['T1'] },
    ],
  }
  const optimized = optimizeWorkflowPlan(plan, { triage: { workflow_mode: 'workflow' } })
  const t3 = optimized.nodes.find(n => n.id === 'T3')
  assert.deepEqual([...t3.depends_on].sort(), ['T1', 'T2'])
  assert.deepEqual(t3.critical_depends_on, ['T1'])
})
