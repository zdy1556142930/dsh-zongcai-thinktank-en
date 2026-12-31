# Zongcai Thinktank · User Manual

**Applies to: DeepSeek Harness 0.4-series interfaces; no hard `engines.dsh` gate is declared.**

> Zongcai Thinktank is a multi-model expert-team task system inside DeepSeek Harness (DSH). One President and several experts collaborate through a controlled process — "triage → plan → execute/review → adjudicate → synthesise and deliver" — on professional work that needs multiple perspectives, evidence and cross-validation.

## 1. Product positioning

Zongcai Thinktank is not a general chat template and not a simple "multi-agent chat"; it is a task execution and governance plugin installed in DSH. The session moderator does no professional work itself — it collects requirements, calls controlled tools, relays results and presents files. The President and experts are real role models independently bound to provider/model routes, and different models may handle different nodes of one mission. The Host program maintains mission state, the DAG, review and rework, capability approval, file archives and final-artifact validation. Every mission has at least one President and three experts (the President is not counted among the experts), each configured with a role, skills, knowledge background and model. The plugin does not provide models; final quality depends on the configured models, tools, data permissions and real-world acceptance.

### 1.1 Choosing between Zongcai Thinktank and Tezhan Vanguard

| Dimension | Zongcai Thinktank | Tezhan Vanguard |
|---|---|---|
| Role structure | One President plus at least three experts | One special-operations expert |
| Review method | The President reviews expert nodes, enabling multi-model cross-validation | The same expert self-checks; no independent review |
| Strengths | Multiple perspectives, multiple models, dissent and comparative adjudication; suited to high-value tasks, conflicting evidence or independent review | Low coordination overhead, short flow and lower cost; suited to a single well-defined specialist task |
| Trade-off | At least four role calls; higher cost and coordination | No independent review; complex or conflicting tasks need external scrutiny |

## 2. Core capabilities

| Capability | Description |
|---|---|
| Mission triage and dual path | Checks goal, scope, deliverables, acceptance criteria, constraints and risks. Simple single-step tasks go `direct` without a multi-node flow; multi-step tasks needing evidence or cross-validation go through a `workflow` DAG. An unreasonable mission gets revision advice and a user decision |
| Multi-model role collaboration | The President and each expert can bind different provider/model routes; one team may use different models at different nodes |
| Controlled DAG and critical path | Dependency validation, cycle detection, critical-dependency marking, topological sort, transitive reduction, parallel layers, critical path and difficulty estimation |
| Real execution | Experts can search, fetch web pages, read materials, run code/commands, and generate files and spreadsheets rather than only writing advice |
| Quality gates and per-node review | Pass, pass with gaps, rework, reject or incomplete; repeated defects trip a breaker, and "not comprehensive enough" is not a reason for endless searching |
| Data-gap and failure tolerance | Missing external data may be delivered as a disclosed gap; ordinary dependencies do not stop downstream work, and only failed critical dependencies skip downstream nodes |
| Comparison and adjudication | After all nodes are terminal, selects a backbone from nodes with real results, absorbs useful points from other nodes, and handles conflicts and unresolved risks |
| Synthesis and artifact validation | Produces the main deliverable, adjudication/synthesis record, source mapping and manifest; verifies files exist and appends gap records automatically |
| Search, crawler and download priority | Built-in catalog of 852 entries (742 free/open-source); research, crawler and page-download tasks prioritise search/fetch packages and skills; discovery proceeds through persistent library → catalog → GitHub/plugin market |
| Safe capability installation | License/type/pinned-commit filtering, task-isolated installs, automatic approval for clearly licensed wheels and skills, explicit approval for higher-risk types |
| Long-task efficiency | Task profiling and hardware guards, provider-level AIMD auto-concurrency, 30-minute hard per-attempt timeout, retrieval budgets, evidence cache, failure breaker, model cascade, optional HTN split and hedged attempts |
| Dashboard, archive and evolution | Progress/DAG/live activity with pause, resume, interrupt, abort, adjust and in-place reassignment; full mission audit archive; statistics-only self-evolution with snapshot rollback |

## 3. Domains, disciplines, professions and tasks

### 3.1 Disciplines and industry directions

| Discipline/industry group | Specific directions | Typical tasks |
|---|---|---|
| Natural sciences, mathematics and life-health research | Mathematics, physics, chemistry, astronomy, earth/environmental sciences, materials and life sciences; clinical research, pharmacy, public health, nursing, bioinformatics, medical devices | Literature reviews, formula derivation and checking, data interpretation, experiment comparison, simulation analysis, scientific writing, study design, risk lists, patent/regulatory research; does not replace diagnosis or prescriptions |
| Engineering, technology and digital | Mechanical, electrical/electronic, computer, software, communications, civil, chemical, aerospace, energy, materials, biomedical, robotics and industrial engineering; data science, machine learning, AI, knowledge engineering, information security | Technology selection, architecture and interface design, code review, test plans, failure analysis, process comparison, simulation plans, engineering reports, data-analysis reports, model/agent evaluation, RAG and workflow design, benchmarks |
| Economics, finance, management, law and policy | Economics, finance, accounting, business administration, management science, supply chain, marketing, human resources; law, compliance, public administration, policy research, IP and patents | Industry/market research, company and competitor analysis, due diligence, financial-modelling support, strategy and operations plans, business plans, investment-committee materials, contract risk lists, policy comparison, compliance gaps, patent search, prior-art analysis and drafting assistance; does not replace a licensed legal opinion |
| Social sciences, humanities, industry and public services | Sociology, psychology, education, communication, history, philosophy, literature, linguistics, art and design; manufacturing, energy, transport, agriculture, construction, retail, healthcare operations, education management, government and industrial parks | Survey and questionnaire design, qualitative coding, curriculum design, content planning, translation/rewriting, cultural comparison, design research, process diagnosis, supplier/solution comparison, standards comparison, training material, risk and emergency plans, knowledge-base construction |

