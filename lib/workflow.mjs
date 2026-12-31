/**
 * Native workflow strategy selection and deterministic plan optimization.
 *
 * The registry records open-source algorithm families discovered in the
 * 2026-12-28 workflow/orchestration research. The engine selects ideas and
 * applies their structural effects locally (topological ordering, transitive
 * reduction, parallel layers, critical path, difficulty hints). It never
 * downloads or executes third-party code as a side effect of selecting an
 * algorithm; those packages remain optional catalog capabilities.
 */
export const WORKFLOW_ALGORITHMS = [
  {
    id: 'dag-toposort', autoAcquire: true, acquisitionKind: 'code_package', catalogRepo: 'maluskarhrishikesh-afk/OctaMind', catalogId: 'maluskarhrishikesh-afk--octamind', name: 'DAG + 拓扑排序（Kahn）', category: 'topology',
    source: 'OctaMind / Flash-Searcher', repo: 'maluskarhrishikesh-afk/OctaMind', license: 'Apache-2.0',
    when: '任何 workflow 任务', effect: '显式依赖、拒绝环、按拓扑层识别可并行节点', selectable: true,
  },
  {
    id: 'flash-dag-parallel', autoAcquire: true, acquisitionKind: 'code_package', catalogRepo: 'OPPO-PersonalAI/Flash-Searcher', catalogId: 'oppo-personalai--flash-searcher', name: 'DAG 并行检索/执行', category: 'parallelism',
    source: 'OPPO-PersonalAI/Flash-Searcher', repo: 'OPPO-PersonalAI/Flash-Searcher', license: 'Apache-2.0',
    when: '有多个独立检索、独立交付物或互不依赖的子任务；通常配合 parallel_dag 拓扑', effect: '识别并优先利用独立分支，缩短关键路径等待', selectable: true,
  },
  {
    id: 'daao-difficulty-routing', autoAcquire: false, acquisitionKind: 'code_package', catalogRepo: 'AutoAgents-ai/DAAO', acquireSkipReason: '仓库未检出明确许可证，仅参考其公开思路由原生实现；不自动下载/安装', catalogId: 'autoagents-ai--daao', name: 'DAAO 难度感知编排', category: 'routing',
    source: 'AutoAgents-ai/DAAO', repo: 'AutoAgents-ai/DAAO', license: '未检出明确许可证（仅参考其公开思路）',
    when: '节点难度差异明显、复杂度 complex 或预计节点≥4', effect: '按节点难度建议更强/更快模型、验证强度与尝试预算', selectable: true,
  },
  {
    id: 'aflow-mcts', autoAcquire: true, acquisitionKind: 'code_package', catalogRepo: 'FoundationAgents/AFlow', catalogId: 'foundationagents--aflow', name: 'AFlow 式工作流搜索', category: 'search',
    source: 'FoundationAgents/AFlow', repo: 'FoundationAgents/AFlow', license: 'MIT',
    when: '复杂且存在多种可行方案、需要比较/探索/评测的任务', effect: '保留候选方案并用可验证指标选择，而非默认第一版计划', selectable: true,
  },
  {
    id: 'evoagentx-evolve', autoAcquire: true, acquisitionKind: 'code_package', catalogRepo: 'EvoAgentX/EvoAgentX', catalogId: 'evoagentx--evoagentx', name: 'EvoAgentX 式工作流演化', category: 'evolution',
    source: 'EvoAgentX/EvoAgentX', repo: 'EvoAgentX/EvoAgentX', license: 'MIT',
    when: '需要多轮反馈、自进化或迭代改进且节点≥4 的任务', effect: '按执行反馈迭代节点方法/提示并保留更优版本', selectable: true,
  },
  {
    id: 'todoevolve-meta-plan', autoAcquire: false, acquisitionKind: 'code_package', catalogRepo: 'EcthelionLiu/TodoEvolve', acquireSkipReason: '仓库未检出明确许可证，仅参考其公开思路由原生实现；不自动下载/安装', catalogId: 'ecthelionliu--todoevolve', name: 'TodoEvolve 式元规划与动态修订', category: 'planning',
    source: 'EcthelionLiu/TodoEvolve', repo: 'EcthelionLiu/TodoEvolve', license: '未检出明确许可证（仅参考其公开思路）',
    when: '需求可能变化、需要澄清/探索/自适应的任务；通常配合 adaptive 拓扑', effect: '随新信息调整计划架构，避免把不确定分支硬编码成固定串行流程', selectable: true,
  },
  {
    id: 'agentforge-dag-plan', autoAcquire: true, acquisitionKind: 'code_package', catalogRepo: 'yashmhatre/AgentForge', catalogId: 'yashmhatre--agentforge', altCatalogIds: ['rahul1613--agentforge', 'raja21068--agentforge-autocodeai'], name: 'AgentForge 式严格 DAG Planner/Executor', category: 'planning',
    source: 'AgentForge（AutoCodeAI / yashmhatre AgentForge / agentforge-lite）', repo: 'raja21068/AutoCodeAI', license: 'MIT',
    when: '写代码、改仓库、测试、CI 或需要严格 JSON DAG 的计划执行任务', effect: '规划/执行职责分离、依赖与验收显式化、失败可重规划', selectable: true,
  },
  {
    id: 'omninova-hierarchical', autoAcquire: false, acquisitionKind: 'code_package', catalogRepo: 'Superagentsys/OmniNoval', acquireSkipReason: '仓库未检出明确许可证，仅参考其公开思路由原生实现；不自动下载/安装', catalogId: 'superagentsys--omninoval', name: 'OmniNova 分层多智能体', category: 'decomposition',
    source: 'Superagentsys/OmniNoval', repo: 'Superagentsys/OmniNoval', license: '未检出明确许可证（仅参考其公开思路）',
    when: '多模态、多个专家/≥8 节点或需要分层分解的任务；通常配合 hierarchical 拓扑', effect: '分层分解与跨层汇总，避免单层节点爆炸', selectable: true,
  },
  {
    id: 'orchflows-compose', autoAcquire: true, acquisitionKind: 'skill', catalogRepo: 'gmh5225/orchflows', catalogId: 'gmh5225--orchflows', name: 'Orchflows 可组合编排技能', category: 'composition',
    source: 'gmh5225/orchflows', repo: 'gmh5225/orchflows', license: 'MIT',
    when: '需要复用/组合技能、编排多个步骤与可复现工作流', effect: '把可复用技能作为节点能力的组合契约，而不仅是一次性提示', selectable: true,
  },
  {
    id: 'rein-orchestrator-gates', autoAcquire: true, acquisitionKind: 'code_package', catalogRepo: 'dklymentiev/rein-orchestrator', catalogId: 'dklymentiev--rein-orchestrator', name: 'Rein 多智能体质量门/循环编排', category: 'gating',
    source: 'dklymentiev/rein-orchestrator', repo: 'dklymentiev/rein-orchestrator', license: 'MIT',
    when: '有审批、合规、验收、风险或返工门槛的任务', effect: '把质量门放在必要同步点，限制返工次数，避免无限循环', selectable: true,
  },
  {
    id: 'gh-aw-adaptive-routing', autoAcquire: false, acquisitionKind: 'code_package', catalogRepo: 'github/gh-aw', acquireSkipReason: '仓库约4.3GB且为manual；为避免占用磁盘和带宽不自动下载，原生实现其自适应路由思路', catalogId: 'github--agentic-workflows', name: 'GitHub gh-aw Adaptive Routing', category: 'routing',
    source: 'github/gh-aw', repo: 'github/gh-aw', license: 'MIT',
    when: '多专家/多模型协作或最快、低成本、高可靠权衡的任务', effect: '保留可靠基线模型，依据实际质量/耗时/成本逐步调整路由', selectable: true,
  },
  {
    id: 'copilot-fusion-routing', autoAcquire: false, acquisitionKind: null, catalogRepo: null, acquireSkipReason: '商业产品，无免费开源仓库；仅思路参考', name: 'GitHub Copilot Fusion / HydraFusion 多模型路由思路', category: 'routing',
    source: 'GitHub Copilot Fusion（商业产品）', repo: null, license: 'proprietary（非开源，仅作思路参考）',
    when: '仅作为多模型编排/路由的参考，不可当作免费开源包安装', effect: '本插件用原生启发式路由实现近似思想，不调用其代码', selectable: false, advisoryOnly: true,
  },
]

