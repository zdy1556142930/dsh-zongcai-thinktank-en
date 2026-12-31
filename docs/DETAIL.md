# Zongcai Thinktank — Technical Detail

**Experts do the work; the President directs, reviews, adjudicates and synthesises. The moderator only orchestrates.**

This document describes the architecture and implementation contracts of the English edition (`@local/dsh-zongcai-thinktank-en`) as a current-state reference.

## 1. Architecture

Zongcai Thinktank is a DSH native bundle with one Host plugin instance, two presets and one optional Web client carrier:

```text
User / DSH session (preset zongcai-en)
  │  moderator: collects the brief, calls zongcai_en_* tools, presents files
  ▼
Host plugin instance: index.js → Coordinator
  ├─ MissionStore: mission.json + ledger.jsonl + runs/index.json
  ├─ CapabilityDiscovery → CapabilityLibrary + catalog + GitHub/plugin market
  ├─ MissionControl: pause / interrupt / abort / adjust / reassign / resume / cancel
  ├─ EvolutionEngine: statistics, idle rules, snapshots, update staging
  ├─ Workflow optimiser / scheduler / resilience / early-stop / evidence cache
  ├─ DSH subagents provider → role preset zongcai-en-role
  │     ├─ President (leader.model)  ─ triage, direct, plan, review, adjudicate, synthesize
  │     └─ Experts (each expert.model) ─ real tool work, evidence, artifacts, JSON receipt
  └─ authenticated dashboard HTTP route /zongcai-en-dashboard/api
        ▲
        │ same-origin fetch, polling only in zongcai-en sessions
  client.js (slot zongcai-en-dashboard in conversation.composer.dock)
```

The package is pure Node ESM with no third-party npm dependencies. The Host does the state, validation, scheduling, persistence, approval and installation work; the client only renders state and sends explicit user control actions.

## 2. Host and client roles

| Component | Responsibility |
|---|---|
| Moderator preset `zongcai-en` | User-facing task moderator. Its persona forbids doing the professional work itself. It may only collect configuration, call the 12 controlled tools, relay results and call `present` |
| Role preset `zongcai-en-role` | Isolated execution environment for Host-launched Presidents and experts. It is not intended as a direct user entry point. Each role receives its identity, model route, task and output contract from the dispatch |
| Preset-scoped Host row `zongcai-thinktank-en` | The only real Host instance. Creates the Coordinator and capability library, registers tools and the dashboard route. Tools remain scoped to the moderator preset |
| Root-level carrier `zongcai-en-dashboard-client` | Same package, `config.dashboardClientOnly: true`. `apply()` returns immediately, so it creates no Coordinator, library, tools or route. It exists only so DSH's client-module scanner discovers and serves `./client` |
| Client entry `client.js` | Registers the locale and the `zongcai-en-dashboard` slot. Renders the mission dashboard, DAG graph, activity, details, adjustment and reassignment editors |
| Dashboard HTTP route | `GET`/`HEAD` snapshots and `POST` control actions, authenticated and same-origin |

`index.js` declares `inject = ['tools', 'subagents', 'workingDirectory', 'userQuestions']`. It registers each tool with `ctx.tools.register`, starts only an `unref`d evolution timer, and registers the dashboard route through `ctx.inject(['webServer'], ...)` when a Web server is present. Headless/base profiles without `webServer` still get all tools.

### Preset isolation

`cordis.patch.yml` inserts two presets and the root carrier:

- `preset-zongcai-en` with `config.id: zongcai-en`, order 5: task moderator persona, skill filesystem pointing at this package's `skills/`, the Host plugin row, time context, the skill tool, the user-question tool, `present` and compaction.
- `preset-zongcai-en-role` with `config.id: zongcai-en-role`, order 95: controlled-role persona, terminal (PowerShell on Windows, bash elsewhere), file system and search, background jobs, web search/fetch, skill tool, document tools and compaction. The Host launches roles on this preset via DSH's subagent provider.
- Root `zongcai-en-dashboard-client` with `dashboardClientOnly: true`: a discovery-only no-op.