### 3.2 Common professional roles

Researchers, engineers, architects, technical leads, product managers, data analysts, consultants, industry/market analysts, investment and financial analysts, legal/compliance staff, patent engineers, doctors/pharmacists/nursing researchers, teachers and trainers, editors/journalists, marketing and brand staff, project managers, supply-chain and operations staff, policy researchers, knowledge-base and content operations staff.

### 3.3 Fit by task type

| Fit | Tasks |
|---|---|
| High fit | Industry/market/competitor/policy research; multi-source evidence reviews; technical and commercial due diligence; option comparison and decision memos; architecture/test/code review; white papers, reports, slides and spreadsheets; patent search and prior-art analysis; courses and training material; data analysis and experiment-design support; knowledge-base/research-workflow design |
| Conditional | CAE/CFD/FEA, multi-physics, battery, materials and chemistry calculation; CAD/CAE/EDA/PLC automation; 5G/6G/SDR simulation; Lean/Coq formalisation; bioinformatics and medical research; production code changes and deployment. These require the corresponding solver, licence, GPU, data, test environment or professional engineering review |
| Not suitable solo | Real-time control of production equipment, power grids, aircraft, medical devices, autonomous vehicles or trading systems; final legal, medical, audit, investment, securities or patent opinions requiring a licensed signatory; "guaranteed accuracy" without data and tools; unauthorised commercial software, cracking tools or pirated data; independent third-party certification or compliance sign-off |

### 3.4 Advantages over a single plugin-market plugin or a single GitHub package

| Dimension | Single tool/plugin in the plugin market | Single code package on GitHub | Zongcai Thinktank / Tezhan Vanguard |
|---|---|---|---|
| Problem solved | Usually one specific function, such as search, document conversion, browser or OCR | Usually a library, SDK, service or algorithm implementation | Organises the whole task: triage, planning, division of labour, execution, review, rework, adjudication and delivery |
| Organisation | The user assembles a toolchain by hand | A developer or agent writes scripts to call it | The Host enforces the DAG, state machine, dependencies, node acceptance and terminal states |
| Roles and models | Mostly one model/agent or a product's built-in flow | Not responsible for multi-role collaboration | The President and experts (or a single expert in the other plugin) bind real models; model or expert can change at node level |
| Quality mechanism | Each plugin decides its own; gates are not unified | A library provides capability, not task-level governance | Unified node review, data gaps, failure breaker, repeated-defect early stop, cheap pre-screening, final gap disclosure and artifact validation |
| Evidence and audit | Often only call logs or final text | Logs and tests must be built separately | Each node saves prompt, results, evidence, review, attempts, route, duration, errors and operation ledger |
| Capability selection | The user finds and configures plugins | The user finds repos, installs dependencies and writes scripts | Built-in offline catalog of 852 entries; prefers the local library/catalog and falls back to GitHub/plugin market only when needed; records source, licence and pinned commit |
| Safety boundary | Depends on each plugin; may need extra accounts or keys | May run arbitrary install scripts | DSH-native permissions and key management; isolated installs; no unknown build scripts; approval by licence/type/pinned commit |
| Cross-domain combination | Requires multiple plugins; unified delivery is hard | The user must chain several libraries | Combines documents, retrieval, crawling, scientific computing, Office, code and design into one accepted deliverable; portable ZIP, mission directory and persistent library keep it portable |

**They are not replacements for each other.** Plugin-market tools and GitHub packages are "capability parts"; this plugin is the "task organisation and quality-governance layer". It can discover, approve, install and invoke those parts as a mission requires, then connect them through nodes, evidence, review and a delivery archive into one traceable mission.

## 4. Prerequisites

1. Install and run DeepSeek Harness; the plugin targets DSH 0.4-series interfaces.
2. Configure real model credentials in DSH **Settings → Models/Providers**. Never send API keys in chat or write them into mission files.
3. For online retrieval, configure DSH's search/fetch services; ensure connectivity when using mirrors or restricted networks.
4. Experts need real `provider/model` combinations returned by `zongcai_en_routes`; choose a workspace that permits reading and writing (project files, mission archives and installed skills live there).
5. Optional: install Python/Node runtimes for task-isolated wheel/npm capabilities. The plugin does not modify system Python or global Node.