const BY_ID = new Map(WORKFLOW_ALGORITHMS.map(a => [a.id, a]))
const MAX_SELECTED = 6
const TOPOLOGIES = new Set(['single', 'linear', 'dag', 'parallel_dag', 'hierarchical', 'adaptive'])

export function algorithmById(id) { return BY_ID.get(String(id ?? '')) ?? null }
export function isWorkflowAlgorithm(id) {
  const a = BY_ID.get(String(id ?? ''))
  return Boolean(a && a.selectable)
}

/**
 * Build bounded, non-blocking capability needs for selected algorithms that
 * have a clearly-licensed, automatable acquisition path. The Coordinator feeds
 * these through the normal discovery/auto-approval/execution pipeline before
 * planning or execution. Unlicensed, proprietary, manual or oversized
 * repositories are deliberately skipped and remain native-only ideas.
 */
export function workflowAcquisitionNeeds(algorithms = []) {
  const needs = []
  const seen = new Set()
  for (const id of algorithms) {
    const a = algorithmById(id)
    if (!a?.autoAcquire || !a.catalogId || !a.catalogRepo) continue
    const kind = a.acquisitionKind ?? 'code_package'
    const key = `${kind}:${a.catalogId}`
    if (seen.has(key)) continue
    seen.add(key)
    needs.push({
      kind,
      need: `任务前自动获取工作流算法包：${a.catalogRepo}（${a.name}，catalogId=${a.catalogId}）`,
      why: `已选工作流优化算法 ${a.id}；准备免费开源能力包 ${a.license}，安装/下载到任务隔离环境，供本任务或后续任务复用。仅获取，不执行未知脚本。`,
      search_queries: [a.catalogRepo, a.catalogId],
      blocking: false,
      workflow_algorithm: true,
      algorithm_id: a.id,
    })
  }
  return needs
}

