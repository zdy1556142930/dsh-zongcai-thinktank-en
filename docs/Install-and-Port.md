# Installing, Updating and Porting Zongcai Thinktank

This guide covers the English edition of Zongcai Thinktank (`@local/dsh-zongcai-thinktank-en`) on a new or existing DeepSeek Harness (DSH) installation, updating it, moving it to another computer, configuration and troubleshooting. For the complete usage walkthrough see [User-Manual.md](User-Manual.md); for architecture see [DETAIL.md](DETAIL.md).

## 1. What you receive

- `zongcai-thinktank-en/` — the DSH bundle (`dsh-bag`) and runnable source directory. Install this folder.
- `Zongcai-Thinktank-dsh-portable-<semver>.zip` — a portable distribution for copying to another computer. After extraction it contains `zongcai-thinktank-en/`, `SHA256SUMS.txt`, `portable-info.json` and `START-HERE-dsh-portable.md`. A `.sha256` sidecar accompanies the ZIP.
- The archive contains code, documentation, examples, tests and a version/checksum manifest only. It contains **no DSH runtime, API keys, login state, caches, mission data, persistent capability library or evolution data**.

## 2. Prerequisites

1. A running DeepSeek Harness with session and plugin pages. The bundle targets DSH 0.4-series interfaces. `package.json` declares no `engines.dsh` gate, so DSH will not reject it by version, but a major DSH upgrade should be revalidated with the doctor, tests and a real session.
2. Real model credentials configured in DSH (**Settings → Models/Providers**), and a `provider/model` route that exists on that machine.
3. For online work, working search/fetch services in DSH.
4. For task-isolated Python wheel or npm installs: a Python executable (`python`, `python3` or `py -3`) and/or npm available to the DSH host. They can be pointed to explicitly with `ZONGCAI_EN_PYTHON` / `ZONGCAI_EN_NPM`.
5. For packaging, tests or offline doctor: Node.js 20 or later (the Node runtime bundled with DSH is suitable).

The core plugin has no third-party npm dependencies and requires no build step.

## 3. Install on a computer

### 3.1 From the portable ZIP

1. Extract the archive to a stable folder. Avoid temporary or auto-cleaned directories. Paths with spaces or non-ASCII characters are acceptable; keep the internal relative structure unchanged.
2. Optionally verify integrity. On Windows PowerShell, compare `Get-FileHash .\Zongcai-Thinktank-dsh-portable-<semver>.zip -Algorithm SHA256` with the value in the `.sha256` sidecar. The extracted files are listed in `SHA256SUMS.txt`.
3. In DSH open **Plugins → Add plugin → Local directory** and select the extracted `zongcai-thinktank-en` folder. Install and enable it.
4. Equivalently, use DSH's native `plugin_manager.install_bundle` with the absolute path of that folder.
5. If DSH reports that a restart is required, or the running session still uses older code, fully exit and restart DSH.
6. Create a **new session**, then select the **Zongcai Thinktank** preset (`zongcai-en`) in the mode menu.

### 3.2 From a local source directory

The same `zongcai-thinktank-en` folder can be installed directly without a ZIP. Keep it in a stable location. DSH may treat it as a linked/unmanaged plugin; in that case a fully restart is required after code changes. A local link is convenient for development, while a copied or packaged folder is usually safer for long-term use.

### 3.3 First-run checks

1. On the Plugins page, confirm Zongcai Thinktank is installed and enabled.
2. In a new `zongcai-en` session, have the moderator call `zongcai_en_routes`. The result must list actual registered providers/models; this call does not invoke a model.
3. Begin a small task with one President and at least three experts, using real routes. Confirm the state moves through `triage` and either `direct` or `plan → executing → review`.

If the preset does not appear, verify that the **English** folder was installed, the plugin is enabled and DSH was restarted. If the preset opens but a model call fails, the issue is in the DSH route/credential configuration, not the plugin's install.

## 4. Updating the plugin

### 4.1 Manual replacement

1. Back up the plugin folder, especially `capability-library/` and `evolution/` if they are stored inside it, plus any mission archives you want to keep.
2. Install or replace the package with the supplied update (prefer installing a fresh folder rather than overwriting a running one).
3. Fully restart DSH so the Host and Client modules reload.
4. Check the plugin page and have the moderator call `zongcai_en_status` or `zongcai_en_routes`.
5. Mission archives on disk remain readable; old running mission state is not resumed automatically unless it was already persisted and the mission is still in a resumable state.

