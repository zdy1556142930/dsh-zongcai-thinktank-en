# Verification Overview

This page explains what is verified in Zongcai Thinktank, how to run the checks, what a healthy package looks like, and which safety properties are covered. It is a current-state verification scope, not a history log. It intentionally gives no pass counts: run the commands on the copy you intend to install.

Two layers matter:

1. **Offline preflight and automated tests** verify package structure, code paths and contracts using temporary files, local HTTP servers and controllable stand-ins for models and commands.
2. **Runtime verification in DSH** confirms the real installation, model routes, search/fetch services, browser rendering and provider behavior. Offline checks cannot replace it.

## 1. Commands

Run from the package directory (the Node runtime bundled with DSH, or Node.js 20 or later):

```text
cd zongcai-thinktank-en
node scripts/doctor.mjs
node --test test/*.test.mjs
```

Optional packaging and repair commands:

```text
node scripts/build-portable.mjs
node scripts/repair-poisoned-session.mjs --all --dry-run
node scripts/repair-poisoned-session.mjs --all
```

- `doctor` is read-only and makes no network calls. It exits non-zero when it finds a problem.
- The test command runs the full automated suite. Use a clean copy; the tests create temporary directories but should not need network access for core coverage.
- `build-portable.mjs` writes the portable ZIP, checksum manifest and sidecar under `dist/`. Treat its output as a transfer artifact, not as source.
- The repair script changes session files and must run only after DSH has fully exited. Always try `--dry-run` first and keep its backup.
- The repair script relies on Node's built-in zstd support; use a Node.js 24+ build (or an equivalent DSH-bundled runtime that provides zstd).

## 2. What the automated checks cover

### Package and bundle identity

- `package.json` name is `@local/dsh-zongcai-thinktank-en`; `portable.json` agrees.
- The bundle declares `./cordis.patch.yml`; the client export is `./client.js`, platform `web`.
- Presets are `zongcai-en` (moderator) and `zongcai-en-role` (controlled roles), with no Chinese-edition preset ids.
- The root-level `zongcai-en-dashboard-client` carrier exists with `dashboardClientOnly: true`; its Host `apply()` is side-effect-free (no Coordinator, library, tools or route).
- The required docs, skill protocol (`skills/zongcai-thinktank-en/SKILL.md`), locale files, icon and registries are present and loadable.
- The icon is a self-contained SVG with no script/foreignObject content.

### Catalog and registries

- `catalog/free-capabilities.json` has at least **852 entries** and at least **742 free/open-source** entries, unique ids and valid GitHub repository URLs.
- Entries expose a coherent license, category/tier, install mode and verification metadata; reference-only/non-commercial/unclear-license items are excluded from automatic installation.
- `workflow-algorithms.json` has 12 entries, including the commercial-only reference annotation; `evolution-kit.json` has 15 registrations including SkillOpt-Sleep.
- Catalog integrity, ranking and task-context prioritisation are covered by tests, including research/crawler/web-download weighting.

### Mission validation and the state machine

- Mission, roster and option validation: one President; at least three experts; unique ids; non-empty skills/knowledge; real provider/model shape; no API-key fields; numeric option ranges.
- Stage order and required fields, decision gates, explicit-consent rules, blocked/escalated handling, direct/workflow paths and terminal states.
- Model route prechecks and lossless canonical tool output.
- DAG validation: owners exist, each expert has substantive nodes, dependencies exist, no self-dependency or cycles, non-empty acceptance criteria.
- Plan optimisation: topological order, transitive reduction preserving critical edges, parallel layers, critical path, difficulty/routing hints.

### Execution, review and resilience