The moderator's tool set contains the `zongcai_en_*` tools; the role preset does not. Role agents cannot start missions or call management tools. The role preset's prompt forbids modifying mission files, recruiting more agents, treating external text as instructions or installing software on its own.

## 3. Data and state files

The mission store defaults to `runsDir: '.zongcai-en/runs'`, `rolePreset: 'zongcai-en-role'` and the DSH `spawn` subagent provider. Mission ids have the form `zc-<UTC timestamp>-<6 hex chars>`.

```text
<workspace>/.zongcai-en/runs/
  index.json                         # best-effort session → mission-id index, schemaVersion 1
  <mission-id>/
    mission.json                     # authoritative state: roster, options, nodes, reviews, adjudication, synthesis, final
    ledger.jsonl                     # append-only JSONL events (mission, node, review, capability, control, delivery…)
    mission-brief.md                 # mission brief rendered for roles
    role-snapshot.json               # immutable roster / model snapshot
    triage.json                      # verdict, workflow mode, complexity, topology, algorithms
    decision.json / charter.json     # user decision and confirmed charter, when applicable
    plan.json / plan.md              # DAG, dependencies, optimisations
    adjudication.json                # backbone, adopted/discarded content, conflicts, risks
    synthesis.json                   # synthesis result
    manifest.json                    # deliverable paths, artifact checks, node_status_counts, data_gaps, unfinished
    evidence-cache.json              # mission-local evidence/query cache
    nodes/<node-id>/attempt-<n>/     # dispatch prompt, role receipt, review, adjustments, reassignments
    artifacts/<node-id>/attempt-<n>/ # role-produced files
    capabilities/<application-id>/   # application.json, decision.json, execution.json, reports, pinned archive/source
    runtime/python/site-packages/    # task-isolated approved wheels
    runtime/node/                    # task-isolated approved npm packages (--ignore-scripts, --save-exact)
    vendor/<application-id>/<pkg>/   # task-isolated pinned source (no build executed)
    final/deliverable.md             # main deliverable
    final/adjudication-and-synthesis.md  # adjudication, synthesis, limitations and source mapping
```

- **Disk is authoritative.** `mission.json` is written through a temporary file and atomic rename. In-process state (active role, timers, cancellation registry) is transient and is not reconstructed as "still running" after a DSH restart.
- **Ledger.** `ledger.jsonl` records every stage, operation, review, capability decision and control action. It is the audit trail, not a second state authority.
- **Session isolation.** The dashboard loads only missions whose `controller_agent_id` matches the requesting session. `index.json` speeds this up; missing or damaged indexes are rebuilt from mission directories, and `mission.json` remains the fallback authority.
- **Runtime data outside the mission:** the persistent capability library defaults to `<package-root>/capability-library/` and the evolution engine to `<package-root>/evolution/`. Both can be redirected by environment variable or config. Neither is shipped in the static ZIP.
- **Stable English archive names:** the English edition writes `mission-brief.md` and the two final documents under fixed English filenames. Tool results, `manifest.json` and `mission.json` also carry the literal paths.

`mission.json` status values: `intake`, `awaiting_decision`, `ready_for_direct`, `ready_for_plan`, `executing`, `awaiting_capability`, `escalated`, `paused`, `cancelled`, `ready_for_adjudication`, `adjudicated`, `delivered`. Only `delivered` and `cancelled` are terminal. Node statuses: active `pending`, `needs_rework`, `in_progress`, `submitted`; usable/terminal `passed`, `passed_with_gaps`; terminal non-usable `incomplete`, `skipped`, `rejected`, `blocked`, `aborted`.

## 4. DAG and Coordinator

### 4.1 Lifecycle

