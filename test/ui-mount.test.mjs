import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { promises as fs } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { apply } from '../index.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function topLevelInsertBlocks(patch) {
  const lines = patch.split(/\r?\n/)
  const insertAt = lines.findIndex(line => line.trim() === '- insert:')
  assert.ok(insertAt >= 0, 'patch must contain a top-level insert list')
  const blocks = []
  let current = null
  for (let i = insertAt + 1; i < lines.length; i++) {
    const line = lines[i]
    if (/^    - id: /.test(line)) {
      if (current) blocks.push(current.join('\n'))
      current = [line]
      continue
    }
    if (/^\S/.test(line)) {
      if (current) blocks.push(current.join('\n'))
      current = null
      break
    }
    if (current) current.push(line)
  }
  if (current) blocks.push(current.join('\n'))
  return blocks
}

test('挂载补丁同时保留预设内 Host 插件并增加根级 Client 载体行', async () => {
  const patch = await fs.readFile(path.join(root, 'cordis.patch.yml'), 'utf8')
  const blocks = topLevelInsertBlocks(patch)
  assert.equal(blocks.length, 3, 'only the two presets and the root client carrier may be top-level rows')
  const preset = blocks.find(block => /^    - id: preset-zongcai-en$/m.test(block))
  const rolePreset = blocks.find(block => /^    - id: preset-zongcai-en-role$/m.test(block))
  const carrier = blocks.find(block => /^    - id: zongcai-en-dashboard-client$/m.test(block))
  assert.ok(preset, 'moderator preset row must exist')
  assert.ok(rolePreset, 'role preset row must exist')
  assert.ok(carrier, 'top-level client carrier row must exist')
  assert.match(preset, /^          - id: zongcai-thinktank-en$/m)
  assert.match(preset, /^            name: '@local\/dsh-zongcai-thinktank-en'$/m)
  assert.doesNotMatch(preset, /dashboardClientOnly:\s*true/)
  assert.match(carrier, /^      name: '@local\/dsh-zongcai-thinktank-en'$/m)
  assert.match(carrier, /^        dashboardClientOnly: true$/m)
  assert.doesNotMatch(carrier, /^        plugins:/m, 'carrier must not contain a nested Host plugin list')
})

test('顶层 Client 载体在 Host 端完全无副作用，不创建持久库或 Coordinator', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-client-only-'))
  const libraryDir = path.join(temp, 'must-not-be-created')
  const oldLibraryDir = process.env.ZONGCAI_EN_LIBRARY_DIR
  process.env.ZONGCAI_EN_LIBRARY_DIR = libraryDir
  const forbiddenCtx = new Proxy({}, {
    get(_target, property) {
      throw new Error(`client-only carrier touched Host context: ${String(property)}`)
    },
  })
  try {
    assert.doesNotThrow(() => apply(forbiddenCtx, { dashboardClientOnly: true }))
    await assert.rejects(() => fs.access(libraryDir), /ENOENT/)
  } finally {
    if (oldLibraryDir === undefined) delete process.env.ZONGCAI_EN_LIBRARY_DIR
    else process.env.ZONGCAI_EN_LIBRARY_DIR = oldLibraryDir
    await fs.rm(temp, { recursive: true, force: true })
  }
})