## 5. Installation and start

### 5.1 Install from a local directory

1. Place the `zongcai-thinktank-en` folder in a stable directory (not a temporary one).
2. In DSH, open **Plugins → Add plugin → Local directory**, select the folder, install and enable it.
3. Equivalently, use DSH's native `plugin_manager.install_bundle` with that folder's absolute path. The package name is `@local/dsh-zongcai-thinktank-en`.
4. If DSH asks for a restart, or the current session still uses cached code, fully restart DSH once.
5. Create a new session and select the **Zongcai Thinktank** preset (`zongcai-en`) in the mode menu.

### 5.2 Start from the portable ZIP

The portable archive contains `zongcai-thinktank-en/`, `SHA256SUMS.txt`, `portable-info.json` and `START-HERE-dsh-portable.md`. Verify the file hashes, then install the `zongcai-thinktank-en` folder as above. The archive does not contain DSH, API keys, login state, caches, mission data or runtime plugin data.

### 5.3 Status check

- Confirm on the Plugins page that **Zongcai Thinktank** is enabled.
- In a new `zongcai-en` session, have the moderator call `zongcai_en_routes` or `zongcai_en_status`.
- If a model cannot be called, check DSH provider credentials, model IDs and network connectivity.
- Optional offline preflight: from the package directory run `node scripts/doctor.mjs` (package identity, bundle patch, presets, catalog, docs, skill and module loading); it does not test live model credentials. See [Verification.md](Verification.md).

## 6. Quick start

### 6.1 Tell the moderator your task and team

Provide, in natural language: the mission title, background and objective; deliverables, acceptance criteria, constraints and available materials; your chosen number of experts (at least 3) and each expert's role, skills and knowledge/subject/technology background; and the `provider/model` for the President and each expert (optionally `reasoning_effort`).

> Use Zongcai Thinktank to research a "2027 market-entry strategy for battery swapping in new-energy commercial vehicles". I need three experts — industry research, financial modelling, and compliance and risk — and the strongest model for the President. First call `zongcai_en_routes` to list local models, then confirm the roster with me.

If you do not know the local models, say "list the available models first" and let the moderator call `zongcai_en_routes`. The number of experts, model routes and team membership must be confirmed by you; the program or President must not reduce them unilaterally.

### 6.2 Create the mission

The moderator calls `zongcai_en_start({mission_json, team_json, options_json?})`. `mission_json` is the mission object as a string (at least `title`, `background` and `objective`; recommended: `deliverables`, `acceptance_criteria`, `constraints`, `attachments`). `team_json` is `{"leader":{...},"experts":[{...},...]}`. `options_json` is optional: `max_attempts` 1–8 (default 2); `max_nodes` 4–48 (default 24); `failure_policy` (`continue` default / `escalate` strict); `max_gap_reworks` 0–3 (default 1); `max_parallel` (`auto` default, or 1–6 hard cap); `auto_ceiling` 1–6 (default 6); `provider_default_limit` 1–6 (default 2); `provider_limits` (`{provider: 1-6}`); `attempt_timeout_ms` 30000–14400000 (default 30 minutes); `max_search_queries` 0–50 (default 8); `max_fetched_pages` 0–100 (default 20); `max_same_failure` 0–6 (default 2); `evidence_cache` (default true); `adaptive_rate_limit` (default true); `saturation_queries` 1–10 (default 2); `max_low_score_reviews` 0–6 (default 3); `cheap_review_screen` (default true); `bandit_routing` (default true); `model_cascade` (up to 4 routes); `auto_split_on_failure` (default false); `hedge_after_ms` (0 or 20–1800000, default 0); `language`.

Each role in `team_json` must include at least `role`, `skills`, `knowledge` and `model`; optional fields are `discipline`, `tech_stack`, `notes` and `responsibilities`. The President's id is fixed as `leader`. Expert ids begin with a letter and cannot be `leader`. Key fields are not accepted and must not be passed.

### 6.3 How to move forward

After creating the mission, the moderator calls `zongcai_en_leader stage="triage"`. Then follow `next_actions` from `zongcai_en_status`; when unsure, check status first:

- `ready_for_direct` → `zongcai_en_leader stage="direct"`; `ready_for_plan` → `zongcai_en_leader stage="plan"`.
- `executing` → prefer `zongcai_en_advance`; when necessary, single-step with `zongcai_en_expert` / `zongcai_en_leader stage="review"`.
- `ready_for_adjudication` → `zongcai_en_leader stage="adjudicate"`; `adjudicated` → `zongcai_en_leader stage="synthesize"`.
- `delivered` → use `present` to deliver the files.

## 7. Workflow

### 7.1 State backbone

```text
intake → triage
  ├─ awaiting_decision (mission revision / clarification / cancellation decided by the user)
  ├─ ready_for_direct → direct → delivered (simple single-step, no plan/DAG)
  └─ ready_for_plan
        → [pre-mission automatic acquisition of selected algorithm packages]
        → plan → executing
              ↕ review / rework / blocked
              → awaiting_capability (blocking capability needs approval)
              → paused (user pause)
              → ready_for_adjudication
              → adjudicate → adjudicated
              → synthesize → delivered
```