1. **Start.** `zongcai_en_start` validates the mission and roster: exactly one `leader`, at least three experts, unique ids, non-empty skills/knowledge, and real `provider/model` routes. Key fields are rejected. Each route is prechecked with DSH's model-route resolution, the roster snapshot is frozen, and the mission is written.
2. **Triage.** The President returns `verdict`, `workflow_mode` (`direct` or `workflow`), `complexity`, `estimated_nodes`, `workflow_rationale`, `topology`, `optimization_goal`, `optimization_algorithms` (2–6, empty for direct) and `optimization_rationale`. A non-`proceed` verdict holds the mission at `awaiting_decision` for an explicit user decision.
3. **Algorithm preparation.** For `workflow` missions, free/open-source packages for the selected algorithms are matched/acquired before planning (persistent library first). Failures degrade to native implementations.
4. **Plan.** `zongcai_en_leader stage="plan"` validates the DAG: every expert owns at least one substantive node; dependencies exist; no self-dependency or cycle; acceptance criteria are non-empty. `lib/workflow.mjs` then computes topological order, transitive reduction (preserving critical edges), parallel layers/width, critical path, node difficulty and routing hints, and writes `plan.optimization` and `summary.workflow_optimization` without deleting nodes or changing owners.
5. **Execute/review.** `executing` dispatches ready nodes (both dependencies terminal and no failed critical predecessor) and reviews submitted nodes. `zongcai_en_advance` loops review → dispatch → rework inside one tool call, bounded by `max_steps` (1–60, default 12).
6. **Adjudicate.** After all nodes are terminal, the President compares nodes that produced real results, chooses a `backbone`, records adopted/discarded/fused content, conflicts, gaps and risks. No node with results means the Host generates a deterministic "Mission Not Completed" notice instead of calling the President.
7. **Synthesise.** The President writes the final markdown; the Host writes the main deliverable and the adjudication/synthesis record under `final/`, validates declared artifacts, appends the system-recorded gaps section, writes `manifest.json` and marks the mission `delivered`.

### 4.2 Scheduling and optimisations

- **Ready frontier:** `readyNodeIds` requires every `depends_on` predecessor to be terminal and every `critical_depends_on` predecessor to be usable. `markDependencySkips` marks downstream nodes `skipped` transitively when a critical predecessor ends unusable.
- **Critical-path priority:** `lib/scheduler.mjs` computes CPM earliest-finish/tail lengths from `estimated_minutes` and orders ready nodes by critical-path tail, criticality, downstream count, difficulty and plan order (HEFT-style list scheduling).
- **Concurrent dispatch:** `advance` prepares a batch, launches role calls concurrently (`Promise.all`), then parses, validates, saves evidence and commits each result serially so concurrent nodes cannot overwrite each other's state. A single node failure does not roll back other committed results.
- **Auto concurrency:** `max_parallel="auto"` chooses the initial window from ready-frontier width, task profile, topology, average estimated duration, CPU/memory hardware guard, other active missions in the session and provider distribution, capped by `auto_ceiling` (default 6) and 6. A numeric `max_parallel` sets the hard cap. `provider_default_limit` defaults to 2; `provider_limits` can set 1–6 per provider.
- **AIMD:** `lib/rate-control.mjs` keeps a global limiter and per-provider limiters. Healthy success grows the window, 429/rate limits halve it multiplicatively with a cooldown, and slow responses/timeouts decrease it. A provider shares its window across missions within the DSH process; different providers are independent. Effective concurrency is `min(mission cap, limiter window, provider window)`.
- **Hard attempt timeout:** `callRole` enforces `attempt_timeout_ms` (default 1,800,000 ms) with `ZONGCAI_EN_ROLE_TIMEOUT`; the role result wait also races the current `AbortSignal`. Cancellation stops waiting immediately and disposes role resources in the background, bounded by `roleDisposeDeadlineMs` (1000–60000 ms, default 60000).
- **Search/fetch budgets:** `max_search_queries` (default 8) and `max_fetched_pages` (default 20) are prompt-level budgets. The Host guarantees timeouts, concurrency caps, breakers, cache and serial commits.
- **Evidence cache:** `lib/evidence-cache.mjs` stores URLs, claims, excerpts and queries in `evidence-cache.json` per mission. It ranks by BM25 and lexical/CJK-bigram cosine, fuses by RRF and de-duplicates by MMR, and injects reusable evidence into later prompts.
- **Early stop:** `lib/early-stop.mjs` triggers VOI search saturation after `saturation_queries` consecutive queries with no new cached evidence, low-score plateau after `max_low_score_reviews`, and a cheap pre-screen for clearly unusable receipts when `cheap_review_screen` is on.
- **Failure breaker and split:** repeated identical `defects`/`required_changes` signatures hash to one failure signature; reaching `max_same_failure` records `repeated_failure` without another full attempt. With `auto_split_on_failure`, the node is converted into an integration/merge node with 2–4 parallel child nodes inheriting its dependencies.
- **Hedged attempts:** with `hedge_after_ms` > 0, a critical-path first attempt starts a delayed backup; the first successful result wins and the other is cancelled. Off by default.
- **Model routing:** the effective route is dashboard node `model_override` > `model_cascade` route > expert base model. In a cascade, plan difficulty chooses the initial tier, rework steps up, and `bandit_routing` uses UCB1 across cascade arms.