### 4.2 Built-in update actions

`zongcai_en_evolve` provides validated update handling:

| Action | Meaning |
|---|---|
| `check_update` | Look for a newer package in the local update directory or at the manifest URL; records availability and source status |
| `stage_update` | Download/extract the package, verify SHA-256 and package-name/version consistency, run `doctor` and the full test suite, but do not replace the running source |
| `apply_update` | Back up and replace the plugin source with a verified staged update; requires an explicit user request and a later DSH restart |
| `rollback` | Restore the most recent source backup; then restart DSH |
| `status` | Show idle scheduling, resource thresholds, experience statistics, current rules, snapshots and update state |

Update sources:

- **Local directory:** `ZONGCAI_EN_UPDATE_DIR` (default `<package>/../dist`) containing `*-dsh-portable-<semver>.zip` and a matching `.zip.sha256` sidecar. The newest higher version is selected. A missing or unreadable sidecar is reported as `missing_sha256`.
- **Manifest URL:** `ZONGCAI_EN_UPDATE_URL` returns JSON with `version`, `zipUrl`, `sha256` and optional `notes`, for example:

```json
{
  "version": "0.11.0",
  "zipUrl": "https://example.invalid/zongcai/Zongcai-Thinktank-dsh-portable-0.11.0.zip",
  "sha256": "<64-hex-sha256>",
  "notes": "Optional descriptive notes"
}
```

`zipUrl` is resolved relative to the manifest URL if it is not absolute. The update must be a higher version than the installed package. Downloads are bounded in size; SHA-256, package identity, `doctor` and the tests must pass before staging is accepted.

Checks and staging are idle-only by default. `autoStageUpdates` and `autoApplyUpdates` are both off by default (`evolution.autoStageUpdates`, `evolution.autoApplyUpdates`). `apply_update` and `rollback` must only be invoked on the user's explicit request because they replace plugin source files. Always restart DSH afterwards.

## 5. Porting to another computer

### 5.1 Copy list

| Item | Copy? | Notes |
|---|---|---|
| `zongcai-thinktank-en/` package folder | Yes | Install it on the target machine; do not copy over a running install |
| Portable ZIP, `SHA256SUMS.txt`, `portable-info.json` | Optional | Useful for transfer verification and manual installation |
| `capability-library/` | Optional | Persistent approved open-source installs. Copy to the same configured path if you want reuse; otherwise it is recreated/populated on demand. Upstream packages may have platform-specific wheels |
| `evolution/` | Optional | Local rule/experience data and snapshots. Copy only if you want to retain the learned profile |
| `.zongcai-en/runs/` (mission archives) | Optional | Copy into a workspace if you need the audit trail. Resuming a mission may reference task-isolated runtime/vendor paths from the old computer |
| DSH profile configuration, model credentials, login state | No | Reconfigure in DSH on the target machine; keys are intentionally not part of the package or mission archives |
| `dist/`, caches, temporary test output | No | Rebuild or regenerate; `build-portable.mjs` recreates distribution output |

### 5.2 Steps on the target machine

1. Install DSH and configure model credentials and search/fetch services.
2. Copy and extract the package; verify hashes.
3. Install the `zongcai-thinktank-en` folder as in section 3 and restart DSH.
4. If you brought a capability library or evolution data, place it at the configured path and make sure the DSH user can read/write it. Use absolute paths for `capabilityLibraryDir` / `ZONGCAI_EN_LIBRARY_DIR` and `evolution.dataDir` / `ZONGCAI_EN_EVOLUTION_DIR` if the directory is not inside the package.
5. Recreate role rosters and model routes using `zongcai_en_routes` on the target machine. Do not assume the old computer's provider IDs or model IDs exist there.
6. Optional: copy mission archives into the target workspace to retain audit history. If you need to continue an unfinished mission, verify its `runtime/`, `vendor/`, `artifacts/` and referenced absolute paths before dispatching more work.
7. Run `node scripts/doctor.mjs` if Node is available, then create a session and perform a small test mission.