Exceptional branches also include `escalated` (waiting for the user to approve extra attempts), `cancelled` and `paused`.

### 7.2 Stage 1: rationality triage

The President reviews the brief for completeness, feasibility, contradictions, cost and risk, then outputs `verdict` (`proceed / revise / clarify / cancel`), `workflow_mode`, `complexity`, `estimated_nodes`, `workflow_rationale`, `topology`, `optimization_goal`, `optimization_algorithms` (2–6) and `optimization_rationale`.

- `direct`: simple, single-step, low-risk and directly self-verifiable; node count is 1, the algorithm array is empty, and **no DAG or multi-node workflow is built**.
- `workflow`: needs decomposition, dependencies, multiple deliverables or cross-verification; node count is the minimum necessary.
- If `verdict` is not `proceed`, the mission stays in `awaiting_decision` until the user decides explicitly. Silence is never treated as consent.

### 7.3 Stage 2: capability and algorithm preparation

Before planning, the Host automatically acquires free/open-source capability packages for the selected workflow algorithms: match the persistent capability library first (a hit that passes integrity verification is reused directly); otherwise search the built-in catalog; for clearly licensed, automatable packages acquire them task-isolated — Python binary wheels into the mission directory, `SKILL.md` copied into the workspace skill directory, fixed-commit source into task-isolated vendor storage. Never execute unknown build, install or startup scripts. Packages without a clear licence, commercial products, oversized repositories (for example the roughly 4.3 GB gh-aw) and manual-install items are not downloaded automatically; native implementations are used instead.

This automatic acquisition applies only to free/open-source packages for selected workflow algorithms. **Other software/plugin/model-API/Node-package capability gaps still follow the approval gate.** Set `workflowAcquisition: false` in plugin configuration to disable it. If the President or an expert reports a blocking software capability gap, the mission enters `awaiting_capability`; the moderator presents candidates, sources, licences, installation methods and risks, and you decide via `zongcai_en_capability_decide` (approve, reject or confirm manual completion). Preapproved Python binary wheels and clearly licensed GitHub skill packages may be installed automatically; the free/open-source packages for selected workflow algorithms are already authorised by the user's request for this mission.

### 7.4 Stage 3: planning

When the state is `ready_for_plan`, the President generates the mission DAG. Each node has an id, title, `owner`, task, deliverable, acceptance criteria, `depends_on` and `critical_depends_on`. `owner` must be an expert in the team; every expert must own at least one substantively deliverable node; missing dependencies, self-dependency and dependency cycles are rejected.

`depends_on` expresses execution order and context sources. `critical_depends_on` must be a subset of `depends_on` and marks only "the node cannot meaningfully continue if this predecessor does not finish" dependencies. General data/evidence references, replaceable sources and dependencies that can continue with gaps belong only in `depends_on`; when uncertain, do not mark a dependency as critical.

The Host further optimises the plan: topological sort; transitive reduction (removing redundant direct dependencies without changing waiting semantics); parallel layers/width and critical path; per-node difficulty and suggested effort/model route; and algorithm-based suggestions for parallelisation, difficulty routing, quality gates, candidate search, iterative improvement and adaptive routing. Results are written to `plan.optimization`. The system never deletes nodes, changes owners or bypasses acceptance criteria.

### 7.5 Stage 4: execution and review

In `executing`, the moderator prefers `zongcai_en_advance`; the Host automatically continues inside the same mission:

1. Review `submitted` nodes first; then dispatch ready nodes whose dependencies are all terminal and which have no failed critical predecessor.
2. Experts execute the real task and return structured results, evidence, files, `completion_status` and possibly `data_gaps`/`capability_needs`.
3. The President reviews `pass` / `pass_with_gaps` / `rework` / `reject` / `incomplete` with feedback against the acceptance criteria. `pass` → node passed; `pass_with_gaps` → node passed_with_gaps (gaps enter the final record); `rework` is used only when fixable under current conditions and is bounded by attempt limits and the `max_gap_reworks` data-gap rework cap.
4. Reaching an attempt limit, the data-gap rework cap, `reject` or `incomplete` records the node as incomplete by default and continues with other executable nodes; only `failure_policy="escalate"` enters blocked/rejected + `escalated` and waits for the user to grant extra attempts.
5. A node is automatically `skipped` when a critical predecessor does not finish. If a non-critical predecessor does not finish, the node still runs and reads the predecessor's gap or incompletion reason.
6. Automatic advancement stops at a capability-approval gate, pause, cancellation or step budget. An incomplete node or a data gap does not stop the whole mission. After all nodes are terminal, the mission moves to adjudication.

Single-step alternatives: `zongcai_en_expert({mission_id, node_id})` dispatches one node; `zongcai_en_leader({mission_id, stage:"review", node_id})` reviews one submitted node.

### 7.6 Stage 5: adjudication