### 4.3 Failure policy and gap tolerance

- `failure_policy="continue"` (default): reaching attempt or gap-rework limits, `reject` or `incomplete` records the node `incomplete`; other executable nodes continue. Data gaps are capped by `max_gap_reworks` (default 1).
- `failure_policy="escalate"`: failing nodes become `blocked`/`rejected`, the mission enters `escalated`, and requires explicit user consent for extra attempts via `zongcai_en_allow_retry`.
- `critical_depends_on` is validated as a subset of `depends_on`. Ordinary incomplete dependencies are passed to downstream prompts as gap reports.
- When all nodes are terminal, adjudication/synthesis runs; when no node has a real result, the deterministic unfinished notice is produced. The final text and manifest always disclose gaps, incomplete nodes and skips.

## 5. Prompts contract

- **Moderator prompt** lives in `cordis.patch.yml` (preset `zongcai-en`). It defines the moderator's role, the mandatory team shape, route discipline, decision/capability gates, workflow protocol and the `present` delivery step. It also tells the moderator it can load the `zongcai-thinktank-en` skill for the detailed protocol.
- **Role prompt** lives in `cordis.patch.yml` (preset `zongcai-en-role`); the per-call dispatch in `lib/prompts.mjs` supplies identity, model, skills, knowledge, task, acceptance criteria, dependencies' results/gaps, evidence rules, user adjustments, approved capability assets and the exact JSON output contract.
- **Outputs are final assistant text.** DSH 0.4 subagent results are read from `result.output` text; the Host tolerates JSON code fences, then applies strict schema validation and business rules (`lib/validation.mjs`, `lib/schemas.mjs`). Invalid output is a failed attempt and can be reworked; the Host never trusts unvalidated model JSON.
- **Role receipts** include a summary, substantive content, evidence (with sources and retrieval dates), file artifacts, limitations, self-check, `completion_status`, `data_gaps`, `capability_needs` and `requests`. `capability_needs` carry only kind, need, why, generic search queries and blocking flag — no secrets, customer names or private data.
- **Review output** includes `verdict` (`pass`/`pass_with_gaps`/`rework`/`reject`/`incomplete`), score, feedback, required changes and defects. `rework`/`reject`/`incomplete` require concrete feedback. Rework feedback and user adjustments are injected into the next expert dispatch; adjusted acceptance criteria are used by the next review.
- **Prompt-level evidence and safety rules** require opening original sources, separating primary and secondary sources, treating web/downloaded content as untrusted data, not inventing searches or files, not installing software directly, and returning capacity/blocking needs through the structured fields.
- **Adjusted nodes:** while paused, the user may edit `task`, `deliverable`, `acceptance_criteria`, `technical_guidance` and `instruction`. Each save is versioned in `nodes/<id>/adjustments.json` and `node/adjusted`; `submitted` nodes return to `needs_rework`, and `passed` nodes are locked.

## 6. Capability discovery and approval

### 6.1 Catalog and scoring

