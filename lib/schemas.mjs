/**
 * JSON Schemas passed to DSH's native structured-output capture for each role
 * invocation. They constrain the transport shape only; semantic validation and
 * stage gating stay in validation.mjs / coordinator.mjs.
 */
const str = (description) => ({ type: 'string', ...(description ? { description } : {}) })
const obj = (properties = {}, required = []) => ({ type: 'object', additionalProperties: true, properties, ...(required.length ? { required } : {}) })
const arr = (items, description) => ({ type: 'array', items, ...(description ? { description } : {}) })
const strArr = (description) => arr({ type: 'string' }, description)
const objArr = (description) => arr({ type: 'object', additionalProperties: true }, description)

// A software capability gap. The host searches GitHub and the configured DSH
// plugin market as soon as a role returns one; roles never install anything.
const capabilityNeedSchema = obj({
  kind: { type: 'string', enum: ['code_package', 'skill', 'dsh_plugin', 'model_api'], description: '缺少的软件能力类型' },
  need: str('需要什么能力（简短描述）'),
  why: str('为什么任务需要、影响什么'),
  search_queries: strArr('1–3 条只含通用能力关键词的检索词；不要放客户名、隐私、密钥或任务机密'),
  blocking: { type: 'boolean', description: '是否不补齐该能力就无法可靠继续当前阶段/节点' },
}, ['kind', 'need', 'why', 'search_queries', 'blocking'])
const capabilityNeeds = arr(capabilityNeedSchema, '发现软件能力缺口时填写；没有则写 []。主机将自动搜索并生成申请。')

export const TRIAGE_SCHEMA = obj({
  verdict: { type: 'string', enum: ['proceed', 'revise', 'clarify', 'cancel'] },
  workflow_mode: { type: 'string', enum: ['direct', 'workflow'], description: '先判断任务复杂度：simple/low-risk 单步任务选 direct；需分解/依赖/多步核验选 workflow' },
  complexity: { type: 'string', enum: ['simple', 'moderate', 'complex'] },
  estimated_nodes: { type: 'integer', minimum: 1, maximum: 48 },
  workflow_rationale: str(),
  topology: { type: 'string', enum: ['single', 'linear', 'dag', 'parallel_dag', 'hierarchical', 'adaptive'], description: '工作流拓扑；direct 为 single' },
  optimization_goal: { type: 'string', enum: ['speed', 'balanced', 'quality'] },
  optimization_algorithms: strArr('从提示词菜单选择的 2–6 个真正适用的算法 id；direct 为空数组，禁止全选'),
  optimization_rationale: str(),
  assessment: str(),
  rationale: str(),
  issues: objArr(),
  assumptions: strArr(),
  recommended_changes: strArr(),
  proposed_charter: obj(),
  user_options: arr(obj({ label: str(), description: str(), effect: { type: 'string', enum: ['approve_revised', 'proceed_original', 'needs_more_info', 'cancel'] } }, ['label', 'effect'])),
  capability_needs: capabilityNeeds,
}, ['verdict', 'workflow_mode', 'complexity', 'estimated_nodes', 'workflow_rationale', 'topology', 'optimization_goal', 'optimization_algorithms', 'optimization_rationale', 'assessment', 'rationale', 'issues', 'assumptions', 'recommended_changes', 'user_options', 'capability_needs'])

const nodeSchema = obj({
  id: str(),
  title: str(),
  phase: str(),
  owner: str(),
  task: str(),
  depends_on: strArr(),
  deliverable: str(),
  acceptance_criteria: strArr(),
  milestone_checkpoints: strArr(),
  technical_guidance: str(),
}, ['id', 'title', 'owner', 'task', 'depends_on', 'deliverable', 'acceptance_criteria'])

export const PLAN_SCHEMA = obj({
  restated_goal: str(),
  strategy: str(),
  quality_weights: obj(),
  nodes: arr(nodeSchema),
  capability_needs: capabilityNeeds,
}, ['restated_goal', 'strategy', 'quality_weights', 'nodes', 'capability_needs'])

export const EXPERT_RESULT_SCHEMA = obj({
  summary: str(),
  content: str(),
  evidence: objArr(),
  artifacts: objArr(),
  limitations: strArr(),
  unresolved: strArr(),
  self_check: strArr(),
  requests: strArr(),
  capability_needs: capabilityNeeds,
}, ['summary', 'content', 'evidence', 'artifacts', 'limitations', 'unresolved', 'self_check', 'requests', 'capability_needs'])

export const REVIEW_SCHEMA = obj({
  verdict: { type: 'string', enum: ['pass', 'rework', 'reject'] },
  score: { oneOf: [{ type: 'number' }, { type: 'null' }] },
  criteria_results: objArr(),
  strengths: strArr(),
  defects: strArr(),
  required_changes: strArr(),
  feedback: str(),
  capability_needs: capabilityNeeds,
}, ['verdict', 'criteria_results', 'strengths', 'defects', 'required_changes', 'feedback', 'capability_needs'])

export const ADJUDICATION_SCHEMA = obj({
  rubric: objArr(),
  candidate_assessments: objArr(),
  backbone: str(),
  adopted: objArr(),
  rejected: objArr(),
  conflicts: objArr(),
  unresolved_risks: strArr(),
  synthesis_brief: str(),
  capability_needs: capabilityNeeds,
}, ['candidate_assessments', 'backbone', 'adopted', 'rejected', 'conflicts', 'unresolved_risks', 'synthesis_brief', 'capability_needs'])

export const SYNTHESIS_SCHEMA = obj({
  title: str(),
  executive_summary: str(),
  final_markdown: str(),
  artifacts: objArr('若直接执行或综合阶段生成了文件，列出实际产物相对路径与说明'),
  source_map: objArr(),
  unresolved_risks: strArr(),
  quality_statement: str(),
  verification: arr({ type: 'string' }),
  capability_needs: capabilityNeeds,
}, ['title', 'executive_summary', 'final_markdown', 'source_map', 'unresolved_risks', 'quality_statement', 'capability_needs'])