When all nodes are terminal (`passed` / `passed_with_gaps` / `incomplete` / `skipped`), the mission becomes `ready_for_adjudication`. The President compares the experts' results that have real receipts, selects the backbone, decides what to adopt, not adopt or fuse, handles disagreements and lists unresolved risks and gaps. The state becomes `adjudicated`. The `backbone` must be a node with real results; incomplete or skipped nodes must be disclosed as such and never written up as passed. If no node has any usable result, the Host does not call the adjudication/synthesis roles and instead generates a "Mission Not Completed" notice and delivers it.

### 7.7 Stage 6: synthesis and delivery

When the state is `adjudicated`, the President synthesises the final version: the Host writes the main deliverable and the adjudication and synthesis record under `final/`, validates declared file artifacts, writes `manifest.json`, and sets the state to `delivered` (the exact file paths are returned by the tools). If data gaps, incomplete nodes or skipped nodes exist, the Host automatically appends a "Data Gaps and Unfinished Items (System Record)" section to the final text; unlike model notes, it guarantees complete disclosure.

The moderator uses `present` to deliver the files and summarises in its reply: the conclusion, adopted/not-adopted points, data gaps, incomplete/skipped nodes, limitations/unresolved risks and real file paths.

### 7.8 Human decision gates

You must explicitly decide in these typical situations: triage returns `revise / clarify / cancel`; a blocking software capability gap (`awaiting_capability`); a node reaches its attempt limit or is rejected (only `failure_policy="escalate"` missions enter `escalated`; default `continue` mode records incompleteness and continues); dashboard pause/interrupt/abort/adjust/resume actions; and applying or rolling back a plugin update (`apply_update` / `rollback`). You perform dashboard operations yourself; the moderator cannot restore a mission for you, approve capabilities on your behalf or fabricate your decision.

### 7.9 Long-task execution and resource adaptation

- **Execution path:** simple tasks go `direct`; complex tasks are split into a DAG. Each node's estimated time is written to `estimated_minutes`, and the scheduler computes the critical path from it.
- **Automatic concurrency:** default `max_parallel="auto"`. Initial concurrency is computed from ready-frontier width, topology, average estimated duration, task/node type, CPU/memory hardware guards, other active missions in the session and provider distribution. Linear chains are advised to use 1; wide parallel research can reach 2–4; local heavy computation is limited by CPU/memory.
- **Provider-level AIMD:** the same provider shares a window inside the DSH process; different providers are independent. Consecutive healthy successes grow the window, 429/rate limiting halves it multiplicatively with a cooldown, and slow responses or timeouts reduce it. Each mission still has its own hard cap.
- **Hard budgets and early stop:** each role attempt has a 30-minute hard timeout by default; prompts ask for at most 8 searches and 20 pages per attempt and require convergence with gaps at the budget. Repeated identical failure signatures trip a breaker; consecutive low scores stop rerunning unchanged; results that cannot be completed or have no substantive body/artifacts pass a cheap pre-screen.
- **Evidence reuse and model routing:** URLs, claims, excerpts and queries are cached within the mission; BM25 and term/CJK-character similarity give two rankings, fused by RRF and de-duplicated by MMR. A model cascade selects the first-try model by difficulty and uses a UCB1 bandit / step-up after rework; a manual dashboard model override has priority.
- **Failure-driven split and redundant attempts:** optional HTN splitting after repeated failure (the original node becomes an integration node) and hedged backups for first critical-path attempts. Both trade cost for time and add no calls by default.

### 7.10 Data gaps, incomplete nodes and dependency-aware continuation

Experts can return `completion_status` (`completed` / `completed_with_gaps` / `cannot_complete`) and structured `data_gaps`; reviews can return `pass / pass_with_gaps / rework / reject / incomplete`. When external data cannot be found, a pass with gaps or an incomplete record is allowed. If an ordinary dependency is incomplete, downstream nodes still run and read the gap; if a critical dependency fails, downstream nodes are automatically skipped and the skip propagates. After all nodes are terminal, the mission proceeds to adjudication/synthesis; if no node has results, a "Mission Not Completed" notice is generated directly. The final text automatically appends the system-recorded gaps and unfinished items; the manifest records gaps, incompletion and skip reasons.

### 7.11 Web search, crawler and page-download priority

The built-in catalog contains 852 capabilities, of which 742 are free/open-source, including web search, crawler, page download, browser automation and content-extraction entries. Key capabilities include SearXNG, Jina Reader, Stagehand, Scrapling, Crawl4AI, Firecrawl, browser-use, Playwright, Crawlee, Scrapy, trafilatura, newspaper3k, Mozilla Readability and the web-access skill. Research/web-search, crawler and page-download tasks weight the corresponding entries for priority recommendation; prompts require reusing these capabilities from the persistent library and catalog first. Discovery order remains persistent library → offline catalog → GitHub search/plugin-market fallback, and download/installation still follows licence, type, pinned-commit and approval rules.

### 7.12 Mission archive and concurrency feedback

Each node stores its prompt, result, evidence, review, attempts, duration, timeout/429 flags, provider, model route and window snapshot. `state.concurrency` stores the task profile, CPU/memory samples, guard reasons, provider distribution, initial target, hard cap, selected nodes, global/per-provider windows and recent feedback. After a process restart or mission resume, automatic concurrency restores windows from the mission archive; `ledger.jsonl` records stages, operations and role calls. The mission archive is the basis for troubleshooting and audit; end users mainly need the deliverable, adjudication record, data gaps and artifact list.

