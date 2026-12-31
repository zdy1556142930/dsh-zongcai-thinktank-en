/**
 * Zongcai Think Tank — DSH Host preset plugin.
 *
 * Registers twelve model-facing management tools. The current DSH agent is only
 * the task moderator. Real work and judgement happen in separate role agents
 * launched on the role's explicitly configured model route.
 */
import { Coordinator } from './lib/coordinator.mjs'
import { createDashboardHandler, DASHBOARD_PATH } from './lib/dashboard-http.mjs'
import { resolveLibraryDir } from './lib/library.mjs'

export const name = 'zongcai-thinktank-en'
export const inject = ['tools', 'subagents', 'workingDirectory', 'userQuestions']

const text = (description) => ({ type: 'string', description })
export const canonicalJson = (value) => JSON.parse(JSON.stringify(value))
const output = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['ok', 'message', 'data'],
    properties: {
      ok: { type: 'boolean' },
      message: { type: 'string' },
      data: { type: 'object', additionalProperties: true },
    },
  },
  render(_args, value) {
    return [{ type: 'text', text: `${value.message}\n\n${JSON.stringify(value.data, null, 2)}` }]
  },
}

function tool(name, description, properties, required, run) {
  return {
    name,
    description,
    host: 'independent',
    parameters: { type: 'object', additionalProperties: false, properties, ...(required.length ? { required } : {}) },
    output,
    async execute(args, exec) {
      const value = await run(args, exec)
      // Tool output is canonical lossless JSON. Optional summary fields are
      // commonly absent, so strip every undefined value at one boundary.
      return canonicalJson(value)
    },
  }
}

const teamShape = [
  'team_json is a JSON object string: {"leader": {role}, "experts": [{role}, ...]}.',
  'leader is required and its id must be "leader"; experts is the user-selected roster and must have at least 3 members (hard minimum >= 3); the President does not count toward the expert count.',
  'Each role object contains: role (role name), skills (non-empty string array), knowledge (non-empty string array), model: {provider, model, reasoning_effort?}; optional discipline, tech_stack, notes, and responsibilities.',
  'Every expert must have real assigned work; the user decides the number of experts and their models, and neither the program nor the President may silently reduce them. Never include API keys in the parameters.',
].join('\n')