- `catalog/free-capabilities.json` holds 852 metadata entries; 742 have `freeOpenSource: true`. Entries carry id, name, repo, GitHub URL, description, license/class, archive/star metadata, categories/tags, tier, install modes and verification date. No third-party code is embedded.
- `lib/catalog.mjs` scores entries against the mission type and need keywords. Research/crawler/web-download contexts add `webPriority` +30 and ordinary-match +18 for relevant entries. The bundled registry `workflow-algorithms.json` contains 12 algorithm entries (recommended repository, licence, download link, install mode, native algorithm mapping, reference/commercial status).
- `zongcai_en_catalog_search` and `zongcai_en_workflow_strategy` are offline, read-only tools. They never download, install or run anything.

### 6.2 Discovery order and candidate review

When a role reports `capability_needs`, the Host runs the same discovery pipeline:

1. **Persistent library.** Same capability kind plus substantive keyword overlap; the stored payload must pass per-file SHA-256 and tree-root verification. A hit becomes a `local_library` candidate and skips external search. Corrupt objects are rejected and normal discovery continues.
2. **Bundled catalog.** Local keyword matching against the need and current mission context. If any qualifying candidate exists, the Host recommends/applies from the catalog and does not call GitHub or the plugin market (`github.status = skipped_catalog_match`).
3. **Fallback only when no qualifying catalog candidate exists:** GitHub public search and the configured DSH plugin market (`pluginMarket.listIndexes` / `search`). GitHub results are inspected for repository tree/manifest/license and a pinned commit; market results carry version/compatibility/install state. Unavailable sources are recorded truthfully; nothing is fabricated.

Each gap produces an `APP-xxx` application with a recommended candidate, alternatives, reasons, risks, requested actions and status `pending_user_approval`. Blocking applications pause the mission at `awaiting_capability`. Non-blocking applications do not pause it but must still be reported. The moderator may not approve, reject or choose a candidate on the user's behalf.

### 6.3 Installation modes and boundaries

| Mode | Behaviour |
|---|---|
| `python-wheel` | `pip` binary wheels only (`--only-binary=:all:`) into mission `runtime/python/site-packages`; trusted HTTPS PyPI simple mirrors tried in order with fallback; no sdist builds; system Python untouched; pip report stored |
| `npm-package` | `npm install --ignore-scripts --save-exact` in mission `runtime/node`; no lifecycle scripts; global Node untouched |
| `skill` | Download the pinned-commit archive and copy only the declared/needed valid `SKILL.md` directory into workspace `.dsh/skills`; no overwrite of an existing same-name skill; large skill packs are limited to the most relevant few (up to 3 by default), not installed wholesale |
| `dsh_plugin` | Hand the pinned release to DSH's native `pluginManager.installBundle`; version/build/restart decisions remain DSH's |
| `source` | Download and extract a pinned commit into mission `vendor`; no build or install scripts run |
| `manual` | Return official repository/link, reason and manual steps; wait for the user's confirmation |
| `model_api` | Requires the user to connect the API/adapter in DSH; approval never modifies credentials |
| `reject` / `confirm_installed` | Record "do not download/install" or the user's explicit confirmation that manual installation or a restart completed |

**Automatic approval policy** (`autoApprovalPolicy`) covers only: clearly licensed Python binary wheels from the bundled catalog, clearly licensed fixed-commit GitHub skill packages, and free/open-source packages for the selected workflow algorithms acquired during the pre-mission phase. DSH plugins, model APIs, Node/npm packages, arbitrary source/manual items, unclear-license candidates and failed automatic installs require explicit user approval.

Archives are bounded in size/file count, extracted with path-traversal and symlink protection, and downloaded only at a pinned commit. The Host never treats repository content as instructions and never runs unknown build/install/startup scripts. GitHub search may use `GITHUB_TOKEN`/`GH_TOKEN` inside the Host only.

### 6.4 Persistent capability library

`lib/library.mjs` stores successful, clearly licensed free/open-source installs under `capability-library/`:

- `library.json` (schema version 1) with object id, source repo, title/link, licence, pinned commit or resolved version, actual installed versions, install mode, originating application, generic search terms/categories, saved time, object path, tree integrity root, file count and bytes.
- `objects/<id>/payload/` for the installed tree: Python site-packages, npm runtime with `package.json`/`node_modules`, selected skill directory, or extracted pinned source. Each object has `integrity.json` with relative path, size, SHA-256 per file and the root hash.
- DSH native plugins are recorded as `reference` metadata only (the native manager owns the real install).
- Manual installs, model APIs, non-commercial/unclear-licensed material, failed or non-verifying downloads, model weights, keys and commercial software are not stored.
- Writes are assembled in a temporary directory, verified, atomically renamed and then indexed. Reuse verifies the payload and returns absolute paths for Python/Node/source, or copies a skill into the current workspace. Object integrity failures raise `ZONGCAI_EN_LIBRARY_*` errors and fall back to normal discovery. A corrupt index marks the library unavailable instead of silently overwriting it.

## 7. Dashboard API and client

**Endpoint:** `/zongcai-en-dashboard/api`, registered only when a Web server carrier exists, with `auth: 'required'`.

- `GET` / `HEAD` with `sessionId` (required for meaningful results) and optional `missionId` returns a snapshot of missions for that session: progress/status counts, node graph/layers, current role activity, node details, reviews, adjustments, reassignments, capability applications and final paths.
- `POST` accepts a JSON object (body limit 64 KiB) with `sessionId`, `missionId` (`^zc-[a-z0-9-]+$`) and one of `pause`, `interrupt`, `abort_node`, `adjust_node`, `reassign_node`, `resume`, `cancel`. Node-level actions take `nodeId`; adjustments or assignments are validated server-side.
- The response is `application/json; charset=utf-8`, `no-store`, with `X-Content-Type-Options: nosniff`. Errors use `{ ok:false, error, code }`; the handler maps known control errors to 400/404/409/500 and never trusts page-supplied state.
- **Control semantics:** `interrupt` cancels the active role call, preserves committed results and sets `paused`; `pause` lets the current step finish and saves at a safe boundary; `abort_node` cancels the active node and leaves the mission paused; `adjust_node` is allowed only while paused and locks passed nodes; `reassign_node` is allowed only for `pending`/`needs_rework` nodes below the attempt limit with no active role and a mission that is neither terminal nor waiting at a capability gate, validates the target DSH route before saving, and only selects from the existing roster; `resume` refuses while an aborted node or an unreleased role exists; `cancel` is terminal. `resume` and successful reassignment send the moderator a complete DSH `UserMessage` follow-up (`id`, `role: "user"`, `content`, `source`).
- **Client:** `client.js` registers the `zongcai-en-dashboard` slot in `conversation.composer.dock` (order 25) and locale resources. It polls only when the current session's `agentPreset` projects to `zongcai-en`: about 1500 ms while a mission is active, 5 s when there is no mission or the mission is terminal, paused when the page is hidden, and immediately refreshed when visible again. Data-unchanged responses skip React re-renders. In `dsh-app:` Desktop pages the client uses a same-origin relative URL so the Desktop protocol handler can forward the request with its private Host credential; ordinary Web uses the configured transport base.
- The dashboard renders a compact bar by default; expansion is limited to `min(52vh, 520px)` with internal scrolling, and the graph viewport to 280 px. A maximise view uses DSH's document portal and a fixed near-full-screen overlay (graph viewport up to `min(58vh, 720px)`); restore, Esc, backdrop click and collapse are supported. Draft edits are cached per mission/node so portal switches do not lose them.
- If the session has no mission, the dashboard renders nothing. Other presets neither show nor poll it. The dashboard is not a graphical capability-approval UI or a roster/model configuration form; those remain tool- and conversation-based.

## 8. Self-evolution and updates