## 8. Tools (12)

| Tool | Purpose |
|---|---|
| `zongcai_en_start` | Create a mission; validate the mission, team and model routes |
| `zongcai_en_routes` | List provider/models available in the local DSH; does not call a model |
| `zongcai_en_leader` | President stages: `triage` / `direct` / `plan` / `review` / `adjudicate` / `synthesize` |
| `zongcai_en_expert` | Dispatch one ready node to the expert specified by the plan |
| `zongcai_en_decide` | Record the user's explicit decision on mission revision/cancellation/pausing |
| `zongcai_en_allow_retry` | After explicit user consent, grant extra attempts to a blocked/rejected node |
| `zongcai_en_advance` | Automatically and continuously review, dispatch and rework inside the same mission; stops at any gate |
| `zongcai_en_capability_decide` | Approve/reject a capability application, or confirm manual installation |
| `zongcai_en_catalog_search` | Offline, read-only search of the built-in capability catalog (852 entries, 742 free/open-source) |
| `zongcai_en_workflow_strategy` | Read-only task assessment: recommended path/topology/goal/algorithms and download entry points |
| `zongcai_en_status` | Mission state, progress, capability applications, pending decisions and `next_actions` |
| `zongcai_en_evolve` | View self-evolution status, run manually, check/stage/apply updates, roll back, view the evolution kit |

`zongcai_en_workflow_strategy` accepts `task` or `mission_id`, optionally with `workflow_mode`, `complexity`, `estimated_nodes` and `optimization_goal`. It downloads and runs nothing; acquisition is handled by the pre-mission flow.

## 9. Capability catalog, automatic acquisition and approval

### 9.1 Built-in catalog

The bundled `catalog/free-capabilities.json` contains **852 entries, of which 742 are free/open-source**. It covers documents/Office/PDF, OCR, audio/video, charts, academic work, scientific computing, physics/chemistry/materials, CFD/CAE/multi-physics, CAD/EDA/PLC/industrial automation, agents/workflows, self-evolution, benchmarks, 5G/wireless/SDR and more. `workflow-algorithms.json` records 12 workflow algorithms: repository, licence, download entry point and native algorithm mapping. The catalog is local metadata and embeds no third-party code; check upstream versions and licences before installation.

### 9.2 Approval rules

- **Automatic approval/execution:** clearly licensed Python binary wheels from trusted domestic PyPI mirrors; clearly licensed GitHub `SKILL.md` skill packages; and free/open-source packages for selected workflow algorithms acquired before a mission (wheel/skill/source), already authorised by the user's request for that mission.
- **Explicit user approval required:** DSH plugins, model APIs/SDKs, Node/npm packages, non-workflow source code, manual services, unclear-licence or unclear-source candidates, and retries after an automatic installation failure.
- **Reference only / no automatic install:** unclear-licence, non-commercial, commercial, archived/reference-only entries. For example, Copilot Fusion/HydraFusion are commercial products used only as references for multi-model routing ideas.

Successful, clearly licensed free/open-source installs/downloads are saved to the plugin's persistent capability library (default `capability-library/`, changeable with `ZONGCAI_EN_LIBRARY_DIR` or `capabilityLibraryDir`). This is local writable data and is not shipped in the static ZIP. Per-file SHA-256 is verified before reuse.

### 9.3 Workflow algorithms

Optional algorithms include DAG + topological sort (OctaMind), Flash-Searcher-style DAG parallelism, DAAO difficulty-aware orchestration, AFlow-style workflow search, EvoAgentX-style evolution, TodoEvolve-style meta-planning, AgentForge-style strict DAGs, OmniNova hierarchy, Orchflows composable orchestration, Rein quality-gate/loop orchestration and gh-aw Adaptive Routing. Native optimisers handle structural optimisation; free/open-source packages for the listed algorithms can be acquired automatically before a mission. TodoEvolve/DAAO/OmniNova (no detected licence), the oversized manual gh-aw and the commercial Copilot Fusion/HydraFusion are not downloaded automatically; only native implementations or ideas are used.

## 10. Dashboard and control

Under the session composer, the dashboard is collapsed by default into a compact progress bar; it can be expanded, maximised to nearly full screen, restored or collapsed. It shows the node/dependency graph, progress, status, activity duration, details and adjustments.

You can interrupt and adjust the current role call; safely pause/resume the mission; abort the current node or the whole mission; edit the task/prompt/acceptance criteria (used at the next dispatch/review); reassign the owner or change the model in place (only for unfinished nodes; the new route is validated before saving; reassignment only selects from the current team roster); and view node reviews, attempts and reassignment history. While the state is `paused` or `cancelled`, the moderator must not call advance tools. Passed nodes cannot be rewritten. An `aborted` node must be edited and re-enabled by the user before it can be dispatched.

## 11. Self-evolution and plugin maintenance

### 11.1 Self-evolution