**Model configuration is machine-local.** Skills, roles, knowledge and model routes are inputs supplied at mission start or learned from the local environment; they are not portable credentials. API keys, OAuth sessions and provider quotas do not travel with the package.

## 6. Configuration reference

Put configuration under the plugin row's `config` in the DSH profile. Environment variables are useful for machine-wide setup. Explicit plugin config wins over the environment for the capability-library path; the update settings read `evolution` config then the environment.

| Environment variable | Plugin config | Purpose |
|---|---|---|
| `ZONGCAI_EN_LIBRARY_DIR` | `capabilityLibraryDir`, `libraryDir` or `capability.libraryDir` | Persistent capability-library path; default `<package>/capability-library` |
| `ZONGCAI_EN_EVOLUTION_DIR` | `evolution.dataDir` | Self-evolution data directory; default `<package>/evolution` |
| `ZONGCAI_EN_UPDATE_URL` | `evolution.updateUrl` | Update manifest URL |
| `ZONGCAI_EN_UPDATE_DIR` | `evolution.updateDir` | Local update package directory; default `<package>/../dist` |
| `ZONGCAI_EN_NODE_EXECUTABLE` (or `DSH_NODE_EXECUTABLE`) | `evolution.nodeExecutable` | Node executable used when validating updates |
| `ZONGCAI_EN_PYTHON` (or `DSH_PYTHON`) | `capability.pythonExecutable` | Python executable for task-isolated wheel installs |
| `ZONGCAI_EN_NPM` | `capability.npmExecutable` | npm executable for task-isolated Node installs |
| `ZONGCAI_EN_PYPI_INDEXES` | `capability.pypiIndexUrls` | Comma-separated HTTPS PyPI simple indexes, tried in order with fallback |
| `GITHUB_TOKEN` or `GH_TOKEN` | `capability.githubToken` | Optional GitHub search rate-limit token; used only inside the Host and never written to prompts or archives |

Other relevant config keys:

- `workflowAcquisition: false` disables the pre-mission automatic acquisition of free/open-source packages for selected workflow algorithms.
- `evolution.enabled`, `evolution.idleAfterMs` (default 600000), `evolution.checkIntervalMs` (default 300000), `evolution.cpuMaxPercent` (20), `evolution.minFreeMemPercent` (20), `evolution.minFreeMemMb` (1024), `evolution.autoCheckUpdates` (true), `evolution.autoStageUpdates` (false), `evolution.autoApplyUpdates` (false).
- `roleDisposeDeadlineMs` bounds the wait for cancelled role resources (clamped to 1000–60000 ms; default 60000).
- `runsDir` changes the mission directory relative to the workspace (default `.zongcai-en/runs`).