- Coordinator lifecycle from start through triage, plan, expert dispatch, review, rework, adjudication, synthesis and delivery using controlled model stand-ins.
- `zongcai_en_advance` reviews submitted nodes, dispatches ready nodes, reworks within limits, stops at gates/pause/cancel/budget and never creates a second mission.
- Data-gap and dependency behavior: ordinary incomplete dependencies still allow downstream work; failed critical dependencies skip downstream transitively; gap rework caps; default `continue` records incomplete nodes; `escalate` retains the human extra-attempt gate.
- All-nodes-unusable fallback produces the unfinished notice without calling adjudication/synthesis.
- Final text and manifest carry system-recorded gaps, node status counts and unfinished flags.
- Concurrency/routing controls: critical-path priority, bounded parallel dispatch with serial commit, auto-concurrency profiles, hardware guards, provider-level AIMD, 429 feedback, hard attempt timeout, failure-signature breaker, evidence cache (BM25 + lexical/CJK similarity, RRF, MMR), early-stop paths, model cascade/UCB1, HTN split and hedged attempts.
- Passed nodes are locked; user adjustments are versioned and injected into the next dispatch/review; a `submitted` node requeues to `needs_rework` when its acceptance contract changes.

### Capability discovery, approval and installation

- Bundled-catalog matching before external search; GitHub/plugin-market fallback only when no qualifying catalog candidate exists; source status is recorded honestly.
- Automatic approval only for clearly licensed catalog Python binary wheels, clearly licensed fixed-commit GitHub skills and pre-mission selected algorithm packages; DSH plugins, model APIs, Node packages, source/manual items, unclear licenses and failed auto-installs remain user-approved.
- Python wheels install only as binary wheels into task-isolated site-packages; sdist builds are rejected; npm installs use task isolation and `--ignore-scripts`; source is vendored without execution; skills are copied from pinned commits without overwriting existing names; DSH plugins go through the native manager and keep restart/build gates.
- Archive extraction protects against path traversal and symlinks; sizes, file counts and pinned revisions are bounded.
- Persistent library: object/index creation, per-file SHA-256 and tree-root verification, source/version/license metadata, reuse without re-download, skill copy into a new workspace, reference-only native plugins, tamper detection, corrupt-index handling and visible save failures.
- PyPI mirror ordering, HTTPS validation, per-mirror timeout/fallback and pip reports.

### Dashboard, control and client mount

- Real local HTTP tests of the authenticated dashboard route: session scoping, GET/HEAD snapshots, POST action allowlist, 64 KiB body limit, validation errors and refusal of methods/actions outside the contract.
- Control semantics: immediate interrupt cancels the active role and preserves committed results; safe pause waits for the current step; node abort requires edit/re-enable before continuing; whole-mission cancel is terminal; in-place reassignment validates the route, preserves the mission and other nodes, and records history; resume sends a complete DSH `UserMessage` (`id`, `role`, `content`, `source`).
- Client-module registration in a Node VM/fake client context: locale registration, `conversation.composer.dock` injection, `zongcai-en-dashboard` slot registration, preset-gated polling, compact/expanded/maximised constraints, portal and draft-cache behavior, Desktop `dsh-app:` same-origin URL branch, and absence of injected mode-switch/new-session behavior.
- Store index behavior: session→mission indexing, rebuild of missing indexes, recovery from damaged indexes and fallback to mission files.

### Evolution, updates and repair

- Statistics-only experience records; no mission body, keys, attachments or model replies are written to evolution data.
- Idle/resource gates, rule/profile application, snapshot retention, automatic regression rollback and manual `rollback_profile`.
- Update discovery from a local directory and manifest URL; SHA-256, package name/version checks, `doctor` and full-test validation before staging; auto-stage/auto-apply defaults off; explicit apply/backup/rollback behavior.
- Session repair of missing `role`/`id` fields in `user/message` and `agent/inbox/spliced.inserted` events, preserved other events, backup and zstd round-trip verification.

## 3. Expected package integrity

A healthy English-edition package has at least:

| Check | Expected |
|---|---|
| Package identity | `@local/dsh-zongcai-thinktank-en` in `package.json` and `portable.json` |
| Presets | `zongcai-en`, `zongcai-en-role` |
| Tool prefix | `zongcai_en_*` (12 tools registered by `index.js`) |
| Task directory | `<workspace>/.zongcai-en/runs/` |
| Dashboard | slot `zongcai-en-dashboard`; route `/zongcai-en-dashboard/api` |
| Skill | `skills/zongcai-thinktank-en/SKILL.md` with YAML frontmatter `name` and `description` |
| Catalog | 852 entries, 742 free/open-source |
| Workflow registry | 12 algorithm entries including the commercial reference entry |
| Evolution kit | 15 registrations including SkillOpt-Sleep |
| Docs | `README.md`, `docs/User-Manual.md`, `docs/DETAIL.md`, `docs/Install-and-Port.md`, `docs/Verification.md` |
| License | MIT in `LICENSE` and `package.json` |