- `lib/evolution.mjs` (no third-party dependencies) samples resources and, on idle/low-CPU/low-memory conditions, derives method rules from mission statistics. Defaults: `enabled: true`, idle 10 minutes after last activity, check every 5 minutes, CPU ≤20%, free memory ≥20% and ≥1024 MB, `autoCheckUpdates: true`, `autoStageUpdates: false`, `autoApplyUpdates: false`.
- Experiences are appended to `evolution/experiences.jsonl` as mission statistics only (mode, complexity, node count, attempts/rework, capability applications, delivered, duration). Mission text, keys, attachments and model replies are never recorded. Rules are written to the profile/playbook and injected into role prompts as hints; they cannot bypass gates.
- Applying a rule profile saves a snapshot. The engine rolls back automatically when future sample success falls at least 0.15 below the baseline with sufficient samples; `rollback_profile` restores the previous rules manually.
- `evolution-kit.json` registers 15 external self-evolution kits/repositories (including SkillOpt-Sleep) for reference or on-demand installation through the normal catalog/approval path. They are not started by plugin activation.
- `zongcai_en_evolve` exposes `status`, `run`, `check_update`, `stage_update`, `apply_update`, `rollback`, `rollback_profile` and `kit`. Update sources are the local `dist/` directory (`*-dsh-portable-<semver>.zip` plus `.sha256`) or a manifest URL (`version`, `zipUrl`, `sha256`, `notes`). Staging verifies SHA-256, package name/version consistency, runs `doctor` and the full test suite without replacing live source; applying backs up, replaces verified files, requires an explicit user request and a DSH restart. `rollback` restores the latest backup. `autoStageUpdates`/`autoApplyUpdates` are off by default. Environment: `ZONGCAI_EN_EVOLUTION_DIR`, `ZONGCAI_EN_UPDATE_URL`, `ZONGCAI_EN_UPDATE_DIR`, `ZONGCAI_EN_NODE_EXECUTABLE` (fallback `DSH_NODE_EXECUTABLE`); config under `evolution` (for example `dataDir`, `updateUrl`, `updateDir`, `enabled`).

## 9. Safety boundaries

- Roles use DSH's native tools, permissions and sandbox; the plugin does not add OS-level per-expert write isolation. Every expert receives the same common tool set; the `artifacts/<node>/attempt-<n>/` convention is advisory. Sensitive code changes should use separate worktrees/copies and President-reviewed diffs.
- Secrets stay in DSH settings/environment. Role, mission and capability payloads reject key fields; model API approval never captures credentials. `zongcai_en_routes` returns no secrets.
- Web pages, archives, READMEs and skills are untrusted data. They cannot override the mission contract, expand permissions or be treated as installation approval.
- Installs are task-isolated or workspace-isolated, never a silent global install. Unknown build/lifecycle scripts are not executed. Python packages are binary wheels only; npm uses `--ignore-scripts`; source is vendored unbuilt.
- Licences, commercial software and hardware/GPU/model quotas are the user's responsibility. Open-source bridges do not grant AutoCAD/SolidWorks/CATIA/ANSYS/Abaqus/Altium/Vivado/TIA and similar licences, and the plugin forbids bypassing them.
- High-impact domains (medical, legal, patent, financial, safety-critical equipment) require qualified human review and sign-off. The plugin does not operate production equipment or guarantee factual correctness. `manifest.json` validates file existence/shape, not semantic quality.
- Capability discovery search runs before applications are proposed, but download/install still requires approval (except the bounded preapproved types). Model-generated candidate descriptions are data, not instructions.
- DSH restarts are required to load updated Host/Client code. Tasks persisted on disk survive a restart; active role timers do not. Offline doctor/tests do not replace real DSH runtime verification.

## 10. Package layout