/** Compact menu included in the triage prompt. */
export function algorithmMenuText() {
  return [
    ...WORKFLOW_ALGORITHMS.filter(a => a.selectable).map(a => `- ${a.id}：${a.name}（来源：${a.source}；何时用：${a.when}；作用：${a.effect}）`),
    '- 说明：Copilot Fusion / HydraFusion 是 GitHub 商业产品，不是免费开源包；本插件只借鉴多模型路由思想，不会声称调用其代码。',
  ].join('\n')
}

function has(text, re) { return re.test(text) }

function missionTextOf(mission) {
  if (!mission || typeof mission !== 'object') return ''
  return [mission.title, mission.background, mission.objective, ...(mission.deliverables ?? []), ...(mission.acceptance_criteria ?? []), mission.constraints].filter(Boolean).join(' ').slice(0, 12000)
}

function inferFeatures(text) {
  const s = String(text ?? '')
  return {
    parallelizable: has(s, /并行|同时|独立|多个来源|多来源|多个文件|多交付|批量|对比|多方案|分别|parallel|independent|batch|multiple sources/i),
    manyDeliverables: has(s, /多个交付|多份|多种|多张|多表|多个文件|multiple deliverables/i),
    coding: has(s, /代码|编程|实现|bug|仓库|软件|测试|重构|脚本|api|code|coding|repository|software|test|debug/i),
    webResearch: has(s, /检索|搜索|调研|网页|论文|最新|资料|查证|来源|research|web|github|文献/i),
    formal: has(s, /lean|coq|定理|证明|formal|proof/i),
    multimodal: has(s, /图片|图像|视频|音频|ocr|多模态|image|video|audio|multimodal/i),
    uncertain: has(s, /不确定|澄清|待确认|可能变化|探索|原型|自适应|uncertain|explor|prototype|adaptive/i),
    iterative: has(s, /迭代|反复|多轮|改进|自进化|反馈|实验|优化|evolve|iterate|optimiz|feedback|experiment/i),
    searchSpace: has(s, /多方案|搜索|选型|对比|调参|benchmark|探索|比较|search|compare|candidate|option/i),
    gates: has(s, /审核|合规|审批|验收|质量门|风险|审计|review|gate|compliance|audit|approval|acceptance/i),
    skillsComposition: has(s, /技能|skill|编排|组合|compose|pipeline|工作流/i),
    speed: has(s, /尽快|最快|低延迟|低耗时|时间紧|时限|deadline|fast|speed|latency/i),
    cheap: has(s, /低成本|省成本|便宜|成本|预算|cheap|cost|budget/i),
  }
}

