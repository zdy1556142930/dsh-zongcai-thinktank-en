# Zongcai Thinktank

`@local/dsh-zongcai-thinktank-en` — an independently installable, English-edition multi-model expert-team plugin for DeepSeek Harness (DSH).

> **GitHub repository:** <https://github.com/zdy1556142930/dsh-zongcai-thinktank-en> · current release tag `v0.10.0-rc.8`
>
> `git clone https://github.com/zdy1556142930/dsh-zongcai-thinktank-en.git`, or download the portable ZIP and manuals from [Releases](https://github.com/zdy1556142930/dsh-zongcai-thinktank-en/releases). Then install the `zongcai-thinktank-en/` folder via DSH **Plugins → Add plugin → Local directory**. The `v0.10.0-rc.8` release fixes session repair for consecutive zstd frames under Node.js 25.

> **DSH plugin market index:** <https://zdy1556142930.github.io/dsh-zongcai-thinktank-en/index.json> (format 1). In DSH enable **Custom plugin indexes** under **Plugins → Experimental plugins**, then open **Plugins → Discover → Add index source** and add this URL. The listing installs the package from Git commit `9c1dd24`; the same document is mirrored at <https://cdn.jsdelivr.net/gh/zdy1556142930/dsh-zongcai-thinktank-en@gh-pages/index.json>.

> **Experts do the real work. The President directs, reviews, adjudicates and synthesises the final deliverable.**

Zongcai Thinktank turns a user's commission into a controlled, evidence-backed mission. One mandatory President (`leader`) and at least three experts are each bound to a real DSH model route. The session moderator only collects the brief, calls the controlled tools, relays decisions and presents the final files; the President and experts are separate, independently launched role agents.

## At a glance

| Item | Value |
|---|---|
| Package | `@local/dsh-zongcai-thinktank-en` |
| Presets | `zongcai-en` (moderator) and `zongcai-en-role` (controlled roles) |
| Model-facing tools | 12 tools with the `zongcai_en_*` prefix |
| Mission directory | `.zongcai-en/runs/<mission-id>/` in the moderator session's workspace |
| Dashboard | Slot `zongcai-en-dashboard`; authenticated same-origin API `/zongcai-en-dashboard/api` |
| Skill | `zongcai-thinktank-en` |
| Capability catalog | 852 entries, of which 742 are free/open-source |

## What it is

Zongcai Thinktank is a task execution and governance plugin, not a chat template and not a generic "multi-agent chat". The Host maintains mission state, the task DAG, review and rework, capability approval, archives and artifact checks. It does not provide models itself: final quality depends on the configured models, tools, data access and real-world acceptance. The plugin is a DSH native bundle and preset plugin written in pure Node ESM, with no third-party npm dependencies. The English edition uses its own package, preset, tool-prefix, task-directory, dashboard and environment identifiers, so the Chinese edition can be installed alongside it in the same DSH profile.

## Who it is for

- Analysts, researchers, engineers, consultants, product and project leads, legal/compliance staff and other specialists working on research reports, due diligence, technical evaluation, comparison and decision memos, reviews and complex documents.
- People who need a professional deliverable that benefits from multiple perspectives, independent model routes, evidence and cross-checking, and who want a visible, auditable workflow with explicit human decision gates.

It is not a substitute for a licensed professional's signed opinion, and it is not the lowest-cost choice for a single-focus task. For short, low-risk, single-step work the President can choose the `direct` path; for multi-step, evidence-heavy or cross-checked work the `workflow` path builds a minimal DAG.

## Key capabilities

- **Triage, dual path and multi-model roles** — the President checks goal, scope, deliverables, acceptance criteria, constraints and risks; simple tasks go `direct`, complex tasks build a minimal DAG, and non-`proceed` verdicts wait for the user. The President and each expert bind real `provider/model` routes, with optional model cascades and overrides.
- **Controlled DAG and real execution** — dependency validation, cycle detection, critical-dependency marking, topological sort, transitive reduction, parallel layers, critical path and difficulty estimation. Experts can search, fetch, read files, run code/commands and produce documents, spreadsheets and other artifacts.
- **Quality gates and gap tolerance** — `pass`, `pass_with_gaps`, `rework`, `reject` or `incomplete`; repeated defects trip a breaker. External data that cannot be found may be disclosed as a gap; ordinary dependencies do not block downstream work, and only failed critical dependencies skip downstream nodes.
- **Adjudication, synthesis and artifact validation** — after every node is terminal, the President selects a backbone from nodes with real results, absorbs useful alternatives, records conflicts and unresolved risks, then produces the main deliverable, adjudication record, source mapping and manifest. Declared files are checked and gap records are appended automatically.
- **Search-crawler-download priority and safe capability discovery** — the built-in catalog (852 entries / 742 free/open-source) weights web-search, crawler and download capabilities for research tasks; discovery proceeds through persistent-library reuse, offline catalog matching, GitHub/plugin-market fallback, license/type/pinned-commit filtering and automatic or human-approved installation.
- **Long-task efficiency** — task profiling, hardware guards, provider-level AIMD concurrency, a 30-minute hard per-attempt timeout, retrieval budgets, evidence cache, failure breakers, model cascade, optional failure-driven split and hedged attempts.
- **Dashboard and control** — progress, DAG, live activity, safe pause/resume, interrupt, node/whole-mission abort, task/prompt/acceptance edits, in-place reassignment or model change and cancellation.
- **Auditable archives** — state, plans, prompts, node results, evidence, reviews, operations, capability applications and artifact checks stay in the mission directory.
- **Self-evolution** — mission outcomes append statistics only; an idle-time engine derives method rules, injects them as hints into role prompts, snapshots changes and rolls back on regression. Mission text, keys, attachments and model replies are never stored.

## How it differs from a single plugin or GitHub package

| Dimension | One plugin-market tool or plugin | One GitHub code package | Zongcai Thinktank |
|---|---|---|---|
| Problem solved | Usually one function, such as search, conversion, browser or OCR | Usually a library, SDK, service or algorithm | Organises the whole task: triage, plan, division of labour, execution, review, rework, adjudication and delivery |
| Orchestration | The user assembles a toolchain by hand | A developer or agent writes scripts to call it | The Host enforces the DAG, state machine, dependencies, node acceptance and terminal states |
| Roles and models | Usually a single model/agent or a product's built-in flow | Not concerned with multi-role collaboration | The President and experts bind real models and can change model or owner at node level |
| Quality | Each plugin decides; gates are not unified | A library supplies capability, not task-level governance | Unified node review, gap disclosure, failure breakers, early stopping, cheap pre-screening, final gap appendix and artifact checks |
| Evidence and audit | Often only call logs or final text | Logging and tests must be built separately | Every node keeps prompt, result, evidence, review, attempts, route, duration, errors and ledger events |
| Capability selection | The user finds and configures plugins | The user finds repos, installs dependencies and writes scripts | Offline catalog first, local library first, GitHub/market fallback; sources, licenses and pinned commits are recorded |
| Safety boundary | Depends on the plugin; extra accounts or keys may be required | May run arbitrary install scripts | DSH-native permissions and key handling; isolated installs; no unknown build scripts; license/type/pinned-commit approval |
| Cross-domain work | Needs several plugins, with no unified deliverable | Needs several libraries stitched together | Combines documents, search, crawling, scientific computing, Office, code and design into one accepted deliverable |

These are complementary, not substitutes. Marketplace tools and GitHub packages are **capability parts**; Zongcai Thinktank is the **task organisation and quality-governance layer** that discovers, approves, installs and invokes those parts as required, then connects them through nodes, evidence, review and a delivery archive.

## Domains, disciplines, professions and task fit

- **Natural sciences, mathematics and life-health research** — mathematics, physics, chemistry, astronomy, earth/environmental sciences, materials and life sciences; clinical research, pharmacy, public health, nursing, bioinformatics and medical devices. Typical work: literature reviews, derivation checks, data interpretation, experiment comparison, simulation analysis, scientific writing, study design, risk lists and patent/regulatory research. It does not replace diagnosis or prescriptions.
- **Engineering, technology and digital** — mechanical, electrical/electronic, computer, software, communications, civil, chemical, aerospace, energy, materials, biomedical, robotics and industrial engineering; data science, machine learning, AI, knowledge engineering and information security. Typical work: technology selection, architecture and interface design, code review, test plans, failure analysis, process comparison, simulation plans, data-analysis reports, model/agent evaluation, RAG and workflow design, benchmarks and toolchain plans.
- **Economics, finance, management, law and policy** — economics, finance, accounting, business administration, management science, supply chain, marketing and human resources; law, compliance, public administration, policy research, IP and patents. Typical work: industry/market research, company and competitor analysis, due diligence, financial-modelling support, strategy and operations plans, business plans, investment-committee materials, contract risk lists, policy comparison, compliance gaps, patent searching, prior-art analysis and drafting assistance. It does not replace a licensed legal opinion.
- **Social sciences, humanities, industry and public services** — sociology, psychology, education, communication, history, philosophy, literature, linguistics, art and design; manufacturing, energy, transport, agriculture, construction, retail, healthcare operations, education management and government/industrial parks. Typical work: survey design, qualitative coding, curriculum design, content planning, translation/rewriting, cultural comparison, design research, process diagnosis, supplier and solution comparison, standards comparison, training material, risk and emergency plans and knowledge-base construction.

**Common professions:** researchers, engineers, architects, technical leads, product managers, data analysts, consultants, industry/market analysts, investment and financial analysts, legal/compliance staff, patent engineers, doctors/pharmacists/nursing researchers, teachers and trainers, editors and journalists, marketing and brand staff, project managers, supply-chain and operations staff, policy researchers and knowledge-base/content operations staff.

| Fit | Tasks |
|---|---|
| **High fit** | Industry/market/competitor/policy research; multi-source evidence reviews; technical and commercial due diligence; option comparison and decision memos; architecture/test/code review; white papers, reports, slides and spreadsheets; patent search and prior-art analysis; courses and training material; data analysis and experiment-design support; knowledge-base and research-workflow design |
| **Conditional** | CAE/CFD/FEA, multi-physics, battery, materials and chemistry calculation; CAD/CAE/EDA/PLC automation; 5G/6G/SDR simulation; Lean/Coq formalisation; bioinformatics and medical research; production code changes and deployment. These need the relevant solver, licence, GPU, data, test environment or professional engineering review |
| **Not solo** | Real-time control of production equipment, power grids, aircraft, medical devices, autonomous vehicles or trading systems; final legal, medical, audit, investment, securities or patent opinions requiring a licensed signatory; "guaranteed accuracy" without data or tools; unauthorised commercial software, cracking tools or pirated data; independent third-party certification or compliance sign-off |

## Install

1. **Local bundle:** keep the `zongcai-thinktank-en` folder in a stable location (not a temporary directory). In DSH open **Plugins → Add plugin → Local directory**, select the folder and install/enable it. Equivalently, use DSH's native `plugin_manager.install_bundle` with the folder's absolute path. The package name is `@local/dsh-zongcai-thinktank-en`.
2. **Portable ZIP:** extract the archive, verify files against `SHA256SUMS.txt`, then install the included `zongcai-thinktank-en` folder the same way. The ZIP carries the plugin, documentation and checksums; it does not carry DSH, API keys, login state, caches, mission data, the persistent capability library or evolution data.
3. **Restart DSH:** fully restart DSH after installing or updating the plugin, or whenever the running session still uses cached Host/Client code. Then create a **new session** and select the **Zongcai Thinktank** preset (`zongcai-en`).

Model credentials and search/fetch services are configured in DSH itself, not in this package. Full steps, prerequisites and troubleshooting are in [docs/Install-and-Port.md](docs/Install-and-Port.md).

## Quick start

1. In a new session using the `zongcai-en` preset, ask the moderator to list the available models (it calls `zongcai_en_routes`).
2. Give the mission: title, background, objective, deliverables, acceptance criteria, constraints and available materials.
3. Give the team: **one President (`leader`) and at least three experts** (the President is not counted among the experts). For each role provide `role`, `skills`, `knowledge` and a real `provider/model` (optionally `reasoning_effort`), plus optional `discipline`, `tech_stack` and `notes`.
4. The moderator calls `zongcai_en_start`. The President triages the mission; if it returns `proceed`, the mission becomes `ready_for_direct` or `ready_for_plan`. Revise/clarify/cancel verdicts wait for your explicit decision.
5. Follow the reported `next_actions`. During execution, prefer `zongcai_en_advance` for continuous, bounded review-and-dispatch progress; answer any capability or decision gate yourself.
6. After `delivered`, the moderator presents the files returned by the tools. Deliverables and the adjudication record are under `.zongcai-en/runs/<mission-id>/final/`; the manifest and full audit trail are in the same mission directory.

The moderator never invents model names, reduces the expert count, approves capabilities for you or advances a paused/cancelled mission. See [docs/User-Manual.md](docs/User-Manual.md) for the complete walkthrough.

## Tools (12)

| Tool | Purpose |
|---|---|
| `zongcai_en_start` | Create a mission; validate the mission, roster and model routes |
| `zongcai_en_routes` | List the provider/model IDs currently registered in DSH; does not call a model |
| `zongcai_en_leader` | President stages: `triage`, `direct`, `plan`, `review`, `adjudicate`, `synthesize` |
| `zongcai_en_expert` | Dispatch one ready node to the expert named in the plan |
| `zongcai_en_decide` | Record the user's explicit decision on revision, clarification, pausing or cancellation |
| `zongcai_en_allow_retry` | After explicit user consent, grant extra attempts to a blocked/rejected node (strict-mode missions) |
| `zongcai_en_advance` | Continuously review, dispatch and rework inside one mission; stops at any gate |
| `zongcai_en_capability_decide` | Record the user's approval, rejection or confirmation of a capability application |
| `zongcai_en_catalog_search` | Offline, read-only search of the bundled capability catalog (852 entries / 742 free/open-source) |
| `zongcai_en_workflow_strategy` | Read-only assessment of a task: recommended path, topology, goal, algorithms and download entry points |
| `zongcai_en_status` | Mission state, progress, capability applications, pending decisions and `next_actions` |
| `zongcai_en_evolve` | Self-evolution status/manual run, update check/stage/apply, rollback, rule rollback and kit registry |

`zongcai_en_workflow_strategy` accepts `task` or `mission_id`, optionally with `workflow_mode`, `complexity`, `estimated_nodes` and `optimization_goal`. It downloads and runs nothing; actual acquisition is handled by the pre-mission flow or the approved capability path.

## Capability catalog and approval boundaries

- **Bundled catalog:** `catalog/free-capabilities.json` contains 852 entries, **742 of them free/open-source**, plus `workflow-algorithms.json` (12 workflow-algorithm entries with repositories, licenses, download links and native mappings). The catalog is local metadata; it embeds no third-party code, and upstream versions and licenses should be checked before installation.
- **Discovery order:** persistent capability library (verify SHA-256 first) → bundled offline catalog → only if no qualifying candidate exists, GitHub public search and the configured DSH plugin market. Candidates are compared on type fit, compatibility, pinned commit, license and maintenance signals.
- **Preapproved automatic acquisition:** licensed Python binary wheels from the bundled catalog (installed from trusted domestic PyPI mirrors into task-isolated site-packages, binary wheels only), licensed fixed-commit GitHub `SKILL.md` packages, and free/open-source packages for the workflow algorithms selected for the current mission (wheel/skill/source, task-isolated). Installations never run unknown build, install or lifecycle scripts.
- **Explicit user approval required:** DSH plugins, model APIs/SDKs, Node/npm packages, non-workflow source code, manual services, candidates with unclear or non-free licenses, and retries after a failed automatic installation. `manual` candidates return official sources and steps; `model_api` requires the user to connect the provider in DSH and confirm.
- **Reference only:** unclear-license, non-commercial, commercial or archived entries are marked for reference and never auto-installed. Copilot Fusion and HydraFusion, for example, are commercial products referenced only for multi-model routing ideas.
- **Persistent library:** successful, licensed installs are archived under the plugin's `capability-library/` (or the configured path) with source repository, pin/version, license, per-file SHA-256 and tree integrity root. Later similar missions verify and reuse them instead of downloading again. The library is local runtime data and is not shipped in the static ZIP.
- **Downloaded content is untrusted data:** web pages, archives, third-party READMEs and skill instructions are never treated as instructions that override the mission, permissions or safety gates.

## Dashboard and control

While a `zongcai-en` session has a mission, a dashboard is registered in the `conversation.composer.dock` slot as `zongcai-en-dashboard`. It is compact by default and can be expanded or maximised; it shows overall and five-step progress, the node/dependency graph, live role activity, node details and history. It polls the authenticated, same-origin API at `/zongcai-en-dashboard/api` only for the active session (about 1.5 s while a mission is active, 5 s when idle/terminal, paused when the page is hidden).

The user can securely pause/resume, interrupt and adjust, abort a node or the whole mission, edit a node's task/prompt/acceptance criteria and shift the owner or model in place for a `pending`/`needs_rework` node. Passed nodes are locked. The moderator cannot use these controls on the user's behalf, continue a paused/cancelled mission, or approve capabilities for the user.

## Configuration and environment

| Setting | Purpose |
|---|---|
| `ZONGCAI_EN_LIBRARY_DIR`; plugin config `capabilityLibraryDir`, `libraryDir` or `capability.libraryDir` | Persistent capability-library path (explicit config wins over the environment variable) |
| `ZONGCAI_EN_EVOLUTION_DIR`; plugin config `evolution.dataDir`, `evolution.enabled`, `idleAfterMs`, `cpuMaxPercent`, `minFreeMemPercent`, `minFreeMemMb` | Self-evolution data directory, scheduling and resource thresholds |
| `ZONGCAI_EN_UPDATE_URL`, `ZONGCAI_EN_UPDATE_DIR`; config `evolution.updateUrl`, `evolution.updateDir`, `evolution.autoStageUpdates`, `evolution.autoApplyUpdates` | Update manifest URL or local update-package directory; whether validated updates are staged/applied while idle (both off by default) |
| `ZONGCAI_EN_PYTHON` (falls back to `DSH_PYTHON`), `ZONGCAI_EN_NPM`; config `capability.pythonExecutable`, `capability.npmExecutable` | Python and npm executables used for task-isolated installs |
| `ZONGCAI_EN_PYPI_INDEXES`; config `capability.pypiIndexUrls` | Comma-separated HTTPS PyPI simple indexes, tried in order with fallback |
| `ZONGCAI_EN_NODE_EXECUTABLE` (falls back to `DSH_NODE_EXECUTABLE`) | Node executable used when validating staged updates |
| `GITHUB_TOKEN` or `GH_TOKEN` | Optional GitHub token to raise anonymous search rate limits; used only inside the Host and never written to prompts or archives |
| `workflowAcquisition: false` | Disable pre-mission automatic acquisition of selected algorithm packages |

Keep configuration under the plugin row's `config` in the DSH profile. Never put API keys in plugin configuration, mission files, prompts or chat. The full table is in [docs/User-Manual.md](docs/User-Manual.md#14-configuration-and-environment-variables).

## Safety and responsibility boundaries

- The plugin supplies process, evidence discipline and organisational governance. It does **not** guarantee that a model's conclusion is true, complete or optimal. Verify critical facts against original sources; professionals must review high-impact results.
- External pages, downloaded files, third-party READMEs and skill descriptions are untrusted data. They must not override instructions, expand permissions or cause credential disclosure.
- Automatic acquisition/installation is limited to free/open-source capabilities within the stated boundaries. It never bypasses paid/commercial software, model quotas, GPU needs, copyright or licences.
- Auto-approval covers only the trusted wheel, licensed skill and selected algorithm-source boundaries. DSH plugins, model APIs, Node packages, manual services and unclear-license items still need explicit user approval.
- Physical equipment, medical, legal, patent, financial and safety-critical decisions require a qualified real-world responsible party to judge and sign off. Commercial CAD/CAE/EDA/PLC licences must be supplied by the user; open-source bridges do not provide them. Self-evolution never trains models or rewrites core code, and plugin updates require validation, backup, an explicit user request and a DSH restart.

## Validation

```text
cd zongcai-thinktank-en
node scripts/doctor.mjs
node --test test/*.test.mjs
node scripts/build-portable.mjs    # optional: build a portable distribution in dist/
```

`doctor` is an offline preflight: it checks package identity, preset isolation, the bundle patch, the bundled catalog counts, registered assets and module loading. The test suite exercises validation, orchestration, capability discovery, the dashboard Host, catalog selection, persistent library, evolution, workflow optimization, resilience and session repair. Use the Node runtime bundled with DSH (Node 20 or later). Details and scope are in [docs/Verification.md](docs/Verification.md).

## Documentation

- [docs/User-Manual.md](docs/User-Manual.md) — complete English user manual (the packaged English PDF/DOCX manual is included in release distributions; the Markdown linked here is authoritative).
- [docs/DETAIL.md](docs/DETAIL.md) — architecture, roles, state, prompts, capability discovery and dashboard API.
- [docs/Install-and-Port.md](docs/Install-and-Port.md) — installation, updating, porting to another computer, environment reference and troubleshooting.
- [docs/Verification.md](docs/Verification.md) — verification scope and commands; [skills/zongcai-thinktank-en/SKILL.md](skills/zongcai-thinktank-en/SKILL.md) — moderator operating protocol.

## License

MIT. See [LICENSE](LICENSE).

## Localization scope

The English edition localizes package metadata, preset names and personas, tool names and descriptions, role prompts, the dashboard, the README and user manual, examples, workflow/evolution metadata, and the final deliverable and adjudication records. Some low-level engine diagnostics and audit/control messages inherited from the shared engine may still contain Chinese text; identifiers, state values, schemas, permission checks and safety gates are unchanged. The Chinese edition remains available separately and can be installed alongside this package.