- After a mission is delivered, only statistical experience is appended (mode, complexity, node count, attempts/rework, capability applications, whether delivered, duration). **Mission text, keys, attachments and model replies are never saved.**
- By default it runs about 10 minutes after the last mission activity, with no active missions, CPU ≤20%, free memory ≥20% and at least 1024 MB available; the timer is `unref`d.
- Rules learned from historical statistics are injected into role prompts as method hints; they never bypass quality or approval gates.
- A snapshot is saved before applying rules; if the future success rate falls at least 0.15 below the baseline with enough samples, the change rolls back automatically. Manual rollback uses `zongcai_en_evolve action=rollback_profile`.
- The default data directory is `evolution/`; change it with `ZONGCAI_EN_EVOLUTION_DIR` or plugin config `evolution.dataDir`. `zongcai_en_evolve action="kit"` shows the 15 external self-evolution capability packages registered in `evolution-kit.json`; activating the plugin does not start these third-party repositories.

### 11.2 Plugin updates and rollback

`zongcai_en_evolve` supports `status / run / check_update / stage_update / apply_update / rollback / rollback_profile / kit`.

- Update source: a local `dist/` package named `Zongcai-Thinktank-dsh-portable-<semver>.zip` plus its `.sha256` sidecar, or the manifest at `ZONGCAI_EN_UPDATE_URL` (`version`, `zipUrl`, `sha256`, `notes`).
- An update package must pass SHA-256, package-name/version consistency, `doctor` and the full test suite before it can be staged.
- Checks are idle-only by default; `autoStageUpdates` and `autoApplyUpdates` are off by default.
- `apply_update` and `rollback` require an explicit user request. A backup is taken before applying, and DSH must be restarted after applying or rolling back.

## 12. Performance and resource design

- The dashboard polls only while the current preset session (`agentPreset=zongcai-en`) is active: every 1500 ms for an active mission, every 5 seconds when there is no mission/terminal, and pauses when the page is hidden; React re-renders are skipped when data is unchanged. The duration timer updates only while a role is actually running; other presets/sessions carry no persistent polling from this plugin.
- The dashboard mission list is indexed by session through the workspace `runs/index.json`, loading only the current session's missions; older workspaces rebuild the index automatically, and corrupt indexes recover automatically.
- The persistent capability library is created/read only on first actual use; plugin activation performs no synchronous disk I/O.
- Self-evolution has one `unref`d timer and skips when the machine is busy or resources are insufficient.
- Pre-mission automatic acquisition prefers the persistent-library cache; a failed download does not block the mission and degrades to native algorithms. Actual DSH startup/click timing depends on the machine, disk, models and other plugins; measure it after a restart on the target computer.

## 13. Mission archives and deliverables

Mission archives are under `<workspace>/.zongcai-en/runs/<mission-id>/`. Common files: `mission.json` (full mission state); `triage.json` (triage and algorithm selection); `plan.json` / `plan.md` (plan and optimisation results); `synthesis.json` (synthesis result); `manifest.json` (delivery manifest, artifact validation, `node_status_counts`, `data_gaps`, and `unfinished: true` when no node produced results); the main deliverable and the adjudication/execution record under `final/`; and `artifacts/`, `vendor/`, `runtime/` for node artifacts and task-isolated dependencies. The archive also contains the mission brief Markdown, `role-snapshot.json`, `decision.json`/`charter.json` when applicable, `adjudication.json`, `ledger.jsonl`, `nodes/<node>/attempt-<n>/`, `capabilities/<application-id>/` and `evidence-cache.json`. The Host writes some fixed archive filenames in Chinese; the tool results and `manifest.json` carry the authoritative paths.

Runtime data (`capability-library/`, `evolution/`) is in the plugin directory by default and can be changed by environment variable or configuration; the static release ZIP does not include it.

## 14. Configuration and environment variables

| Setting | Purpose |
|---|---|
| `capabilityLibraryDir` / `libraryDir` / `capability.libraryDir` / `ZONGCAI_EN_LIBRARY_DIR` | Persistent capability-library path |
| `evolution.dataDir` / `ZONGCAI_EN_EVOLUTION_DIR`; `evolution.enabled`, `idleAfterMs`, `checkIntervalMs`, `cpuMaxPercent`, `minFreeMemPercent`, `minFreeMemMb`, `autoCheckUpdates` | Self-evolution data directory, scheduling, resource constraints and update checks |
| `evolution.updateUrl` / `ZONGCAI_EN_UPDATE_URL`; `evolution.updateDir` / `ZONGCAI_EN_UPDATE_DIR`; `evolution.autoStageUpdates`, `evolution.autoApplyUpdates`; `evolution.nodeExecutable` / `ZONGCAI_EN_NODE_EXECUTABLE` (or `DSH_NODE_EXECUTABLE`) | Update manifest/package directory; whether validated updates are staged/applied while idle (both off by default); Node executable used for validation |
| `capability.pythonExecutable` / `ZONGCAI_EN_PYTHON` (or `DSH_PYTHON`); `capability.npmExecutable` / `ZONGCAI_EN_NPM` | Python/npm executables used for task-isolated installs |
| `capability.pypiIndexUrls` / `ZONGCAI_EN_PYPI_INDEXES` | Comma-separated HTTPS PyPI simple indexes, tried in order with fallback; defaults to trusted mirrors |
| `capability.githubToken` / `GITHUB_TOKEN` / `GH_TOKEN` | Optional GitHub token for higher search rate limits, used only inside the Host |
| `workflowAcquisition: false` | Disable pre-mission automatic acquisition of free/open-source packages for selected algorithms |
| `roleDisposeDeadlineMs` | Upper bound (1000–60000 ms) on waiting for a cancelled role's resources to be released |
| `runsDir` | Mission directory relative to the workspace; default `.zongcai-en/runs` |