Example plugin config (the exact loader entry may differ by DSH profile; keep the keys under the plugin's `config`):

```yaml
capabilityLibraryDir: D:\ZongcaiLibrary
evolution:
  dataDir: D:\ZongcaiEvolution
  autoStageUpdates: false
  autoApplyUpdates: false
workflowAcquisition: true
```

Defaults for the built-in PyPI index order are Tsinghua, Aliyun, Tencent Cloud, Huawei Cloud and USTC simple mirrors. Custom indexes must be HTTPS; invalid entries are ignored and defaults are used if none remain. Never put API keys in plugin configuration, role configs, mission files or chat.

## 7. Isolated dependencies and permissions

- **Python wheels:** installed with `pip --only-binary=:all:` into the mission's `runtime/python/site-packages`; no sdist builds, no `setup.py`, no system Python changes. The role prompt receives the actual paths/usage.
- **npm packages:** installed in the mission's `runtime/node` with `--ignore-scripts --save-exact`; no lifecycle scripts and no global Node changes.
- **Skills:** a pinned-commit archive is downloaded and only the declared/relevant `SKILL.md` directory is copied into workspace `.dsh/skills`; existing same-name skills are not overwritten. Large skill packs select a limited number of relevant skills rather than installing everything.
- **Source:** pinned commit downloaded and extracted only to mission `vendor`; no build or install is executed.
- **DSH plugins:** passed to DSH's native plugin manager with a pinned release; DSH retains its compatibility, build-script and restart decisions. The plugin never auto-approves third-party build scripts or silently restarts DSH.
- **License boundaries:** commercial CAD/CAE/EDA/PLC software and licences must be installed and licensed by the user. Open-source bridges do not supply them, and manual items are not auto-installed. Model weights, API quotas, GPU time and paid services are not provided by the plugin.
- **Marketplace service:** capability discovery falls back to the profile's `pluginMarket` service only when the catalog has no qualifying candidate. If the service is unavailable or has no configured index, the result is recorded truthfully. Configure market indexes in DSH if you want that fallback.
- **Workspace write scope:** DSH's permissions and sandbox still apply. Experts write under `.zongcai-en/runs/<mission>/artifacts/...` by convention, but this is not an operating-system-level isolation boundary; use separate worktrees/copies for important code changes and have the President review diffs.

## 8. Troubleshooting

| Symptom | Checks and remedy |
|---|---|
| Preset not in the mode menu | Confirm the English package folder was installed and enabled; fully restart DSH; check that the bundle patch loaded. A linked plugin may require a restart to pick up changes |
| Model route fails (401, connection, unavailable) | Verify provider credentials and model IDs in DSH; call `zongcai_en_routes`; use the dashboard's in-place owner/model reassignment for an unfinished node; do not rebuild the mission |
| "Incompatible version" or plugin not loading | The manifest declares no `engines.dsh` hard gate. Check DSH logs/source for the actual load error; a future major DSH API change may need a plugin update. Do not bypass native plugin safety controls |
| Dashboard missing | Session must use `zongcai-en`; plugin must be enabled; the dashboard container must not be collapsed. Other presets intentionally do not render it |
| Dashboard "Failed to fetch" on Desktop | Desktop pages use `dsh-app:`; the client selects a same-origin relative API URL. Verify the current Web Host loaded the client and that no proxy blocks the route. Restart/update DSH if the module is stale |
| Repeated `messages[...]: missing field role` / `INVALID_REQUEST` after resuming | Exit DSH completely, back up the session, run `node scripts/repair-poisoned-session.mjs --all --dry-run`, then `--all`; restart and resume. The repair script needs a Node build with built-in zstd support (Node.js 24+); reinstallation does not repair existing session history |
| Capability library or evolution directory unavailable | Point to a writable path via config or environment; the default plugin directory may be read-only. Check permissions of the target path |
| Python/npm install unavailable | Install a runtime or set `ZONGCAI_EN_PYTHON` / `ZONGCAI_EN_NPM`; if no compatible wheel or package manager exists, the application becomes a documented manual step |
| GitHub search limited/unavailable | The plugin still uses the offline catalog and reports source status. Optionally set `GITHUB_TOKEN`/`GH_TOKEN`; anonymous rate limits apply |
| Plugin market unavailable/not configured | Configure a trusted market index in DSH or rely on the bundled catalog. The plugin does not ship a market index and does not invent results |
| A capability is reported as "not installed" | A catalog recommendation is not an installation. Approve the application, wait for the actual install/restart, and confirm with `zongcai_en_capability_decide action=confirm_installed` when prompted |
| Update not applied | `zongcai_en_evolve status`; fully restart DSH after apply. Ensure the staged package passed validation. Use `rollback` if the updated plugin misbehaves |
| Update check says `missing_sha256` | Place the `.zip.sha256` sidecar beside the local ZIP or supply `sha256` in the manifest |
| `doctor` fails before install | Run it from the package directory with Node 20+; read the reported `problems` (missing docs/skill files, catalog counts, module import errors) and re-extract a complete package |
| Operations are unexpectedly slow | Check model/provider response times, concurrency windows, hardware guards and provider rate limiting; inspect the dashboard activity and mission `state.concurrency`/ledger. Actual timing depends on the local model services |

## 9. Install/update checklist

1. Package intact and hash-verified; folder at a stable path.
2. Plugin installed and enabled; DSH fully restarted.
3. New `zongcai-en` session shows the preset; `zongcai_en_routes` returns real routes.
4. Model credentials and search/fetch services configured in DSH; no keys in plugin config.
5. Test mission with one President and at least three experts reaches `triage` and either `delivered` (direct) or the planned workflow states.
6. Capability library and evolution paths are writable (or left at a writable default).
7. If porting: missions, library and evolution data copied intentionally; old absolute paths and model IDs reviewed.
8. If updating: backup taken, validation passed, DSH restarted, and `zongcai_en_evolve status` checked.