export function apply(ctx, config = {}) {
  // DSH's Client module scanner only inspects top-level Loader entries. The
  // preset-scoped row below owns all Host tools, task state and the dashboard
  // API. A second top-level row with this reserved flag exists only so
  // client-modules can discover and serve this package's ./client bundle.
  // It must never create another Coordinator, capability library or route.
  if (config?.dashboardClientOnly === true) return

  // Plugin activation creates the persistent library at the package directory
  // by default, or at the user's explicit config/env path.
  const libraryDir = resolveLibraryDir({ config, env: process.env })
  const coordinator = new Coordinator(ctx, {
    ...config,
    capability: {
      ...(config.capability ?? {}),
      libraryDir,
      log: config.capability?.log ?? (message => { try { ctx.logger?.warn?.(`[zongcai-en] ${message}`) } catch { /* logging is best effort */ } }),
    },
  })
  // Starts only an unref'd timer; no disk, network or model work happens here.
  coordinator.evolution?.start({ isBusy: () => coordinator.controls.runs.size > 0 })
  const definitions = [
    tool(
      'zongcai_en_start',
      'Create a Zongcai Think Tank mission and validate the team roster. Use when the user explicitly asks the Zongcai Think Tank to complete a mission and the mission background and team configuration have been collected. Hard rules: there must be one leader; the user chooses the number of experts, with at least three (the President does not count as an expert). Every model route must already be registered in the local DSH. Returns mission_id and the next step.',
      {
        mission_json: text('JSON string of the mission object, containing at least title, background, and objective; include deliverables, acceptance_criteria, constraints, and attachments when available.'),
        team_json: text(teamShape),
        options_json: text('Optional JSON string: {"max_attempts":1-8 (default 2), "max_nodes":4-48 (default 24), "failure_policy":"continue|escalate" (default continue), "max_gap_reworks":0-3 (default 1), "max_parallel":"auto"|1-6 (default "auto": automatically compute initial concurrency from mission content, ready width, hardware guardrails, and provider quota; an explicit number is a hard upper bound while the initial window is still chosen automatically), "attempt_timeout_ms":30000-14400000 (default 1800000 = 30-minute hard timeout), "max_search_queries":0-50 (default 8), "max_fetched_pages":0-100 (default 20), "max_same_failure":0-6 (default 2; the circuit breaker trips when the same failure signature reaches the threshold; 0 disables), "evidence_cache":true|false (default true; BM25 + cosine / RRF / MMR cache), "model_cascade":[{"provider":"…","model":"…"}] (up to 4; first route selected by difficulty, upgrades selected by the rework UCB bandit), "auto_split_on_failure":true|false (default false; automatic HTN split when the breaker trips), "hedge_after_ms":0 or 20-1800000 (default 0 = off; launch a redundant backup if the first critical-path attempt is still running after this many milliseconds; the first to finish wins), "adaptive_rate_limit":true|false (default true, AIMD rate limiting), "saturation_queries":1-10 (default 2, VOI search saturation early stop), "max_low_score_reviews":0-6 (default 3, consecutive low-score early stop; 0 disables), "cheap_review_screen":true|false (default true, low-cost pre-screen), "bandit_routing":true|false (default true, UCB1 cascade routing), "auto_ceiling":1-6 (default 6, hard cap in auto mode), "provider_default_limit":1-6 (default 2, conservative initial window when a provider quota is unknown), "provider_limits":{"provider-id":1-6} (optional, per-provider concurrency limits), "language":"…"}.'),
      },
      ['mission_json', 'team_json'],
      (args, exec) => coordinator.start(args, exec),
    ),
    tool(
      'zongcai_en_routes',
      'List the model providers and model IDs currently registered in DSH (no keys, no generation). Use when you need to help the user choose models for the President or experts; recommend only provider/model combinations actually returned.',
      {}, [],
      (args, exec) => coordinator.listRoutes(args, exec),
    ),
    tool(
      'zongcai_en_leader',
      'Run one controlled stage of this mission\'s President (bound to leader.model). stage=triage: triage mission viability and first decide whether a workflow is needed: simple, single-step, low-risk missions that can be verified directly output workflow_mode=direct; otherwise workflow, planned with the minimum necessary nodes; stage=direct: for direct missions only, the President executes and delivers directly without building a DAG or multi-node workflow; stage=plan: output and validate the mission DAG (covering every expert and marking decisive prerequisites in critical_depends_on); stage=review: requires node_id; judge pass / pass_with_gaps / rework / reject / incomplete against the acceptance criteria; unavailable external data must not trigger endless rework; stage=adjudicate: after all nodes reach a terminal state (including passed_with_gaps, incomplete, or skipped), compare and adjudicate results, choosing only a node with actual results as the backbone; stage=synthesize: produce the final product from the adjudication and deliver it, including data gaps and unfinished/skipped items. The program enforces stage order. If the President reports a software capability gap, the program automatically searches the built-in catalog, GitHub, and the DSH plugin marketplace and generates an application; a blocking gap moves the state to awaiting_capability, which requires a user decision first.',
      {
        mission_id: text('The mission ID returned by zongcai_en_start.'),
        stage: { type: 'string', enum: ['triage', 'direct', 'plan', 'review', 'adjudicate', 'synthesize'], description: 'The President stage to execute now. Use direct only for simple missions, after triage decides; multi-step missions follow plan → execution/review → adjudicate → synthesize.' },
        node_id: text('Required for stage=review; the node ID to review, such as T1.'),
      },
      ['mission_id', 'stage'],
      (args, exec) => coordinator.controlled(args, exec, `President stage: ${args.stage ?? ''}`, 'leader', (a, e) => coordinator.leader(a, e)),
    ),
    tool(
      'zongcai_en_expert',
      'Dispatch a ready node to the expert specified in the plan (using that expert\'s bound model and tools), then wait for and save the actual result. Available only when mission status is executing, the node is pending or needs_rework, and all prerequisites are in terminal states; an incomplete prerequisite or data gap does not block non-critical successors, while an incomplete critical prerequisite causes this node to be skipped automatically. The expert performs real searches, calculations, or file writes. If the expert reports a software capability gap, the program automatically searches GitHub and the DSH plugin marketplace and generates a recommendation/application; a blocking gap pauses the flow for user approval, and the moderator cannot install it.',
      {
        mission_id: text('Mission ID.'),
        node_id: text('Node ID in the plan, such as T1. The plan determines the owner; experts cannot be replaced ad hoc.'),
      },
      ['mission_id', 'node_id'],
      (args, exec) => coordinator.controlled(args, exec, `Expert execution: ${args.node_id ?? ''}`, 'expert', (a, e) => coordinator.expert(a, e)),
    ),
    tool(
      'zongcai_en_decide',
      'Record the task originator\'s explicit decision on a mission revision; available only when status is awaiting_decision. Call only after the user has clearly expressed a decision in this turn or a recent reply; never treat silence, ambiguity, or your own suggestion as consent. effect=approve_revised agrees to continue with the proposed revision; proceed_original only when the President offered that option and the user insists on the original mission; needs_more_info pauses for more information; cancel cancels. Do not call repeatedly if the decision was already recorded automatically through an interactive choice.',
      {
        mission_id: text('Mission ID.'),
        effect: { type: 'string', enum: ['approve_revised', 'proceed_original', 'needs_more_info', 'cancel'] },
        user_statement: text('Summarize the task originator\'s actually expressed decision; preserve their qualifications.'),
      },
      ['mission_id', 'effect', 'user_statement'],
      (args, exec) => coordinator.controlled(args, exec, 'Record the user\'s mission decision', 'decision', (a, e) => coordinator.decide(a, e)),
    ),
    tool(
      'zongcai_en_allow_retry',
      'Record the task originator\'s explicit authorization for additional attempts only when a mission is paused because a node was blocked/rejected (status escalated, typically with failure_policy=escalate or on legacy missions). In the default continue mode, an incomplete node is recorded automatically and the mission continues, so this tool is not needed. The President or moderator must never add attempts on their own. Do not call when the user does not agree to additional attempts.',
      {
        mission_id: text('Mission ID.'),
        node_id: text('The ID of the blocked or rejected node.'),
        user_statement: text('The task originator\'s exact words or faithful summary explicitly agreeing to continue or add attempts.'),
        extra_attempts: { type: 'integer', description: 'Number of additional attempts, 1–5, default 1.' },
      },
      ['mission_id', 'node_id', 'user_statement'],
      (args, exec) => coordinator.controlled(args, exec, 'Record the user\'s authorization for additional attempts', 'retry', (a, e) => coordinator.allowRetry(a, e)),
    ),
    tool(
      'zongcai_en_advance',
      'Automatically and continuously advance node dispatch, hard budgets, review, and rework within the same mission: review submitted work first; when multiple nodes are ready, prioritize by critical path (CPM/HEFT list scheduling); automatically compute effective concurrency from mission content, hardware, and providers (max_parallel accepts auto or a numeric hard cap) and invoke expert roles concurrently; merge state serially as they finish, then review one by one; a single attempt that reaches attempt_timeout_ms is forcibly terminated by the host and recorded as failed; the same failure signature reaching max_same_failure trips the breaker (with optional automatic HTN split); when rework is required and budget remains, dispatch again automatically and escalate models per model_cascade; critical-path first attempts may use hedged backup attempts. Incomplete nodes, data gaps, and exhausted rework are recorded with reasons and the flow continues with other executable nodes; successors with failed critical dependencies are skipped automatically. By default it stops only for a pending user decision, pending manual capability approval, pause, cancellation, delivery, or step budget. It must never bypass any approval, evidence, or quality gate, or be used to create a new mission.',
      {
        mission_id: text('Mission ID.'),
        max_steps: { type: 'integer', description: 'Optional: maximum number of steps to execute automatically in this call (each expert dispatch or President review counts as 1 step), 1–60, default 12.' },
      },
      ['mission_id'],
      (args, exec) => coordinator.controlled(args, exec, 'Automatically advance the mission', 'auto', (a, e) => coordinator.advance(a, e)),
    ),
    tool(
      'zongcai_en_capability_decide',
      'Record and execute the task originator\'s decision on a capability application that was not auto-approved. Python binary wheels from a trusted domestic PyPI mirror and clearly licensed GitHub skill packages are automatically approved and installed in isolation under a policy the user has pre-authorized; this tool is not needed for those. This tool handles only applications that still require manual approval (for example DSH plugins, model APIs, Node packages, source/manual installation, unclear source or licensing, or failed automatic installation). action=approve: after the user explicitly approves the selected candidate, the program executes according to type: DSH plugins are installed via DSH\'s native plugin manager; skills are downloaded from a fixed GitHub commit and installed into the current workspace at .dsh/skills; code packages install only binary wheels/npm into the mission-isolated runtime or download and extract into mission-isolated vendor, without executing source build scripts; model APIs still require manual user integration. Each successfully installed/downloaded open-source capability is also copied to the plugin\'s persistent capability library (by default capability-library in the plugin directory, or a directory specified by user config/environment), with provenance, version, license, and a SHA-256 integrity manifest; similar future missions verify and reuse it automatically. action=reject: do not download or install. action=confirm_installed: the user explicitly says it has been manually installed/integrated or is now available after a restart; record that and unblock. Call only after the user explicitly expresses a decision; never approve on your own or choose for the user. When candidate_id is omitted, use the recommended candidate; if the user chose a different candidate, pass its ID.',
      {
        mission_id: text('Mission ID.'),
        application_id: text('Automatically generated capability application ID, such as APP-001, from zongcai_en_status / stage-return capabilities.applications.'),
        action: { type: 'string', enum: ['approve', 'reject', 'confirm_installed'], description: 'The user\'s decision. Approval immediately triggers the corresponding download/install or manual step.' },
        user_statement: text('The task originator\'s exact words or faithful summary of the decision, approval scope, or completed manual step.'),
        candidate_id: text('Optional candidate ID (such as C1 or C2); pass only when the user explicitly chose it. Omit to indicate the user agrees to the system-recommended candidate.'),
      },
      ['mission_id', 'application_id', 'action', 'user_statement'],
      (args, exec) => coordinator.controlled(args, exec, `Capability application: ${args.action ?? ''}`, 'capability', (a, e) => coordinator.decideCapability(a, e)),
    ),
    tool(
      'zongcai_en_catalog_search',
      'Offline search of the Zongcai Think Tank\'s built-in Research Catalog of Free and Open-Source Capabilities: recommend matching code packages, skill packages, DSH plugins, or reference materials by mission type/need keywords, returning license, official GitHub link, categories, match rationale, caveats, and proposed installation mode (isolated Python wheel / isolated npm package / SKILL.md / DSH plugin / source download / manual installation). It downloads, installs, and runs nothing. Matching capabilities of the same kind that have already been approved and saved in the plugin\'s persistent capability library are prioritized for automatic reuse during mission capability search; this query only displays the research catalog. Use it before starting, or with mission keywords, to assess available capabilities; actual acquisition must be requested through a capability gap reported by a role during the mission, with an approval application generated and executed only after explicit user approval.',
      {
        query: text('Capability need or type keywords for the mission, for example "PDF OCR tables", "editable PPT for a research group meeting", "finite element structural analysis", "CFD OpenFOAM", "Lean 4 theorem proving", or "vLLM deployment".'),
        kind: { type: 'string', enum: ['code_package', 'skill', 'dsh_plugin', 'reference'], description: 'Optional; normally defaults to code_package. Queries containing awesome/selfhosted/list/benchmark are automatically treated as reference read-only searches. skill = installable SKILL.md skill package; dsh_plugin = DSH plugin; reference = read-only leads for research benchmarks, Awesome lists, conditional or unclear licenses (never auto-installable).' },
        mission_id: text('Optional mission ID. When provided, the mission\'s goal/deliverable keywords are added to the matching context locally only (they are not sent as GitHub search terms).'),
        limit: { type: 'integer', description: 'Optional number of results to return, 1–20, default 8.' },
      },
      ['query'],
      (args, exec) => coordinator.catalogSearch(args, exec),
    ),
    tool(
      'zongcai_en_status',
      'Read Zongcai Think Tank mission status, node progress, review feedback, automatic capability search results and applications (capabilities), items awaiting user decisions, and next_actions. Call it before starting a new round of tool calls if you are unsure what step to take. Omit mission_id to get the most recently updated mission in the current workspace.',
      { mission_id: text('Optional mission ID.') },
      [],
      (args, exec) => coordinator.status(args, exec),
    ),
    tool(
      'zongcai_en_workflow_strategy',
      'Recommend a workflow execution path (direct or workflow), topology (single/linear/dag/parallel_dag/hierarchical/adaptive), optimization goal, and 2–6 applicable open-source-inspired algorithms based on mission type, requirements, and complexity (dag-toposort/Flash DAG parallelism, DAAO difficulty routing, AFlow search, EvoAgentX evolution, TodoEvolve meta-planning, AgentForge strict DAG, OmniNova hierarchy, Orchflows composition, Rein quality gates, gh-aw adaptive routing, etc.). This tool is read-only; before the mission starts, the host automatically acquires the free and open-source packages corresponding to the selected algorithms (persistent library first; unlicensed, commercial, or oversized items degrade to native implementations). Use it before starting with task, or with mission_id for an existing mission. triage automatically validates/completes the algorithm selection; the plan phase performs topological sorting, transitive dependency reduction, and parallel-layer/critical-path/difficulty hints; it never bypasses acceptance, approval, or safety gates.',
      {
        task: text('Optional: mission text, goal, or delivery requirements; use either this or mission_id.'),
        mission_id: text('Optional: an existing mission ID; its content and triage results will be used.'),
        workflow_mode: { type: 'string', enum: ['direct', 'workflow'], description: 'Optional: force evaluation as direct/workflow; inferred automatically when omitted.' },
        complexity: { type: 'string', enum: ['simple', 'moderate', 'complex'], description: 'Optional: mission complexity.' },
        estimated_nodes: { type: 'integer', description: 'Optional: estimated minimum necessary node count, 1–48.' },
        optimization_goal: { type: 'string', enum: ['speed', 'balanced', 'quality'], description: 'Optional: fastest completion / balanced / highest quality.' },
      },
      [],
      (args, exec) => coordinator.workflowStrategy(args, exec),
    ),
    tool(
      'zongcai_en_evolve',
      'View or trigger the Zongcai Think Tank\'s native self-evolution engine (by default it runs automatically only when the computer is idle and CPU/memory usage is low). action=status shows idle scheduling, resource thresholds, historical experience statistics, current rules, snapshots, and update status; run immediately performs one low-resource statistical optimization (updates only local method prompts, not code); check_update checks the local dist or update manifest (ZONGCAI_EN_UPDATE_URL); stage_update downloads, verifies SHA-256, and runs doctor and the full test suite without replacing anything yet; apply_update applies a verified update (requires an explicit user request and a DSH restart afterward); rollback restores the most recent source backup; rollback_profile restores the previous version of self-evolution rules; kit shows the built-in self-evolution capability kit registry (external repositories are installed on demand or used as reference, and do not start on activation). Experience records only mission statistics, never content or keys. apply_update/rollback overwrite plugin source code and may be called only at the user\'s explicit request.',
      {
        action: { type: 'string', enum: ['status', 'run', 'check_update', 'stage_update', 'apply_update', 'rollback', 'rollback_profile', 'kit'], description: 'The self-evolution action to execute.' },
      },
      ['action'],
      (args, exec) => coordinator.evolve(args, exec),
    ),
  ]
  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition))
  }
  ctx.effect(() => () => coordinator.evolution?.stop())
  // Optional Web carrier: base/headless profiles have no webServer and keep
  // working. cordis inject waits for the carrier and owns the route's lifecycle.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], webCtx => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact', path: DASHBOARD_PATH, auth: 'required', handler: createDashboardHandler(coordinator),
      }))
    })
  }
}