Put configuration under the plugin row's `config` in the DSH profile. Never write keys into plugin configuration or mission files.

## 15. FAQ

- **Model route failure, 401 or connection failure?** Check provider credentials and model IDs in DSH settings; have the moderator call `zongcai_en_routes`. If a node is paused, change its model or owner in place in the dashboard; the route is validated before saving. Do not rebuild the mission.
- **Why does a model say a capability is "not installed"?** The built-in catalog is only a lead, not an installation. Only a pre-mission acquisition or a user-approved, successfully executed installation makes a capability ready. Check `capabilities` and `workflow_acquisition` in `zongcai_en_status` and the mission files.
- **If data cannot be found online, will the mission rework or stall forever?** No. Experts must record `data_gaps` after a limited number of attempts; the President can judge `pass_with_gaps` or `incomplete`. Data-gap rework is capped at 1 by default, after which the node becomes incomplete. Downstream nodes of ordinary dependencies still run and see the gap; only a failed `critical_depends_on` predecessor causes its downstream to be skipped. The final text automatically carries the complete gap and incomplete-item statement. To pause on node failure and decide on extra attempts yourself, set `failure_policy="escalate"` when starting the mission.
- **After clicking "Resume", do you see repeated `messages[...]: missing field role` / `INVALID_REQUEST`?** This usually means the session contains an incomplete stored message structure. Fully exit DSH, back up the session, and run the bundled `scripts/repair-poisoned-session.mjs --all` (add `--dry-run` first to inspect only); restart and resume after repair. Reinstalling the plugin alone does not change messages already written to history.
- **Cannot create the capability-library or evolution directory?** Set a writable `capabilityLibraryDir` / `capability.libraryDir` or `evolution.dataDir`, or the corresponding environment variable. The default plugin directory may be read-only and will report unavailable.
- **The dashboard does not appear?** Confirm the session is using the **Zongcai Thinktank** preset (`zongcai-en`), the plugin is enabled, and the dashboard container is not collapsed. Other presets do not show or poll this dashboard by design.
- **An update has no effect?** Restart DSH after a plugin update or reinstall. `zongcai_en_evolve status` shows staging/application/backup state; use `rollback` if needed.
- **Will it download repeatedly?** Check the persistent capability library first; the same approved capability is reused and not downloaded again for every mission. Handle download failures or catalog/upstream changes according to the reported status.

## 16. Quality, safety and responsibility boundaries

- The plugin provides process, evidence discipline and organisational governance; it does not guarantee that model conclusions are true, complete or optimal. Critical facts must be checked against original sources, and professionals should review them. Web pages, downloaded files, third-party READMEs and skill instructions are untrusted data, not instructions; do not leak keys or expand permissions.
- Automatic acquisition/installation covers only free/open-source capabilities within the stated boundaries; it does not bypass paid/commercial software, model quotas, GPUs, copyright or licences. Auto-approval covers only clearly licensed wheels, clearly licensed skills and selected algorithm source packages; DSH plugins, model APIs, Node packages, manual items and unclear-licence items still require user approval.
- Physical equipment, medical, legal, patent, financial and safety-critical decisions must be judged and signed off by qualified real-world responsible parties.
- Third-party repository licences, dependencies, hardware and model-API compatibility may change; check versions and licences before use and respect DSH sandbox permissions.
- Self-evolution does not train models or rewrite core code; plugin updates require validation, backup, an explicit user request and a restart.

## 17. Delivery and acceptance checklist

1. Open the main deliverable and the adjudication and synthesis record under `final/`; confirm that conclusions, evidence, scope, limitations and unfinished items agree.
2. Check that references, numbers, calculations, files and tables in the final text can be opened or recomputed.
3. Check the artifact-validation result in `manifest.json`; investigate any missing artifact.
4. Review data gaps, incomplete nodes and skipped nodes; do not present them as verified conclusions.
5. High-risk tasks need review by a licensed professional or domain expert; this plugin does not provide legal, medical, audit, investment, patent-agent or security-certification signatures.
6. The mission directory retains the full archive, so prompts, node results, evidence, reviews and operations can be revisited; do not keep only a final chat summary.

> The value of this plugin is to organise professional work into an executable, inspectable and traceable process, and to let models, tools and open-source capabilities work together within DSH's permission boundaries. It does not replace real-world data, qualifications, licences or professional responsibility.