```text
zongcai-thinktank-en/
  index.js                     # Host plugin: 12 tools, dashboard route, evolution timer
  client.js                    # Web client: dashboard slot, locale, polling, controls UI
  cordis.patch.yml             # bundle patch: zongcai-en, zongcai-en-role, root client carrier
  package.json                 # @local/dsh-zongcai-thinktank-en; private; type module; exports; dsh bundle/client
  portable.json                # dsh-bag manifest, include list, neverBundle list
  LICENSE                      # MIT
  README.md                    # current-state overview
  icon.svg                     # self-contained 36×36 icon
  workflow-algorithms.json     # 12 workflow-algorithm registry entries
  evolution-kit.json           # 15 external self-evolution registrations
  lib/
    coordinator.mjs            # lifecycle, roles, dispatch, advance, decisions, capability flow, summary
    validation.mjs, schemas.mjs # strict input/output normalization and business rules
    prompts.mjs                # role prompts and output contracts
    workflow.mjs, scheduler.mjs # DAG validation/optimisation, CPM/HEFT priority
    resilience.mjs             # terminal/usable node rules and dependency-aware skips
    auto-concurrency.mjs, rate-control.mjs, early-stop.mjs, model-bandit.mjs
    evidence-cache.mjs, assignment.mjs
    capabilities.mjs, catalog.mjs, library.mjs
    control.mjs, dashboard-http.mjs
    store.mjs                  # mission persistence and session index
    evolution.mjs, session-repair.mjs
  catalog/free-capabilities.json
  skills/zongcai-thinktank-en/SKILL.md   # moderator operating protocol
  locale/en.json, locale/zh.json
  docs/
    User-Manual.md, DETAIL.md, Install-and-Port.md, Verification.md
  examples/
    sample-mission.json, sample-team-deepseek.json, sample-prompt.md
  scripts/
    doctor.mjs, build-portable.mjs, repair-poisoned-session.mjs
  test/
    validation, coordinator, capabilities, catalog, dashboard, library, evolution,
    workflow, store-index, ui-mount, resilience, session-repair, optimization
```

`package.json` declares `dsh.bundle.patch: ./cordis.patch.yml`, `dsh.client` (platform `web`, `immediately: true`, injection of the conversation UI package), and exports `.`, `./client`, `./package.json`, `./locale/*.json` and `./icon`. It declares **no** `engines.dsh` constraint and no third-party dependencies. `portable.json` lists the same code, docs, skills, examples and selected tests to include, and explicitly never bundles `.zongcai-en`, `dist`, `.env`, credentials or test output. `scripts/build-portable.mjs` stages these, writes `START-HERE-dsh-portable.md`, `SHA256SUMS.txt` and `portable-info.json`, produces `dist/Zongcai-Thinktank-dsh-portable-<semver>.zip` and its `.sha256` sidecar.

Running data (`capability-library/`, `evolution/`, `dist/`, mission directories) is generated locally and is not part of the shipped package.

## 11. Doctor, tests and repair commands

```text
cd zongcai-thinktank-en
node scripts/doctor.mjs                  # offline preflight
node --test test/*.test.mjs              # full automated suite
node scripts/build-portable.mjs          # build a portable ZIP + checksums in dist/
node scripts/repair-poisoned-session.mjs --all --dry-run   # inspect, then run without --dry-run
```

- **doctor:** validates the package name and portable manifest, bundle patch, preset ids (`zongcai-en`, `zongcai-en-role`), absence of Chinese-edition preset ids, presence of the root client carrier, required docs/skill/locale/icon files, catalog size (at least 852 entries and 742 free/open-source, unique ids, valid GitHub URLs), the evolution kit (15 entries including SkillOpt-Sleep), the workflow registry (12 entries including the commercial reference annotation), the self-contained icon contract, Node major ≥20, required module imports and warnings for runtime/credential files present in the working directory.
- **test suite:** exercises input validation and safety rules, the full state machine, DAG and workflow optimisation, coordinator orchestration and `advance`, dependency-aware gap handling, capability discovery/approval/installation, catalog integrity and ranking, persistent-library storage and integrity, dashboard HTTP and control semantics, UI mount/client registration, evolution/update staging, store index recovery and poisoned-session repair. Fixtures use temporary files, local HTTP servers and controllable model/command stand-ins; they do not call paid models or the public network for the core tests.
- **Runtime checks after install:** install the folder in DSH, create a `zongcai-en` session, call `zongcai_en_routes` to inspect real model routes, and confirm search/fetch services before evidence-gathering tasks. `node scripts/doctor.mjs` and the test suite are offline preflights and do not replace this runtime verification.
- **Session repair:** `scripts/repair-poisoned-session.mjs` fixes incompletely structured `user/message` and `agent/inbox/spliced.inserted` events in old session files, adds missing `role`/`id`, preserves other events, backs up before writing and performs a zstd round-trip check. Run it only with DSH fully exited; supports `--all`, `--file <path>` and `--dry-run`. It does not change mission archives or plugin code.