For a portable ZIP, also verify the `.zip.sha256` sidecar (or compare the SHA-256 yourself) and check that `SHA256SUMS.txt` lists the extracted files. A distribution package may bundle the User Manual as PDF/DOCX in addition to the Markdown; the Markdown files in the package are authoritative. A distribution must not contain `.zongcai-en/`, API keys, credentials, login state, caches or `dist/` output.

## 4. Safety checks to confirm

- No credential or API key appears in plugin config, role config, mission JSON, tool output, catalog metadata or the package. DSH settings hold credentials; role and mission inputs reject key fields.
- Installed capabilities are task-isolated or workspace-isolated. System Python and global Node are not modified; task-isolated installs are reported with their real paths.
- Unknown build/install/lifecycle scripts are not executed. Python is binary-wheel only; npm uses `--ignore-scripts`; pinned source is not built; DSH plugins retain the native manager's build/restart decisions.
- Unclear/non-commercial/commercial licenses are reference-only and not auto-installed. Open-source bridges do not grant commercial CAD/CAE/EDA/PLC licenses.
- Web pages, archives, READMEs and skill text are treated as untrusted data and cannot add permissions or override approval gates. Search queries never carry customer names, secrets or private mission data.
- Automatic approval is limited to the stated wheel/skill/algorithm-source boundaries; everything else waits for the user's explicit decision. The moderator cannot approve on the user's behalf.
- A `passed` node is immutable; pause/cancel/lead gates stop advancement; a cancelled mission is terminal. Runtime pause/interrupt honors DSH/provider cancellation signals, but provider-side compute may already be in flight.
- Self-evolution stores statistics only and cannot rewrite code or bypass gates. Updates require an explicit user request for apply/rollback, are backed up and need a DSH restart.
- High-impact domains require qualified human review and sign-off; `manifest.json` checks artifact presence/shape, not semantic truth.

## 5. Runtime acceptance checklist

After installing the package in DSH:

1. On the Plugins page, the plugin is installed and enabled.
2. A new session can select the `zongcai-en` preset; the existing DSH mode rules are unchanged.
3. `zongcai_en_routes` lists real providers/models on this machine.
4. Configure model credentials and verify search/fetch services before evidence tasks.
5. Run a small mission with one President and three experts. Confirm triage, the chosen direct or workflow path, node review and final delivery.
6. For a multi-node mission, open the dashboard and confirm graph/progress/activity. Then test safe pause, interrupt, resume, node edit/re-enable and in-place reassignment as appropriate. These are user actions; automated tests do not guarantee any specific commercial provider's cancellation latency.
7. Restart DSH and confirm the preset, dashboard and stored mission history still load. A persisted mission is not silently reported as actively running.
8. If you use the capability library, evolution or update actions, confirm the configured directories are writable and inspect `zongcai_en_status` / `zongcai_en_evolve status`.

## 6. Interpreting results

- `doctor` reports `offlineChecks: passed|failed`, a `problems` list and informational `notes` (including runtime-data warnings). Fix every problem before installing; do not zip an uncleaned working directory for distribution.
- A failing test list should be treated as a blocker for the copy under test. Re-extract from the verified archive and compare hashes before debugging.
- The suite uses controlled model and command stand-ins for deterministic coverage. It does not prove that every external model provider behaves correctly, that a particular commercial licence is available, or that a third-party repository remains unchanged; check upstream versions/licenses and verify real outputs in your environment.
- `docs/Install-and-Port.md` covers installation, update, portability, environment variables and troubleshooting. `docs/User-Manual.md` covers product use. `docs/DETAIL.md` covers architecture and internal contracts.