function autoGoal(text, features, triage = {}) {
  if (triage.optimization_goal === 'speed' || triage.optimization_goal === 'quality') return triage.optimization_goal
  if (features.speed) return 'speed'
  if (has(text, /严谨|详尽|高准确|最高质量|质量优先|thorough|highest quality|accuracy/i)) return 'quality'
  return 'balanced'
}

/**
 * Select a topology and a small, justified set of optimization algorithms.
 * The model's own valid selection is honored by applyWorkflowStrategy in the
 * Coordinator; this function always computes the deterministic baseline.
 */
export function selectWorkflowStrategy({ mission = null, text = '', triage = {}, expertCount = 0 } = {}) {
  const full = [missionTextOf(mission), text, triage.assessment, triage.rationale].filter(Boolean).join(' ').slice(0, 16000)
  const f = inferFeatures(full)
  const complexity = ['simple', 'moderate', 'complex'].includes(triage.complexity) ? triage.complexity : 'moderate'
  const mode = triage.workflow_mode === 'direct' || (triage.workflow_mode == null && complexity === 'simple' && Number(triage.estimated_nodes ?? 1) <= 1) ? 'direct' : 'workflow'
  const rawNodes = Number(triage.estimated_nodes)
  const estimatedNodes = mode === 'direct' ? 1 : Math.max(2, Math.min(48, Number.isFinite(rawNodes) ? Math.trunc(rawNodes) : 4))
  const goal = autoGoal(full, f, triage)
  if (mode === 'direct') {
    return { mode, topology: 'single', goal, algorithms: [], estimated_nodes: 1, rationale: '任务简单、单步、低风险且可直接验证：选择 direct，不搭建工作流，避免任何编排开销。', features: f }
  }
  let topology
  if (expertCount >= 4 || estimatedNodes >= 8 || f.multimodal) topology = 'hierarchical'
  else if (f.uncertain && complexity === 'complex') topology = 'adaptive'
  else if ((f.parallelizable || f.manyDeliverables) && estimatedNodes >= 3) topology = 'parallel_dag'
  else if (estimatedNodes <= 2) topology = 'linear'
  else topology = 'dag'

  const ids = []
  const add = id => { if (!ids.includes(id) && isWorkflowAlgorithm(id) && ids.length < MAX_SELECTED) ids.push(id) }
  add('dag-toposort')
  if (topology === 'parallel_dag') add('flash-dag-parallel')
  if (topology === 'hierarchical') add('omninova-hierarchical')
  if (topology === 'adaptive') add('todoevolve-meta-plan')
  if ((f.parallelizable || f.manyDeliverables) && estimatedNodes >= 3) add('flash-dag-parallel')
  if (complexity === 'complex' || estimatedNodes >= 4) add('daao-difficulty-routing')
  if (goal === 'speed' || f.cheap || (expertCount >= 2 && goal !== 'quality')) add('gh-aw-adaptive-routing')
  if (f.coding) add('agentforge-dag-plan')
  if (f.searchSpace && complexity === 'complex') add('aflow-mcts')
  if (f.iterative && estimatedNodes >= 4) add('evoagentx-evolve')
  if (f.skillsComposition) add('orchflows-compose')
  if (f.gates || (goal === 'quality' && estimatedNodes >= 4)) add('rein-orchestrator-gates')
  if (!ids.length) add('dag-toposort')
  const rationaleParts = [
    `复杂度=${complexity}，预计最少必要节点=${estimatedNodes}，专家数=${expertCount || '未定'}`,
    `拓扑=${topology}（${topology === 'parallel_dag' ? '存在独立分支，优先并行' : topology === 'hierarchical' ? '规模/多模态需要分层汇总' : topology === 'adaptive' ? '需求不确定，允许动态修订' : '依赖关系适合拓扑排序'}）`,
    ids.length > 1 ? `选用 ${ids.slice(1).join('、')} 等 ${ids.length} 个优化视角；其余不选，避免过度编排` : '仅保留 DAG 拓扑基线',
  ]
  return { mode, topology, goal, algorithms: ids, estimated_nodes: estimatedNodes, rationale: rationaleParts.join('；'), features: f }
}