test('客户端包声明、浏览器工厂与会话槽位注册相互一致（无需浏览器）', async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
  const source = await fs.readFile(path.join(root, 'client.js'), 'utf8')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.equal(pkg.exports?.['./client'], './client.js')
  assert.match(source, /protocol === 'dsh-app:'\) return path/, 'Desktop must use same-origin relative dashboard requests')
  assert.match(source, /const \[collapsed, setCollapsed\] = useState\(true\)/, 'dashboard must open in its compact strip during long missions')
  assert.match(source, /\.zc-d-card\{[^}]*max-height:min\(52vh,520px\)/, 'expanded dashboard must be height-bounded')
  assert.match(source, /\.zc-d-graph-scroll\{[^}]*max-height:280px/, 'large battle maps must scroll inside a bounded viewport')

  let registration
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { registration = value } } },
  }, { filename: 'client.js' })
  assert.equal(registration?.id, pkg.name)
  const React = { createElement() { return null } }
  const plugin = registration.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected client external: ${specifier}`)
  })
  assert.equal(plugin.inject.join(','), 'slots,locale')
  assert.doesNotMatch(source, /ModeSwitchBar|ZongcaiDock|uiWorkspace|startSession|data-action': 'switch-mode'/, 'the removed mode-switch entry must stay out of the client')

  const calls = {}
  const ctx = {
    effect(effect, label) {
      calls.effect = label
      const cleanup = effect()
      assert.equal(typeof cleanup, 'function')
      return cleanup
    },
    locale: {
      register(namespace, dictionaries) {
        calls.locale = { namespace, zh: Object.keys(dictionaries.zh).length, en: Object.keys(dictionaries.en).length }
        return () => {}
      },
      bind(namespace) { calls.bind = namespace; return key => key },
    },
    slots: {
      inject(slot, callback) { calls.injectedSlot = slot; return callback() },
      register(options, component) {
        calls.slot = options
        calls.component = component
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  assert.match(calls.effect, /^zongcaiEnDashboard:/)
  assert.equal(calls.locale.namespace, 'zongcaiEnDashboard')
  assert.ok(calls.locale.zh > 20 && calls.locale.en > 20)
  assert.equal(calls.bind, 'zongcaiEnDashboard')
  assert.equal(calls.injectedSlot, 'conversation.composer.dock')
  assert.deepEqual(
    { name: calls.slot.name, id: calls.slot.id, order: calls.slot.order },
    { name: 'conversation.composer.dock', id: 'zongcai-en-dashboard', order: 25 },
  )
  assert.equal(typeof calls.component, 'function')
})

test('已移除标准/聊天/创造模式切换入口，不再注入模式切换或会话创建服务', async () => {
  const source = await fs.readFile(path.join(root, 'client.js'), 'utf8')
  for (const token of ['ModeSwitchBar', 'ZongcaiDock', 'uiWorkspace', 'startSession', 'switch-mode', 'modeStandard', 'modeChat', 'modeCreator', 'modeLocked', 'agentPresetSelectable']) {
    assert.ok(!source.includes(token), `removed mode-entry token still present: ${token}`)
  }
})

test('看板普通展开可放大为近全屏浮层，并可还原、收起或按 Esc 退出', async () => {
  const source = await fs.readFile(path.join(root, 'client.js'), 'utf8')
  assert.match(source, /const \[maximized, setMaximized\] = useState\(false\)/)
  assert.match(source, /'data-maximized': maximized \? 'true' : 'false'/)
  assert.match(source, /'data-action': maximized \? 'restore' : 'maximize'/)
  assert.match(source, /maximize: '放大', restore: '还原'/)
  assert.match(source, /maximize: 'Enlarge', restore: 'Restore'/)
  assert.match(source, /event\.key === 'Escape'/)
  assert.match(source, /className: 'zc-d-backdrop'/)
  assert.match(source, /Portal: props\.useDocumentPortal\(\)/, 'the maximized overlay must use DSH document portal, not the composer dock')
  assert.match(source, /const Portal = props\.Portal \?\? React\.Fragment/)
  assert.match(source, /maximized \? h\(Portal, null, shell\) : shell/)
  assert.match(source, /function useCachedState\(cache, key, initial\)/)
  assert.match(source, /cache\[key\] = value/)
  assert.match(source, /const detailsCacheRef = useRef\(\{\}\)/)
  assert.match(source, /cache: detailsCache/)
  assert.match(source, /\.zc-d-card\[data-maximized="true"\]\{position:fixed;[^}]*inset:clamp\(8px,2vh,24px\) clamp\(8px,2vw,32px\);[^}]*max-width:none;max-height:none/)
  assert.match(source, /\.zc-d-card\[data-maximized="true"\] \.zc-d-graph-scroll\{max-height:min\(58vh,720px\)\}/)
  assert.match(source, /onClick: \(\) => \{ setCollapsed\(v => !v\); setMaximized\(false\) \}/)
})

test('看板只在当前预设活动时轮询：空闲降频、无变化不重渲染、无运行角色不跑计时器', async () => {
  const source = await fs.readFile(path.join(root, 'client.js'), 'utf8')
  assert.match(source, /agentPreset === 'zongcai-en'/)
  assert.match(source, /schedule\(activeMissions > 0 \? 1500 : 5000\)/)
  assert.match(source, /serialized !== lastPayloadRef\.current/)
  assert.match(source, /if \(!dashboardActive \|\| !hasActiveRole\) return undefined/)
  assert.doesNotMatch(source, /setInterval\(poll, 750\)/)
  assert.ok(!source.includes('const timer = setInterval(poll'), 'must not use an unconditional polling interval')
})