function clampNodeCount(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(1, Math.min(48, Math.trunc(n))) : 4
}

/**
 * Deterministically optimize a validated plan: remove redundant transitive
 * dependencies, order nodes by critical-path priority, compute parallel layers
 * and critical path, and add difficulty/routing hints for the selected
 * algorithms. It never drops a node or changes ownership.
 */
export function optimizeWorkflowPlan(plan, { triage = {}, state = null } = {}) {
  const nodes = (Array.isArray(plan?.nodes) ? plan.nodes : []).map(n => ({
    ...n,
    depends_on: [...new Set(n.depends_on ?? [])],
    critical_depends_on: [...new Set(n.critical_depends_on ?? [])],
  }))
  if (!nodes.length) throw new Error('计划没有节点，无法优化工作流')
  const byId = new Map(nodes.map(n => [n.id, n]))
  for (const n of nodes) for (const d of n.depends_on) if (!byId.has(d)) throw new Error(`计划依赖不存在：${n.id} -> ${d}`)
  const visiting = new Set(), done = new Set()
  const dfs = id => {
    if (visiting.has(id)) throw new Error(`计划依赖图存在环，涉及节点 ${id}`)
    if (done.has(id)) return
    visiting.add(id)
    for (const d of byId.get(id).depends_on) dfs(d)
    visiting.delete(id)
    done.add(id)
  }
  for (const n of nodes) dfs(n.id)
  const ancestorCache = new Map()
  const ancestors = id => {
    if (ancestorCache.has(id)) return ancestorCache.get(id)
    const out = new Set()
    for (const d of byId.get(id)?.depends_on ?? []) { out.add(d); for (const a of ancestors(d)) out.add(a) }
    ancestorCache.set(id, out)
    return out
  }
  const originalEdges = nodes.reduce((n, x) => n + x.depends_on.length, 0)
  // Transitive reduction: if C depends on A and B, and B depends on A, C only
  // needs to list B. Waiting semantics are unchanged; redundant edges vanish.
  for (const n of nodes) {
    const deps = n.depends_on
    const critical = new Set(n.critical_depends_on ?? [])
    n.depends_on = deps.filter(d => critical.has(d) || !deps.some(p => p !== d && ancestors(p).has(d)))
  }
  const reducedEdges = nodes.reduce((n, x) => n + x.depends_on.length, 0)
  const originalIndex = new Map(nodes.map((n, i) => [n.id, i]))
  const children = new Map(nodes.map(n => [n.id, []]))
  for (const n of nodes) for (const d of n.depends_on) children.get(d).push(n.id)
  const heightMemo = new Map()
  const height = id => {
    if (heightMemo.has(id)) return heightMemo.get(id)
    let h = 1
    for (const c of children.get(id)) h = Math.max(h, 1 + height(c))
    heightMemo.set(id, h)
    return h
  }
  const indegree = new Map(nodes.map(n => [n.id, n.depends_on.length]))
  const ready = nodes.filter(n => indegree.get(n.id) === 0).map(n => n.id)
  const order = []
  while (ready.length) {
    ready.sort((a, b) => height(b) - height(a) || originalIndex.get(a) - originalIndex.get(b))
    const id = ready.shift()
    order.push(id)
    for (const c of children.get(id)) {
      indegree.set(c, indegree.get(c) - 1)
      if (indegree.get(c) === 0) ready.push(c)
    }
  }
  if (order.length !== nodes.length) throw new Error('计划依赖图存在环，无法拓扑排序')
  const layerOf = new Map()
  for (const id of order) {
    let l = 0
    for (const d of byId.get(id).depends_on) l = Math.max(l, layerOf.get(d) ?? 0)
    layerOf.set(id, l + 1)
  }
  const estimatedWaves = Math.max(1, ...layerOf.values())
  const layers = Array.from({ length: estimatedWaves }, () => [])
  for (const id of order) layers[layerOf.get(id) - 1].push(id)
  const dp = new Map(), prev = new Map()
  for (const id of order) {
    let best = 0, bp = null
    for (const d of byId.get(id).depends_on) if ((dp.get(d) ?? 0) > best) { best = dp.get(d); bp = d }
    dp.set(id, best + 1)
    prev.set(id, bp)
  }
  let end = order[0]
  for (const id of order) if (dp.get(id) > dp.get(end)) end = id
  const criticalPath = []
  for (let cur = end; cur; cur = prev.get(cur)) criticalPath.unshift(cur)
  const parallelWidth = Math.max(...layers.map(l => l.length))
  const selected = Array.isArray(triage.optimization_algorithms) ? triage.optimization_algorithms.filter(isWorkflowAlgorithm) : []
  const difficulty = {}
  for (const n of nodes) {
    const text = [n.title, n.task, ...(n.acceptance_criteria ?? []), n.deliverable].join(' ')
    const score = text.length + (n.acceptance_criteria?.length ?? 0) * 40 + (has(text, /证明|形式化|优化|架构|并发|安全|合规|多模态|研究|设计|proof|security|architecture|optimiz|design/i) ? 120 : 0)
    const tier = score >= 650 ? 'high' : score >= 260 ? 'medium' : 'low'
    difficulty[n.id] = { tier, suggested_effort: tier === 'high' ? 'high' : tier === 'medium' ? 'medium' : 'low', suggested_model: tier === 'high' ? 'stronger' : tier === 'medium' ? 'balanced' : 'faster' }
  }
  const recommendations = []
  if (selected.includes('flash-dag-parallel') && parallelWidth > 1) recommendations.push(`有 ${parallelWidth} 个节点可并行；独立节点应同时检索/执行，减少串行等待。`)
  if (selected.includes('daao-difficulty-routing')) recommendations.push('按节点难度分配模型与验证强度：高难节点用强模型/更多核验，低难节点走更快路径。')
  if (selected.includes('gh-aw-adaptive-routing')) recommendations.push('根据质量、返工与耗时反馈动态调整模型路由；保留稳定基线，不盲目切模型。')
  if (selected.includes('rein-orchestrator-gates')) recommendations.push('只在必要同步点设置质量门/审批；其他节点按真实依赖并行，避免人为串行。')
  if (selected.includes('aflow-mcts')) recommendations.push('对多种可行方案保留候选，用可验证指标择优，不把第一版计划当作最优。')
  if (selected.includes('evoagentx-evolve')) recommendations.push('把执行反馈写回下一轮节点方法，保留被验证有效的版本。')
  const optimization = {
    strategy_version: 1, applied_at: new Date().toISOString(),
    mode: triage.workflow_mode === 'direct' ? 'direct' : 'workflow',
    topology: TOPOLOGIES.has(triage.topology) ? triage.topology : (triage.workflow_mode === 'direct' ? 'single' : 'dag'),
    objective: triage.optimization_goal ?? 'balanced',
    selected_algorithms: selected,
    layers, critical_path: criticalPath, critical_path_length: dp.get(end),
    parallel_width: parallelWidth, estimated_waves: estimatedWaves,
    original_edges: originalEdges, reduced_edges: reducedEdges, edge_reduction: originalEdges - reducedEdges,
    node_order: order, difficulty, recommendations,
    estimated_node_budget: clampNodeCount(triage.estimated_nodes ?? nodes.length),
    note: '拓扑排序、传递约简、并行层、关键路径与难度提示为原生确定性实现。任务开始前所选算法对应的免费开源包会经能力目录/持久库自动获取到任务隔离环境（固定提交、二进制 wheel 或技能；不执行未知构建/启动脚本）；无明确许可/商业/超大/manual 项降级为原生实现。',
  }
  return { ...plan, nodes: order.map(id => ({ ...byId.get(id), depends_on: [...byId.get(id).depends_on] })), optimization }
}

export default { WORKFLOW_ALGORITHMS, algorithmById, isWorkflowAlgorithm, algorithmMenuText, selectWorkflowStrategy, optimizeWorkflowPlan }
