/**
 * 总裁智囊团 · graphical mission dashboard.
 * Plain dynamic Client module: React comes from the DSH browser module table.
 * Host state is authoritative; this file only renders snapshots and sends
 * explicit pause/resume/cancel requests to our authenticated local endpoint.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-zongcai-thinktank-en',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React
    const NS = 'zongcaiEnDashboard'
    const zh = {
      title: '总裁智囊团 · 实时作战看板', noTask: '暂无任务', collapse: '收起', expand: '展开', maximize: '放大', restore: '还原', maximizeHint: '放大看板到接近整个窗口；按 Esc 或点击“还原”返回。', restoreHint: '还原为普通展开看板。',
      progress: '交付节点完成度', preparing: '正在生成作战图…', activeNow: '当前活动', waiting: '等待下一步动作',
      elapsed: '已运行', seconds: '秒', attempts: '第 {n} 次尝试', attempt: '尝试', score: '评分', dependencies: '前置节点',
      none: '无', feedback: '总裁评审反馈', summary: '成果摘要', nodeError: '最近错误', responsible: '负责专家',
      pause: '安全暂停', safePausing: '已请求安全暂停…', interrupt: '打断并调整', interrupting: '正在打断…', resume: '继续任务', resuming: '正在恢复…', cancel: '中止整个任务', confirmCancel: '再次点击确认中止',
      interruptNode: '打断此节点', abortNode: '中止此节点', abortingNode: '正在中止节点…', retry: '重试',
      safePausedNotice: '当前步骤已正常完成并保存；任务安全暂停在下一步骤启动前。可查看或调整节点，再继续任务。',
      interruptedNotice: '当前角色调用已被实时打断，此前已提交的成果保留，未完成调用不消耗有效尝试。可先修改任务内容、验收标准或提示词，再继续任务。',
      abortedNotice: '节点已中止，不能直接继续。请点选对应节点，在详情中修改任务内容/提示词后重新启用；也可以中止整个任务。',
      safePendingNotice: '已请求安全暂停：当前角色会继续完成并保存结果，之后停在下一步骤前，不会启动新节点。需要即时停止请使用“打断”。',
      editNode: '调整任务 / 提示词', editAbortedNode: '修改并重新启用节点', editingNode: '节点任务与提示词调整', saveAdjust: '保存调整', savingAdjust: '正在保存…', cancelEdit: '取消编辑', reopenHint: '保存后会重新启用该节点；可修改任务内容、交付物、验收标准、技术指导或补充指令。',
      revertNotice: '这是带版本的追加调整；原计划保留在任务档案，新要求将自动写入下一次专家派工与总裁评审提示词。', adjustHistory: '已应用用户调整', adjustVersion: '第 {n} 版', instruction: '补充指令（纠偏/偏好）', instructionPh: '例如：优先采用近三年官方数据；不要沿用上一版口径；先解释关键假设再给结论。',
      taskField: '任务内容', deliverableField: '交付物', acceptanceField: '验收标准（每行一条）', guidanceField: '技术指导 / 提示词补充', guidancePh: '补充方法、边界、证据或输出格式要求；不要写密钥或敏感凭据。',
      adjustedSaved: '调整已保存。若任务仍暂停，请核对后点击“继续任务”。', resumeNeedsFix: '先修改并重新启用已中止节点', abortConfirmHint: '二次确认可避免误中止；中止整个任务不可恢复。',
      requiredAdjust: '任务内容、交付物与至少一条验收标准不能为空。',
      pausedNotice: '任务已实时暂停。点击“继续任务”后会唤醒主持人读取真实状态，从安全边界恢复，不会重复已完成节点。',
      stoppingNotice: '打断信号已发送，正在中止当前角色调用并等待其释放资源…', boundaryPaused: '任务在步骤边界暂停，尚未启动新的角色调用。',
      graphEmpty: '作战图尚未生成', graphEmptyHint: '总裁完成合理性诊断并提交作战方案后，这里会显示节点、依赖、负责人、尝试次数和评审结果。',
      pendingCapability: '待批准能力申请', refresh: '自动刷新', selectMission: '选择任务', openFinal: '查看交付文件路径',
      legendPending: '待执行', legendActive: '进行中', legendSubmitted: '待评审', legendPassed: '已通过', legendRework: '需返工', legendBlocked: '阻塞',
      errorPrefix: '看板连接失败：', noNodes: '尚无执行节点', total: '节点总数', retry: '重试',
      reassign: '原地换人 / 换模型', reassignTitle: '原地更换负责人 / 模型',
      reassignHint: '保留当前任务编号、计划、已通过成果和其他节点，只改本节点的执行者或模型；不会重新开始任务。',
      reassignOwner: '负责人', reassignProvider: '模型提供者（provider）', reassignModel: '模型 ID', reassignEffort: '推理等级（可选）', reassignEffortPh: '例如 high / medium；留空使用默认',
      reassignOwnerHint: '换人后默认填入该专家名册中的模型；也可以修改为本机已注册的其他 provider/model，仅影响本节点。', reassignSave: '校验并改派', reassignSaving: '正在校验新路由…',
      reassignSaved: '已改派并保存。主持人会从当前任务继续；若任务已暂停，请点“继续任务”。', reassignNoChanges: '负责人和模型路由均未变化。', reassignRequired: 'provider 和 model 不能为空。', reassignHistory: '原地改派记录',
    }
    const en = {
      title: 'Zongcai Thinktank · Live mission board', noTask: 'No missions', collapse: 'Collapse', expand: 'Expand', maximize: 'Enlarge', restore: 'Restore', maximizeHint: 'Enlarge the board to nearly fill the window; press Esc or click Restore to return.', restoreHint: 'Return to the normal expanded board.',
      progress: 'Deliverable-node completion', preparing: 'Building the execution graph…', activeNow: 'Now running', waiting: 'Waiting for the next action',
      elapsed: 'Elapsed', seconds: 's', attempts: 'Attempt {n}', attempt: 'Attempts', score: 'Score', dependencies: 'Dependencies',
      none: 'None', feedback: 'President review feedback', summary: 'Result summary', nodeError: 'Last error', responsible: 'Responsible expert',
      pause: 'Safe pause', safePausing: 'Safe pause requested…', interrupt: 'Interrupt & adjust', interrupting: 'Interrupting…', resume: 'Resume mission', resuming: 'Resuming…', cancel: 'Abort whole mission', confirmCancel: 'Click again to abort mission',
      interruptNode: 'Interrupt this node', abortNode: 'Abort this node', abortingNode: 'Aborting node…', retry: 'Retry',
      safePausedNotice: 'The current step completed and was saved. The mission is safely paused before the next step; inspect or adjust nodes, then resume.',
      interruptedNotice: 'The active role call was interrupted. Previously committed work is kept and the unfinished call consumes no valid attempt. You can revise task content, acceptance criteria or prompts before resuming.',
      abortedNotice: 'One or more nodes are aborted, so resume is blocked. Select the node, revise its task/prompt and re-enable it, or abort the whole mission.',
      safePendingNotice: 'Safe pause requested: the current role will finish and save its result, then pause before the next step. Use Interrupt to stop the active call immediately.',
      editNode: 'Adjust task / prompt', editAbortedNode: 'Revise & re-enable node', editingNode: 'Node task and prompt adjustment', saveAdjust: 'Save adjustment', savingAdjust: 'Saving…', cancelEdit: 'Cancel editing', reopenHint: 'Saving re-enables this node. You may revise the task, deliverable, acceptance criteria, technical guidance or add an instruction.',
      revertNotice: 'Adjustments are appended as versions. The original plan remains in the mission archive; new requirements are injected into the next expert dispatch and President review prompts.', adjustHistory: 'User adjustments applied', adjustVersion: 'Version {n}', instruction: 'Additional instruction / steering', instructionPh: 'Example: prefer official data from the last three years; do not reuse the old definition; state key assumptions before conclusions.',
      taskField: 'Task content', deliverableField: 'Deliverable', acceptanceField: 'Acceptance criteria (one per line)', guidanceField: 'Technical guidance / prompt addendum', guidancePh: 'Add method, scope, evidence or output-format requirements. Never include secrets or credentials.',
      adjustedSaved: 'Adjustment saved. If the mission is still paused, review it and click Resume mission.', resumeNeedsFix: 'Revise & re-enable aborted nodes first', abortConfirmHint: 'A second click prevents accidental cancellation; aborting the whole mission is irreversible.',
      requiredAdjust: 'Task, deliverable and at least one acceptance criterion are required.',
      pausedNotice: 'The mission is paused. Resume wakes the moderator to read authoritative state and continue from a safe boundary without repeating passed nodes.',
      stoppingNotice: 'Interrupt sent. Stopping the active role call and waiting for its resources to settle…', boundaryPaused: 'Paused at a step boundary; no new role call has started.',
      graphEmpty: 'No execution graph yet', graphEmptyHint: 'After the President triages the mission and submits a plan, nodes, dependencies, owners, attempts and reviews appear here.',
      pendingCapability: 'capability approvals pending', refresh: 'Auto-refresh', selectMission: 'Select mission', openFinal: 'Delivered file paths',
      legendPending: 'Pending', legendActive: 'Running', legendSubmitted: 'Awaiting review', legendPassed: 'Passed', legendRework: 'Rework', legendBlocked: 'Blocked',
      errorPrefix: 'Dashboard connection failed: ', noNodes: 'No execution nodes yet', total: 'Nodes', retry: 'Retry',
      reassign: 'Reassign owner/model', reassignTitle: 'Reassign this node in place',
      reassignHint: 'Keeps the mission, plan, passed work and other nodes. Only this node’s executor or model changes; the mission is not restarted.',
      reassignOwner: 'Responsible expert', reassignProvider: 'Model provider', reassignModel: 'Model ID', reassignEffort: 'Reasoning effort (optional)', reassignEffortPh: 'e.g. high / medium; leave empty for default',
      reassignOwnerHint: 'Changing the owner loads that expert’s roster model; you may override provider/model for this node only.', reassignSave: 'Validate & reassign', reassignSaving: 'Validating new route…',
      reassignSaved: 'Reassigned and saved. The moderator will continue this same mission; if paused, click Resume.', reassignNoChanges: 'Owner and model route are unchanged.', reassignRequired: 'Provider and model are required.', reassignHistory: 'In-place reassignments',
    }
    for (const status of ['pending', 'in_progress', 'submitted', 'passed', 'passed_with_gaps', 'incomplete', 'skipped', 'needs_rework', 'blocked', 'rejected', 'aborted', 'paused', 'intake', 'executing', 'delivered', 'cancelled', 'ready_for_direct', 'ready_for_plan', 'ready_for_adjudication', 'adjudicated', 'awaiting_decision', 'awaiting_capability', 'escalated']) {
      zh['st_' + status] = ({ pending: '待执行', in_progress: '进行中', submitted: '待评审', passed: '已通过', passed_with_gaps: '带缺口通过', incomplete: '未完成', skipped: '已跳过', needs_rework: '需返工', blocked: '已阻塞', rejected: '已拒绝', aborted: '已中止', paused: '已暂停', intake: '待总裁诊断', executing: '执行中', delivered: '已交付', cancelled: '已终止', ready_for_direct: '可直接执行', ready_for_plan: '可制定计划', ready_for_adjudication: '可综合裁决', adjudicated: '已裁决', awaiting_decision: '等待用户决定', awaiting_capability: '等待能力审批', escalated: '等待用户处理阻塞' })[status]
      en['st_' + status] = ({ pending: 'Pending', in_progress: 'Running', submitted: 'Awaiting review', passed: 'Passed', passed_with_gaps: 'Passed with gaps', incomplete: 'Incomplete', skipped: 'Skipped', needs_rework: 'Needs rework', blocked: 'Blocked', rejected: 'Rejected', aborted: 'Aborted', paused: 'Paused', intake: 'Intake / triage', executing: 'Executing', delivered: 'Delivered', cancelled: 'Cancelled', ready_for_direct: 'Ready for direct execution', ready_for_plan: 'Ready to plan', ready_for_adjudication: 'Ready to adjudicate', adjudicated: 'Adjudicated', awaiting_decision: 'Awaiting user decision', awaiting_capability: 'Awaiting capability approval', escalated: 'Awaiting user on blocker' })[status]
    }
    zh.dataGaps = '数据/证据缺口'; en.dataGaps = 'Data/evidence gaps'
    zh.incompleteReason = '未完成原因'; en.incompleteReason = 'Incomplete reason'
    zh.skipReason = '跳过原因'; en.skipReason = 'Skipped because'
    zh.gapImpact = '影响'; en.gapImpact = 'Impact'
    zh.ph_0 = '合理性诊断'; en.ph_0 = 'Triage'
    zh.ph_1 = '作战计划'; en.ph_1 = 'Plan'
    zh.ph_direct = '直接执行'; en.ph_direct = 'Direct execution'
    zh.ph_2 = '专家执行与评审'; en.ph_2 = 'Execute & review'
    zh.ph_3 = '综合裁决'; en.ph_3 = 'Adjudicate'
    zh.ph_4 = '综合交付'; en.ph_4 = 'Synthesize'
    zh.role_running = '角色执行中'; en.role_running = 'Role running'
    zh.review_ready = '等待总裁评审'; en.review_ready = 'Awaiting President review'
    zh.execution_ready = '可派工下一节点'; en.execution_ready = 'Ready to dispatch'
    const tr = (t, key, arg) => {
      let value = en[key] ?? t(key)
      if (value === key) value = en[key] ?? zh[key] ?? key
      if (arg !== undefined) value = String(value).replace('{n}', String(arg))
      return value
    }
    const STATUS_TONE = status => ['passed', 'delivered'].includes(status) ? 'passed' : ['passed_with_gaps'].includes(status) ? 'warn'
      : ['in_progress', 'submitted', 'role_running', 'ready_for_direct'].includes(status) ? 'active'
        : ['needs_rework', 'blocked', 'rejected', 'aborted', 'escalated', 'awaiting_decision', 'awaiting_capability', 'skipped'].includes(status) ? 'warn'
          : ['cancelled', 'incomplete'].includes(status) ? 'danger' : status === 'paused' ? 'paused' : 'idle'
    function apiUrl(path) {
      const pageLocation = globalThis.location
      const protocol = typeof pageLocation?.protocol === 'string' ? pageLocation.protocol : ''
      // Desktop loads this module in dsh-app://app. Its protocol handler forwards
      // same-origin requests to the authenticated owned Host. Using the Host's
      // loopback streamBaseUrl from that page is cross-origin and fails fetch.
      if (protocol === 'dsh-app:') return path
      const transport = globalThis.__DSH_TRANSPORT__
      let base = typeof transport?.streamBaseUrl === 'string' ? transport.streamBaseUrl.replace(/\/+$/, '') : ''
      if (!base && /^https?:$/.test(protocol)) base = pageLocation.origin
      return base + path
    }
    function formatElapsed(ms) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const m = Math.floor(total / 60)
      const s = total % 60
      return m + ':' + String(s).padStart(2, '0')
    }
    function clampText(text, n) { const s = String(text ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s }

    function Arrow({ edge, nodes, levels }) {
      const a = levels[edge.from], b = levels[edge.to]
      if (!a || !b || !nodes[edge.from] || !nodes[edge.to]) return null
      const W = 184, H = 84, GX = 40, GY = 16, PAD = 10
      const x1 = PAD + a.level * (W + GX) + W
      const y1 = PAD + a.row * (H + GY) + H / 2
      const x2 = PAD + b.level * (W + GX)
      const y2 = PAD + b.row * (H + GY) + H / 2
      const bend = Math.max(22, (x2 - x1) * 0.5)
      const d = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
      const target = nodes[edge.to]?.status
      const cls = ['passed', 'delivered'].includes(target) ? 'done' : ['in_progress', 'submitted'].includes(target) ? 'active' : 'idle'
      return h('g', { className: 'zc-d-edge-' + cls },
        h('path', { d, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }),
        h('circle', { cx: x1, cy: y1, r: 2.6, fill: 'currentColor' }))
    }

    function Graph({ mission, selectedNodeId, onSelect, t }) {
      const nodes = mission.nodes
      const levels = Object.fromEntries(nodes.map(n => [n.id, { level: n.level, row: n.row }]))
      const byId = Object.fromEntries(nodes.map(n => [n.id, n]))
      const W = 184, H = 84, GX = 40, GY = 16, PAD = 10
      const width = Math.max(240, PAD * 2 + mission.graph.columns * W + Math.max(0, mission.graph.columns - 1) * GX)
      const height = Math.max(104, PAD * 2 + mission.graph.rows * H + Math.max(0, mission.graph.rows - 1) * GY)
      if (!nodes.length) return h('div', { className: 'zc-d-placeholder' }, h('div', { className: 'zc-d-placeholder-glyph' }, '◇'), h('strong', null, t('graphEmpty')), h('span', null, t('graphEmptyHint')))
      return h('div', { className: 'zc-d-graph-scroll' },
        h('div', { className: 'zc-d-graph', style: { width: width + 'px', height: height + 'px' }, role: 'group', 'aria-label': t('progress') },
          h('svg', { className: 'zc-d-edges', width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': true },
            mission.graph.edges.map((edge, i) => h(Arrow, { key: edge.from + '>' + edge.to + ':' + i, edge, nodes: byId, levels }))),
          nodes.map(n => {
            const x = PAD + n.level * (W + GX), y = PAD + n.row * (H + GY)
            const selected = selectedNodeId === n.id
            return h('button', {
              key: n.id, type: 'button', className: 'zc-d-node', 'data-status': n.status,
              'aria-pressed': selected, 'aria-label': `${n.id} ${n.title} — ${tr(t, 'st_' + n.status)}`,
              onClick: () => onSelect(n.id), style: { left: x + 'px', top: y + 'px', width: W + 'px', height: H + 'px' },
            },
              h('span', { className: 'zc-d-node-head' }, h('span', { className: 'zc-d-node-id' }, n.id), h('span', { className: 'zc-d-status-dot' }), h('span', { className: 'zc-d-node-owner', title: n.owner_model || n.owner }, n.owner_role || n.owner)),
              h('span', { className: 'zc-d-node-title' }, clampText(n.title, 46)),
              h('span', { className: 'zc-d-node-foot' }, h('span', null, tr(t, 'attempt', n.attempts) + '/' + n.max_attempts), n.score !== null ? h('span', null, t('score') + ' ' + n.score) : null))
          })))
    }

    const initialDraft = node => ({ task: node?.task || '', deliverable: node?.deliverable || '', acceptance: (node?.acceptance_criteria || []).join('\n'), guidance: node?.technical_guidance || '', instruction: '' })
    const initialAssignment = (node, mission) => {
      const expert = mission?.experts?.find(e => e.id === node?.owner)
      const route = node?.model_override ?? expert?.route ?? {}
      return { owner: node?.owner || '', provider: route.provider || '', model: route.model || '', reasoning_effort: route.reasoning_effort || '' }
    }

    // Maximizing moves the tree into the document portal, which remounts Details.
    // Keep its unsaved editor/assignment drafts in a per-node cache so switching
    // between the docked and maximized views never discards what the user typed.
    function useCachedState(cache, key, initial) {
      const [value, setValue] = useState(() => Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : (typeof initial === 'function' ? initial() : initial))
      useEffect(() => { cache[key] = value }, [cache, key, value])
      return [value, setValue]
    }

    function Details({ node, mission, t, busy, cache, onInterruptNode, onAbortNode, onAdjust, onReassignNode }) {
      const [editing, setEditing] = useCachedState(cache, 'editing', false)
      const [draft, setDraft] = useCachedState(cache, 'draft', () => initialDraft(node))
      const [localError, setLocalError] = useCachedState(cache, 'localError', '')
      const [saved, setSaved] = useCachedState(cache, 'saved', false)
      const [reassigning, setReassigning] = useCachedState(cache, 'reassigning', false)
      const [reassignDraft, setReassignDraft] = useCachedState(cache, 'reassignDraft', () => initialAssignment(node, mission))
      const [reassignError, setReassignError] = useCachedState(cache, 'reassignError', '')
      const [reassignSaved, setReassignSaved] = useCachedState(cache, 'reassignSaved', false)
      if (!node) return null
      const control = mission.control
      const activeHere = Boolean(mission.active && mission.active.node_id === node.id)
      const mayInterrupt = activeHere && control.can_interrupt
      const mayAbort = mission.status !== 'paused' && ((activeHere && !mission.active?.interrupting) || (!mission.active && control.can_abort_nodes.includes(node.id)))
      const mayEdit = mission.status === 'paused' && !mission.active && ['pending', 'needs_rework', 'submitted', 'aborted', 'blocked', 'rejected'].includes(node.status)
      const mayReassign = (control.can_reassign_nodes ?? []).includes(node.id)
      const field = (key, label, multiline, placeholder) => h('label', { className: 'zc-d-field' }, h('span', { className: 'zc-d-label' }, label),
        h(multiline ? 'textarea' : 'input', { name: key, value: draft[key], placeholder: placeholder || '', rows: multiline ? (key === 'instruction' ? 2 : 3) : undefined, onChange: e => { setDraft({ ...draft, [key]: e.target.value }); setSaved(false); setLocalError('') } }))
      const submit = async event => {
        event.preventDefault()
        const acceptance = draft.acceptance.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
        if (!draft.task.trim() || !draft.deliverable.trim() || !acceptance.length) { setLocalError(t('requiredAdjust')); return }
        setLocalError('')
        const ok = await onAdjust(node.id, { task: draft.task.trim(), deliverable: draft.deliverable.trim(), acceptance_criteria: acceptance, ...(draft.guidance.trim() ? { technical_guidance: draft.guidance.trim() } : {}), ...(draft.instruction.trim() ? { instruction: draft.instruction.trim() } : {}) })
        if (ok) { setSaved(true); setEditing(false) }
      }
      const chooseReassignOwner = owner => {
        const expert = (mission.experts ?? []).find(e => e.id === owner)
        const route = expert?.route ?? {}
        setReassignDraft({ owner, provider: route.provider || '', model: route.model || '', reasoning_effort: route.reasoning_effort || '' })
        setReassignError(''); setReassignSaved(false)
      }
      const submitReassign = async event => {
        event.preventDefault()
        const provider = reassignDraft.provider.trim()
        const model = reassignDraft.model.trim()
        const effort = reassignDraft.reasoning_effort.trim()
        if (!provider || !model) { setReassignError(t('reassignRequired')); return }
        const selectedExpert = (mission.experts ?? []).find(e => e.id === reassignDraft.owner)
        const defaultRoute = selectedExpert?.route ?? {}
        const sameAsDefault = defaultRoute.provider === provider && defaultRoute.model === model && (defaultRoute.reasoning_effort || '') === effort
        const currentExpert = (mission.experts ?? []).find(e => e.id === node.owner)
        const currentRoute = node.model_override ?? currentExpert?.route ?? {}
        if (reassignDraft.owner === node.owner && provider === currentRoute.provider && model === currentRoute.model && effort === (currentRoute.reasoning_effort || '')) {
          setReassignError(t('reassignNoChanges')); return
        }
        const assignment = { owner: reassignDraft.owner, model: sameAsDefault ? null : { provider, model, ...(effort ? { reasoning_effort: effort } : {}) } }
        setReassignError('')
        const ok = await onReassignNode(node.id, assignment)
        if (ok) { setReassigning(false); setReassignSaved(true); setSaved(false) }
      }
      const header = h('div', { className: 'zc-d-details-head' },
        h('span', { className: 'zc-d-details-id' }, node.id), h('strong', null, node.title), h('span', { className: 'zc-d-pill', 'data-tone': STATUS_TONE(node.status) }, tr(t, 'st_' + node.status)),
        mayInterrupt ? h('button', { type: 'button', className: 'zc-d-btn zc-d-warn-btn', 'data-action': 'interrupt-node', disabled: Boolean(busy), onClick: () => onInterruptNode(node.id) }, '⚡ ' + t('interruptNode')) : null,
        mayAbort ? h('button', { type: 'button', className: 'zc-d-btn zc-d-danger-btn', 'data-action': 'abort-node', disabled: Boolean(busy), onClick: () => onAbortNode(node.id) }, busy === 'abort_node' ? t('abortingNode') : '■ ' + t('abortNode')) : null,
        mayReassign && !editing && !reassigning ? h('button', { type: 'button', className: 'zc-d-btn zc-d-primary-btn', 'data-action': 'reassign-node', disabled: Boolean(busy), title: t('reassignHint'), onClick: () => { setReassignDraft(initialAssignment(node, mission)); setReassigning(true); setReassignError(''); setReassignSaved(false); setSaved(false) } }, '⇄ ' + t('reassign')) : null,
        mayEdit && !editing && !reassigning ? h('button', { type: 'button', className: 'zc-d-btn zc-d-primary-btn', 'data-action': 'edit-node', onClick: () => editing ? null : (setDraft(initialDraft(node)), setEditing(true), setSaved(false)) }, '✎ ' + (node.status === 'aborted' ? t('editAbortedNode') : t('editNode'))) : null)
      const meta = h('div', { className: 'zc-d-detail-grid' },
        h('div', null, h('span', { className: 'zc-d-label' }, t('responsible')), h('span', null, node.owner_role + (node.owner_model ? ' · ' + node.owner_model : ''))),
        h('div', null, h('span', { className: 'zc-d-label' }, t('attempt')), h('span', null, node.attempts + ' / ' + node.max_attempts)),
        h('div', null, h('span', { className: 'zc-d-label' }, t('dependencies')), h('span', null, node.depends_on.length ? node.depends_on.join(' · ') : t('none'))),
        node.score !== null ? h('div', null, h('span', { className: 'zc-d-label' }, t('score')), h('span', null, String(node.score))) : null)
      if (reassigning) return h('div', { className: 'zc-d-details zc-d-editing', 'data-status': node.status }, header,
        h('form', { className: 'zc-d-editor', onSubmit: submitReassign },
          h('div', { className: 'zc-d-editor-title' }, t('reassignTitle'), h('span', { className: 'zc-d-pill' }, t('reassignHint'))),
          h('div', { className: 'zc-d-notice zc-d-editor-notice' }, t('reassignOwnerHint')),
          h('div', { className: 'zc-d-form-grid' },
            h('label', { className: 'zc-d-field' }, h('span', { className: 'zc-d-label' }, t('reassignOwner')),
              h('select', { name: 'reassign-owner', value: reassignDraft.owner, onChange: e => chooseReassignOwner(e.target.value) },
                (mission.experts ?? []).map(ex => h('option', { key: ex.id, value: ex.id }, `${ex.role}（${ex.id}） · ${ex.model}`)))),
            h('label', { className: 'zc-d-field' }, h('span', { className: 'zc-d-label' }, t('reassignProvider')),
              h('input', { name: 'reassign-provider', value: reassignDraft.provider, onChange: e => { setReassignDraft({ ...reassignDraft, provider: e.target.value }); setReassignError(''); setReassignSaved(false) } })),
            h('label', { className: 'zc-d-field' }, h('span', { className: 'zc-d-label' }, t('reassignModel')),
              h('input', { name: 'reassign-model', value: reassignDraft.model, onChange: e => { setReassignDraft({ ...reassignDraft, model: e.target.value }); setReassignError(''); setReassignSaved(false) } })),
            h('label', { className: 'zc-d-field' }, h('span', { className: 'zc-d-label' }, t('reassignEffort')),
              h('input', { name: 'reassign-effort', value: reassignDraft.reasoning_effort, placeholder: t('reassignEffortPh'), onChange: e => { setReassignDraft({ ...reassignDraft, reasoning_effort: e.target.value }); setReassignError(''); setReassignSaved(false) } }))),
          reassignError ? h('div', { className: 'zc-d-inline-error', role: 'alert' }, reassignError) : null,
          h('div', { className: 'zc-d-editor-actions' },
            h('button', { type: 'submit', className: 'zc-d-btn zc-d-primary-btn', 'data-action': 'save-reassign', disabled: Boolean(busy) }, busy === 'reassign_node' ? t('reassignSaving') : '⇄ ' + t('reassignSave')),
            h('button', { type: 'button', className: 'zc-d-btn zc-d-ghost', onClick: () => { setReassigning(false); setReassignError('') } }, t('cancelEdit')))))
      if (editing) return h('div', { className: 'zc-d-details zc-d-editing', 'data-status': node.status }, header,
        h('form', { className: 'zc-d-editor', onSubmit: submit },
          h('div', { className: 'zc-d-editor-title' }, t('editingNode'), h('span', { className: 'zc-d-pill' }, t('revertNotice'))),
          node.status === 'aborted' || node.status === 'submitted' ? h('div', { className: 'zc-d-notice zc-d-editor-notice' }, t('reopenHint')) : null,
          h('div', { className: 'zc-d-form-grid' }, field('task', t('taskField'), true), field('deliverable', t('deliverableField'), false)),
          h('div', { className: 'zc-d-form-grid' }, field('acceptance', t('acceptanceField'), true), field('guidance', t('guidanceField'), true, t('guidancePh'))),
          field('instruction', t('instruction'), true, t('instructionPh')),
          localError ? h('div', { className: 'zc-d-inline-error', role: 'alert' }, localError) : null,
          h('div', { className: 'zc-d-editor-actions' }, h('button', { type: 'submit', className: 'zc-d-btn zc-d-primary-btn', 'data-action': 'save-adjustment', disabled: Boolean(busy) }, busy === 'adjust_node' ? t('savingAdjust') : '✓ ' + t('saveAdjust')), h('button', { type: 'button', className: 'zc-d-btn zc-d-ghost', onClick: () => { setEditing(false); setLocalError('') } }, t('cancelEdit')))))
      return h('div', { className: 'zc-d-details', 'data-status': node.status }, header, meta,
        saved ? h('div', { className: 'zc-d-saved', role: 'status' }, '✓ ' + t('adjustedSaved')) : null,
        reassignSaved ? h('div', { className: 'zc-d-saved', role: 'status' }, '✓ ' + t('reassignSaved')) : null,
        node.status === 'aborted' ? h('div', { className: 'zc-d-detail-note zc-d-error' }, t('abortedNotice')) : null,
        node.feedback ? h('div', { className: 'zc-d-detail-note' }, h('span', { className: 'zc-d-label' }, t('feedback')), h('span', null, node.feedback)) : null,
        node.summary ? h('div', { className: 'zc-d-detail-note' }, h('span', { className: 'zc-d-label' }, t('summary')), h('span', null, node.summary)) : null,
        node.error ? h('div', { className: 'zc-d-detail-note zc-d-error' }, h('span', { className: 'zc-d-label' }, t('nodeError')), h('span', null, node.error)) : null,
        node.incomplete_reason ? h('div', { className: 'zc-d-detail-note zc-d-error' }, h('span', { className: 'zc-d-label' }, t('incompleteReason')), h('span', null, node.incomplete_reason)) : null,
        node.skip_reason ? h('div', { className: 'zc-d-detail-note' }, h('span', { className: 'zc-d-label' }, t('skipReason')), h('span', null, node.skip_reason)) : null,
        node.data_gaps?.length ? h('div', { className: 'zc-d-detail-note' }, h('span', { className: 'zc-d-label' }, t('dataGaps')), node.data_gaps.slice(0, 6).map((gap, i) => h('span', { key: i }, typeof gap === 'string' ? gap : `${gap.gap}${gap.impact ? `（${t('gapImpact')}：${gap.impact}）` : ''}`))) : null,
        node.adjustments?.length ? h('div', { className: 'zc-d-detail-note zc-d-adjust-history' }, h('span', { className: 'zc-d-label' }, t('adjustHistory') + ' · ' + node.adjustments.length),
          node.adjustments.slice(-3).map(a => h('span', { key: a.version, className: 'zc-d-adjust-entry' }, tr(t, 'adjustVersion', a.version) + ' · ' + new Date(a.at).toLocaleTimeString() + ' · ' + (a.instruction || a.acceptance_criteria?.join('；') || a.task || a.deliverable || a.technical_guidance || '')))) : null,
        node.reassignments?.length ? h('div', { className: 'zc-d-detail-note zc-d-adjust-history' }, h('span', { className: 'zc-d-label' }, t('reassignHistory') + ' · ' + node.reassignments.length),
          node.reassignments.slice(-3).map(a => h('span', { key: a.version, className: 'zc-d-adjust-entry' }, tr(t, 'adjustVersion', a.version) + ' · ' + new Date(a.at).toLocaleTimeString() + ' · ' + `${a.previous_owner_role || a.previous_owner} (${a.previous_model || '—'}) → ${a.owner_role || a.owner} (${a.model || '—'})`))) : null,
        h('div', { className: 'zc-d-detail-hint' }, t('revertNotice')))
    }

function Dashboard(props) {
  const { sessionId, t } = props
  // Only a session actually running this preset needs dashboard polling. The
  // preset id is a Host projection; reading it is cheap and reactive.
  const agentPreset = typeof props.useProjection === 'function' ? props.useProjection('agentPreset') : null
  const dashboardActive = agentPreset === 'zongcai-en'
  const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const [actionError, setActionError] = useState('')
      const [busy, setBusy] = useState('')
      const [tick, setTick] = useState(0)
      const [now, setNow] = useState(Date.now())
      // Keep long-running missions out of the conversation's way. The compact
      // strip still shows authoritative progress and current activity; the
      // complete battle map/controls are one deliberate click away.
      const [collapsed, setCollapsed] = useState(true)
      const [maximized, setMaximized] = useState(false)
      const [selectedNodeId, setSelectedNodeId] = useState(null)
      const [selectedMissionId, setSelectedMissionId] = useState(null)
      const [confirmCancel, setConfirmCancel] = useState(false)
      const lastSuccess = useRef(0)
      const detailsCacheRef = useRef({})
      const lastPayloadRef = useRef('')
      const hasActiveRole = Boolean(Array.isArray(data?.missions) && data.missions.some(m => m?.active))
      useEffect(() => {
        if (!dashboardActive) return undefined
        let alive = true
        let timer = null
        let controller = null
        const doc = globalThis.document
        const schedule = delay => {
          if (timer) clearTimeout(timer)
          if (!alive || doc?.visibilityState === 'hidden') return
          timer = setTimeout(poll, delay)
        }
        const poll = async () => {
          if (!alive || doc?.visibilityState === 'hidden') return
          try { controller?.abort() } catch { /* no previous request */ }
          controller = typeof AbortController !== 'undefined' ? new AbortController() : null
          try {
            const response = await fetch(apiUrl('/zongcai-en-dashboard/api?action=missions&sessionId=' + encodeURIComponent(sessionId)), {
              method: 'GET', credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' }, ...(controller ? { signal: controller.signal } : {}),
            })
            if (!response.ok) throw new Error('HTTP ' + response.status)
            const value = await response.json()
            if (!alive) return
            if (!value?.ok) throw new Error(value?.error || 'invalid dashboard response')
            lastSuccess.current = Date.now()
            // Polling must not force a React render (and layout work) when the
            // authoritative snapshot is byte-for-byte unchanged.
            const serialized = JSON.stringify(value)
            if (serialized !== lastPayloadRef.current) {
              lastPayloadRef.current = serialized
              setData(value)
              setNow(Date.now())
            }
            setError('')
            const activeMissions = Array.isArray(value?.missions) ? value.missions.filter(m => !['delivered', 'cancelled'].includes(m.status)).length : 0
            // Active work stays responsive; idle dashboards poll far less.
            schedule(activeMissions > 0 ? 1500 : 5000)
          } catch (reason) {
            if (alive && reason?.name !== 'AbortError') setError(String(reason?.message ?? reason))
            schedule(5000)
          }
        }
        const onVisibility = () => {
          if (doc?.visibilityState === 'visible') {
            if (timer) clearTimeout(timer)
            poll()
          } else if (timer) clearTimeout(timer)
        }
        doc?.addEventListener?.('visibilitychange', onVisibility)
        poll()
        return () => { alive = false; if (timer) clearTimeout(timer); controller?.abort(); doc?.removeEventListener?.('visibilitychange', onVisibility) }
      }, [sessionId, tick, dashboardActive])
      useEffect(() => {
        // Elapsed time only matters while a role is actually running.
        if (!dashboardActive || !hasActiveRole) return undefined
        const timer = setInterval(() => setNow(Date.now()), 1500)
        return () => clearInterval(timer)
      }, [dashboardActive, hasActiveRole])
      useEffect(() => { setSelectedNodeId(null); setConfirmCancel(false) }, [selectedMissionId])
      useEffect(() => { setMaximized(false); detailsCacheRef.current = {}; lastPayloadRef.current = '' }, [sessionId])
      useEffect(() => {
        if (!maximized) return
        const onKeyDown = event => { if (event.key === 'Escape') setMaximized(false) }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [maximized])
      const missions = Array.isArray(data?.missions) ? data.missions : []
      const mission = missions.find(m => m.mission_id === selectedMissionId) ?? missions[0]
      if (!dashboardActive || (!mission && !error)) return null
      const act = async (action, nodeId, payload, payloadKey = 'adjustment') => {
        if (!mission || busy) return false
        setBusy(action); setActionError(''); setConfirmCancel(false)
        try {
          const response = await fetch(apiUrl('/zongcai-en-dashboard/api'), {
            method: 'POST', credentials: 'include', cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ action, sessionId, missionId: mission.mission_id, ...(nodeId ? { nodeId } : {}), ...(payload ? { [payloadKey]: payload } : {}) }),
          })
          const value = await response.json().catch(() => null)
          if (!response.ok || !value?.ok) throw new Error(value?.error || 'HTTP ' + response.status)
          return true
        } catch (reason) { setActionError(String(reason?.message ?? reason)); return false }
        finally { setBusy(''); setTick(v => v + 1) }
      }
      if (!mission) return h('div', { className: 'zc-d-shell' }, h('style', null, css),
        h('div', { className: 'zc-d-card zc-d-error-card', role: 'status' }, h('strong', null, t('title')), h('span', null, t('errorPrefix') + error), h('button', { type: 'button', className: 'zc-d-btn', onClick: () => setTick(v => v + 1) }, t('retry'))))
      const { nodes, progress, control, active, graph } = mission
      const selected = nodes.find(n => n.id === selectedNodeId) ?? nodes.find(n => n.status === 'in_progress') ?? nodes.find(n => n.status === 'submitted') ?? nodes[0] ?? null
      const statusText = tr(t, 'st_' + mission.status)
      const phaseText = tr(t, mission.status === 'paused' ? 'st_paused' : mission.status === 'ready_for_direct' ? 'ph_direct' : 'ph_' + mission.phase_step)
      const started = active?.role?.started_at ?? active?.started_at
      const elapsed = started && Number.isFinite(Date.parse(started)) ? formatElapsed(now - Date.parse(started)) : ''
      const canPause = control.can_pause && !busy
      const canInterrupt = control.can_interrupt && !busy
      const canResume = control.can_resume && !busy
      const canCancel = control.can_cancel && !busy
      const steps = [0, 1, 2, 3, 4]
      const statKeys = ['passed', 'passed_with_gaps', 'incomplete', 'skipped', 'in_progress', 'submitted', 'pending', 'needs_rework', 'blocked', 'rejected', 'aborted']
      const flat = nodes.length === 0
      const pauseNoticeText = mission.pause?.reason === 'user_pause_safe' ? t('safePausedNotice') : mission.pause?.reason === 'node_aborted' ? t('abortedNotice') : mission.pause?.reason === 'user_interrupt' ? t('interruptedNotice') : t('interruptedNotice')
      const Portal = props.Portal ?? React.Fragment
      const detailsKey = `${mission.mission_id}:${selected?.id ?? 'none'}`
      const detailsCache = detailsCacheRef.current[detailsKey] ?? (detailsCacheRef.current[detailsKey] = {})
      const shell = h('div', { className: 'zc-d-shell' },
        maximized ? h('div', { className: 'zc-d-backdrop', 'aria-hidden': true, onClick: () => setMaximized(false) }) : null,
        h('section', { className: 'zc-d-card', 'data-status': mission.status, 'data-tone': STATUS_TONE(mission.status), 'data-session': sessionId, 'data-maximized': maximized ? 'true' : 'false', 'aria-label': t('title') },
          h('div', { className: 'zc-d-header' },
            h('div', { className: 'zc-d-brand' }, h('span', { className: 'zc-d-logo', 'aria-hidden': true }, '総'), h('div', null, h('div', { className: 'zc-d-title' }, t('title')), h('div', { className: 'zc-d-subtitle' }, h('span', null, clampText(mission.title, 50)), h('span', { className: 'zc-d-mono' }, mission.mission_id)))),
            h('div', { className: 'zc-d-header-right' },
              h('span', { className: 'zc-d-pill zc-d-main-status', 'data-tone': STATUS_TONE(mission.status) }, h('span', { className: 'zc-d-status-dot' }), statusText, ' · ', phaseText),
              collapsed ? null : h('button', { type: 'button', className: 'zc-d-btn zc-d-ghost', 'data-action': maximized ? 'restore' : 'maximize', 'aria-pressed': maximized, title: maximized ? t('restoreHint') : t('maximizeHint'), onClick: () => setMaximized(v => !v) }, maximized ? t('restore') : t('maximize')),
              h('button', { type: 'button', className: 'zc-d-btn zc-d-ghost', 'aria-expanded': !collapsed, onClick: () => { setCollapsed(v => !v); setMaximized(false) } }, collapsed ? t('expand') : t('collapse')))),
          collapsed ? h('div', { className: 'zc-d-collapsed-body' },
            h('div', { className: 'zc-d-progress-track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress.percent }, h('div', { className: 'zc-d-progress-fill' + (progress.indeterminate ? ' zc-d-indeterminate' : ''), style: { width: progress.indeterminate ? '35%' : Math.max(progress.percent, progress.percent > 0 ? 3 : 0) + '%' } })),
            h('span', { className: 'zc-d-small' }, flat ? t('preparing') : `${progress.completed}/${progress.total} · ${progress.percent}%`),
            active ? h('span', { className: 'zc-d-small zc-d-active-text' }, active.interrupting ? t('pausing') : active.pause_pending ? t('safePausing') : (active.role?.label ?? active.label)) : null)
          : [
            h('div', { className: 'zc-d-hero' },
              h('div', { className: 'zc-d-progress-block' },
                h('div', { className: 'zc-d-progress-label' }, h('span', null, t('progress')), h('strong', null, flat ? t('preparing') : `${progress.completed} / ${progress.total} · ${progress.percent}%`)),
                h('div', { className: 'zc-d-progress-track', role: 'progressbar', 'aria-label': t('progress'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress.percent }, h('div', { className: 'zc-d-progress-fill' + (progress.indeterminate ? ' zc-d-indeterminate' : ''), style: { width: progress.indeterminate ? '35%' : Math.max(progress.percent, progress.percent > 0 ? 3 : 0) + '%' } })),
                h('div', { className: 'zc-d-stats' }, statKeys.map(key => h('span', { key, className: 'zc-d-stat', 'data-status': key, 'data-zero': progress.counts[key] === 0 ? 'true' : 'false' }, h('i', null), tr(t, 'st_' + key), h('b', null, progress.counts[key]))), mission.capabilities.pending > 0 ? h('span', { className: 'zc-d-stat zc-d-cap-warn' }, '⚠ ' + mission.capabilities.pending + ' ' + t('pendingCapability')) : null)),
              h('div', { className: 'zc-d-controls' },
                canInterrupt ? h('button', { type: 'button', className: 'zc-d-btn zc-d-warn-btn', disabled: Boolean(busy), 'data-action': 'interrupt', title: t('interruptedNotice'), onClick: () => act('interrupt') }, '⚡ ' + (busy === 'interrupt' ? t('interrupting') : t('interrupt'))) : null,
                active?.pause_pending ? h('button', { type: 'button', className: 'zc-d-btn', disabled: true, 'data-action': 'pause-pending', title: t('safePendingNotice') }, '… ' + t('safePausing')) : canPause ? h('button', { type: 'button', className: 'zc-d-btn', disabled: Boolean(busy), 'data-action': 'pause', title: active ? t('safePendingNotice') : t('safePausedNotice'), onClick: () => act('pause') }, 'Ⅱ ' + t('pause')) : null,
                canResume ? h('button', { type: 'button', className: 'zc-d-btn zc-d-primary-btn', disabled: Boolean(busy), 'data-action': 'resume', onClick: () => act('resume') }, busy === 'resume' ? t('resuming') : '▶ ' + t('resume')) : null,
                mission.status === 'paused' && mission.aborted_nodes.length ? h('button', { type: 'button', className: 'zc-d-btn zc-d-primary-btn', disabled: true, 'data-action': 'resume-blocked', title: t('abortedNotice') }, '▶ ' + t('resumeNeedsFix')) : null,
                canCancel ? (confirmCancel ? h('button', { type: 'button', className: 'zc-d-btn zc-d-danger-btn zc-d-confirm', disabled: Boolean(busy), 'data-action': 'cancel-confirm', onClick: () => act('cancel') }, '⚠ ' + t('confirmCancel')) : h('button', { type: 'button', className: 'zc-d-btn zc-d-danger-btn', disabled: Boolean(busy), 'data-action': 'cancel', onClick: () => setConfirmCancel(true) }, '■ ' + t('cancel'))) : null)),
            h('div', { className: 'zc-d-pipeline', 'aria-label': t('progress') }, steps.map(i => h('div', { key: i, className: 'zc-d-step', 'data-state': mission.phase_step > i || mission.terminal && mission.status === 'delivered' ? 'done' : mission.phase_step === i ? 'current' : 'future', 'data-step': i }, h('span', { className: 'zc-d-step-num' }, mission.phase_step > i || mission.terminal && mission.status === 'delivered' ? '✓' : String(i + 1)), h('span', null, tr(t, 'ph_' + i)))).reduce((a, b, i) => i ? [...a, h('span', { key: 'sep' + i, className: 'zc-d-step-sep', 'aria-hidden': true }, '›'), b] : [b], [])),
            mission.status === 'paused' ? h('div', { className: 'zc-d-notice zc-d-paused', role: 'status', 'data-reason': mission.pause?.reason || 'paused' }, h('strong', null, t('st_paused')), h('span', { className: 'zc-d-no-translate', 'data-i18n-skip': 'true' }, pauseNoticeText)) : null,
            active ? h('div', { className: 'zc-d-activity', role: 'status', 'aria-live': 'polite', 'data-interrupting': active.interrupting ? 'true' : 'false', 'data-pause-pending': active.pause_pending ? 'true' : 'false' },
              h('span', { className: 'zc-d-live-dot' }), h('div', { className: 'zc-d-activity-copy' }, h('span', { className: 'zc-d-label' }, t('activeNow')), h('strong', null, active.interrupting ? t('pausing') : (active.role?.label ?? active.label)), active.role?.model || active.role?.role ? h('span', { className: 'zc-d-small' }, [active.role?.role, active.role?.model].filter(Boolean).join(' · ')) : null),
              h('div', { className: 'zc-d-activity-time' }, started ? h('span', null, t('elapsed') + ' ' + elapsed) : null, active.interrupting ? h('span', { className: 'zc-d-stopping' }, t('stoppingNotice')) : active.pause_pending ? h('span', { className: 'zc-d-stopping' }, t('safePendingNotice')) : null)) : null,
            h('div', { className: 'zc-d-section-head' }, h('h3', null, '作战图'), nodes.length ? h('span', { className: 'zc-d-small' }, `${nodes.length} ${t('total')} · ${graph.columns} 层 · ${graph.edges.length} 条依赖`) : null),
            h('div', { className: 'zc-d-legend' }, ['pending', 'in_progress', 'submitted', 'passed', 'passed_with_gaps', 'needs_rework', 'incomplete', 'skipped', 'blocked'].map(s => h('span', { key: s, className: 'zc-d-legend-item', 'data-status': s }, h('i', null), tr(t, 'st_' + s)))),
            h(Graph, { mission, selectedNodeId: selected?.id ?? null, onSelect: setSelectedNodeId, t }),
            h(Details, { key: detailsKey, cache: detailsCache, node: selected, mission, t, busy, onInterruptNode: id => act('interrupt', id), onAbortNode: id => act('abort_node', id), onAdjust: (id, adjustment) => act('adjust_node', id, adjustment), onReassignNode: (id, assignment) => act('reassign_node', id, assignment, 'assignment') }),
            (error || actionError) ? h('div', { className: 'zc-d-notice zc-d-inline-error', role: 'alert' }, t('errorPrefix') + (actionError || error)) : null,
            mission.final ? h('div', { className: 'zc-d-final' }, h('strong', null, '✓ ' + t('st_delivered')), h('span', { className: 'zc-d-label' }, t('openFinal')), h('code', null, mission.final.deliverable_path), h('code', null, mission.final.decision_record_path)) : null,
            h('div', { className: 'zc-d-footer' }, missions.length > 1 ? h('label', { className: 'zc-d-mission-picker' }, h('span', null, t('selectMission')), h('select', { value: mission.mission_id, onChange: e => setSelectedMissionId(e.target.value), 'aria-label': t('selectMission') }, missions.map(m => h('option', { key: m.mission_id, value: m.mission_id }, clampText(m.title, 34) + ' · ' + tr(t, 'st_' + m.status))))) : h('span', { className: 'zc-d-mono' }, mission.mission_id), h('span', { className: 'zc-d-refresh' }, h('i', null), t('refresh') + ' · ' + new Date(lastSuccess.current || Date.now()).toLocaleTimeString()))
          ]))
      return h(React.Fragment, null, h('style', null, css), maximized ? h(Portal, null, shell) : shell)
    }

    const css = `
.zc-d-shell{width:100%;max-width:980px;margin:0 auto 8px;font-family:inherit;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.zc-d-card{position:relative;max-height:min(52vh,520px);overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 4px 18px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.zc-d-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--dsw-alias-state-idle-primary)}
.zc-d-card[data-tone="active"]::before{background:var(--dsw-alias-brand-primary)}
.zc-d-card[data-tone="passed"]::before{background:var(--dsw-alias-state-success-primary)}
.zc-d-card[data-tone="warn"]::before,.zc-d-card[data-tone="paused"]::before{background:var(--dsw-alias-state-warn-primary)}
.zc-d-card[data-tone="danger"]::before{background:var(--dsw-alias-state-error-primary)}
.zc-d-header{position:sticky;top:0;z-index:6;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 14px 9px 16px;flex-wrap:wrap;background:var(--dsw-alias-bg-layer-1)}
.zc-d-brand{display:flex;align-items:center;gap:10px;min-width:0}
.zc-d-logo{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-layer-1);font-weight:800;font-size:17px;flex:none}
.zc-d-title{font-weight:700;font-size:14px;letter-spacing:.02em}
.zc-d-subtitle{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary);font-size:12px;flex-wrap:wrap}
.zc-d-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;opacity:.8}
.zc-d-header-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.zc-d-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 9px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);font-size:11.5px;font-weight:600;white-space:nowrap}
.zc-d-pill[data-tone="active"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.zc-d-pill[data-tone="passed"]{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.zc-d-pill[data-tone="warn"],.zc-d-pill[data-tone="paused"]{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.zc-d-pill[data-tone="danger"]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.zc-d-hero{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:2px 16px 10px;flex-wrap:wrap}
.zc-d-progress-block{flex:1 1 340px;min-width:240px}
.zc-d-progress-label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:5px;color:var(--dsw-alias-label-secondary);font-size:12px}
.zc-d-progress-label strong{color:var(--dsw-alias-label-primary);font-size:12.5px}
.zc-d-progress-track{height:8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;position:relative}
.zc-d-progress-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--dsw-alias-state-success-primary),var(--dsw-alias-brand-primary));transition:width .35s ease}
.zc-d-indeterminate{animation:zc-d-slide 1.35s ease-in-out infinite alternate}
@keyframes zc-d-slide{from{transform:translateX(-35%)}to{transform:translateX(240%)}}
.zc-d-stats{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:8px}
.zc-d-stat{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-label-secondary);font-size:11px}
.zc-d-stat[data-zero="true"]{opacity:.45}
.zc-d-stat i,.zc-d-legend-item i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.zc-d-stat[data-status="passed"] i,.zc-d-legend-item[data-status="passed"] i{background:var(--dsw-alias-state-success-primary)}
.zc-d-stat[data-status="in_progress"] i,.zc-d-stat[data-status="submitted"] i,.zc-d-legend-item[data-status="in_progress"] i,.zc-d-legend-item[data-status="submitted"] i{background:var(--dsw-alias-brand-primary)}
.zc-d-stat[data-status="needs_rework"] i,.zc-d-stat[data-status="blocked"] i,.zc-d-legend-item[data-status="needs_rework"] i,.zc-d-legend-item[data-status="blocked"] i{background:var(--dsw-alias-state-warn-primary)}
.zc-d-stat[data-status="rejected"] i{background:var(--dsw-alias-state-error-primary)}
.zc-d-stat b{font-weight:700;color:var(--dsw-alias-label-primary)}
.zc-d-cap-warn{color:var(--dsw-alias-state-warn-primary);font-weight:600;opacity:1}
.zc-d-controls{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.zc-d-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 10px;font:inherit;font-size:12px;font-weight:600;line-height:1.3;cursor:pointer;transition:filter .15s ease,transform .15s ease;white-space:nowrap}
.zc-d-btn:hover{filter:brightness(1.08)}.zc-d-btn:active{transform:translateY(1px)}
.zc-d-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.zc-d-btn:disabled{opacity:.55;cursor:wait}
.zc-d-ghost{background:transparent;border-color:var(--dsw-alias-border-l1);font-weight:500;padding:4px 9px}
.zc-d-primary-btn{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-layer-1)}
.zc-d-warn-btn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.zc-d-danger-btn{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);background:transparent}
.zc-d-confirm{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-bg-layer-1)}
.zc-d-pipeline{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 16px 10px}
.zc-d-step{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);font-size:11.5px;opacity:.68}
.zc-d-step-num{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:1px solid var(--dsw-alias-border-l2);font-size:10px;font-weight:700}
.zc-d-step[data-state="current"]{color:var(--dsw-alias-brand-primary);font-weight:700;opacity:1}
.zc-d-step[data-state="current"] .zc-d-step-num{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-layer-1)}
.zc-d-step[data-state="done"]{opacity:1;color:var(--dsw-alias-label-primary)}
.zc-d-step[data-state="done"] .zc-d-step-num{background:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-bg-layer-1)}
.zc-d-step-sep{opacity:.35;font-size:16px}
.zc-d-notice{margin:0 16px 10px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap;font-size:12px}
.zc-d-paused{border-color:var(--dsw-alias-state-warn-primary)}.zc-d-paused strong{color:var(--dsw-alias-state-warn-primary)}
.zc-d-inline-error,.zc-d-error{color:var(--dsw-alias-state-error-primary)}
.zc-d-activity{display:flex;align-items:flex-start;gap:9px;padding:9px 16px;border-top:1px solid var(--dsw-alias-border-l1);border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
.zc-d-live-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-brand-primary);margin-top:5px;flex:none;animation:zc-d-pulse 1.2s ease-in-out infinite}
.zc-d-activity[data-interrupting="true"] .zc-d-live-dot{background:var(--dsw-alias-state-warn-primary)}
@keyframes zc-d-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.72)}}
.zc-d-activity-copy{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}.zc-d-activity-copy strong{font-size:12.5px}
.zc-d-label{color:var(--dsw-alias-label-secondary);font-size:11px}
.zc-d-small{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.zc-d-activity-time{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex:0 1 320px;font-size:11px;color:var(--dsw-alias-label-secondary);text-align:right}
.zc-d-stopping{color:var(--dsw-alias-state-warn-primary)}
.zc-d-section-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 16px 2px}
.zc-d-section-head h3{margin:0;font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary)}
.zc-d-legend{display:flex;flex-wrap:wrap;gap:3px 10px;padding:2px 16px 5px}
.zc-d-legend-item{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-label-secondary);font-size:10.5px}
.zc-d-graph-scroll{overflow:auto;max-height:280px;overscroll-behavior:contain;padding:5px 10px 8px;scrollbar-width:thin}
.zc-d-graph{position:relative;margin:0 auto}
.zc-d-edges{position:absolute;inset:0;overflow:visible;pointer-events:none}
.zc-d-edge-idle{color:var(--dsw-alias-border-l2)}.zc-d-edge-active{color:var(--dsw-alias-brand-primary)}.zc-d-edge-done{color:var(--dsw-alias-state-success-primary)}
.zc-d-edge-active path{stroke-dasharray:5 4;animation:zc-d-dash 1.2s linear infinite}
@keyframes zc-d-dash{to{stroke-dashoffset:-18}}
.zc-d-node{position:absolute;appearance:none;display:flex;flex-direction:column;justify-content:space-between;align-items:stretch;gap:4px;text-align:left;padding:8px 9px;border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-state-idle-primary);border-radius:9px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:11.5px;cursor:pointer;overflow:hidden;box-shadow:0 1px 3px color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent);transition:border-color .15s ease,box-shadow .15s ease,transform .15s ease}
.zc-d-node:hover{transform:translateY(-1px);border-color:var(--dsw-alias-brand-primary)}
.zc-d-node:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.zc-d-node[aria-pressed="true"]{box-shadow:0 0 0 2px var(--dsw-alias-brand-primary)}
.zc-d-node[data-status="passed"]{border-left-color:var(--dsw-alias-state-success-primary)}
.zc-d-node[data-status="in_progress"],.zc-d-node[data-status="submitted"]{border-left-color:var(--dsw-alias-brand-primary)}
.zc-d-node[data-status="submitted"]{border-top-style:dashed;border-right-style:dashed;border-bottom-style:dashed}
.zc-d-node[data-status="needs_rework"],.zc-d-node[data-status="blocked"]{border-left-color:var(--dsw-alias-state-warn-primary)}
.zc-d-node[data-status="rejected"]{border-left-color:var(--dsw-alias-state-error-primary)}
.zc-d-node-head{display:flex;align-items:center;gap:4px;min-width:0}
.zc-d-node-id{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10.5px;font-weight:800;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);flex:none}
.zc-d-status-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-idle-primary);flex:none}
.zc-d-node[data-status="passed"] .zc-d-status-dot,.zc-d-pill[data-tone="passed"] .zc-d-status-dot{background:var(--dsw-alias-state-success-primary)}
.zc-d-node[data-status="in_progress"] .zc-d-status-dot,.zc-d-node[data-status="submitted"] .zc-d-status-dot,.zc-d-pill[data-tone="active"] .zc-d-status-dot{background:var(--dsw-alias-brand-primary);animation:zc-d-pulse 1.2s ease-in-out infinite}
.zc-d-node[data-status="needs_rework"] .zc-d-status-dot,.zc-d-node[data-status="blocked"] .zc-d-status-dot,.zc-d-pill[data-tone="warn"] .zc-d-status-dot,.zc-d-pill[data-tone="paused"] .zc-d-status-dot{background:var(--dsw-alias-state-warn-primary)}
.zc-d-node[data-status="rejected"] .zc-d-status-dot,.zc-d-pill[data-tone="danger"] .zc-d-status-dot{background:var(--dsw-alias-state-error-primary)}
.zc-d-node-owner{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:98px}
.zc-d-node-title{font-weight:600;font-size:11.5px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.zc-d-node-foot{display:flex;justify-content:space-between;gap:6px;color:var(--dsw-alias-label-secondary);font-size:10px}
.zc-d-details{margin:2px 16px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);padding:9px 11px}
.zc-d-details-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:5px}.zc-d-details-head strong{font-size:12.5px}
.zc-d-details-id{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--dsw-alias-brand-primary);font-weight:800}
.zc-d-details-head .zc-d-pill{margin-left:auto;padding:1px 7px;font-size:10.5px}
.zc-d-detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:5px 12px}
.zc-d-detail-grid>div{display:flex;flex-direction:column;min-width:0;font-size:11.5px;overflow-wrap:anywhere}
.zc-d-detail-note{display:flex;flex-direction:column;gap:1px;margin-top:6px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l1);font-size:11.5px;overflow-wrap:anywhere}
.zc-d-detail-note .zc-d-label{font-size:10.5px;font-weight:600}
.zc-d-placeholder{display:flex;flex-direction:column;align-items:center;gap:4px;padding:16px 24px 18px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:11.5px}
.zc-d-placeholder strong{color:var(--dsw-alias-label-primary);font-size:12.5px}.zc-d-placeholder-glyph{font-size:24px;opacity:.4;line-height:1.1}
.zc-d-final{margin:0 16px 10px;padding:8px 10px;border:1px solid var(--dsw-alias-state-success-primary);border-radius:8px;display:flex;flex-direction:column;gap:3px;font-size:11.5px;overflow-wrap:anywhere}
.zc-d-final strong{color:var(--dsw-alias-state-success-primary)}.zc-d-final code{font-size:10.5px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;opacity:.85}
.zc-d-footer{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 16px 8px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:10.5px}
.zc-d-refresh{display:inline-flex;align-items:center;gap:4px}.zc-d-refresh i{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-success-primary)}
.zc-d-mission-picker{display:inline-flex;align-items:center;gap:6px}.zc-d-mission-picker select{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;padding:2px 5px;font:inherit;max-width:330px}
.zc-d-collapsed-body{display:flex;align-items:center;gap:12px;padding:0 16px 10px;flex-wrap:wrap}.zc-d-collapsed-body .zc-d-progress-track{flex:1;min-width:130px}.zc-d-active-text{color:var(--dsw-alias-brand-primary)}
.zc-d-error-card{padding:12px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.zc-d-error-card span{color:var(--dsw-alias-state-error-primary);flex:1}
.zc-d-node[data-status="aborted"]{border-left-color:var(--dsw-alias-state-warn-primary);opacity:.82;border-style:dashed;border-left-style:solid}
.zc-d-node[data-status="aborted"] .zc-d-status-dot,.zc-d-stat[data-status="aborted"] i{background:var(--dsw-alias-state-warn-primary)}
.zc-d-details[data-status="aborted"]{border-color:var(--dsw-alias-state-warn-primary)}
.zc-d-details-head .zc-d-btn{padding:4px 8px;font-size:11px}
.zc-d-details{z-index:1}
.zc-d-editing{border-color:var(--dsw-alias-brand-primary)!important}
.zc-d-editor{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.zc-d-editor-title{display:flex;flex-direction:column;gap:3px;font-size:12.5px;font-weight:700}
.zc-d-editor-title .zc-d-pill{white-space:normal;font-weight:400;font-size:10.5px;line-height:1.45;align-items:flex-start;border-radius:7px;padding:5px 7px;color:var(--dsw-alias-label-secondary)}
.zc-d-editor-notice{margin:0;padding:6px 8px}
.zc-d-form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px 12px}
.zc-d-field{display:flex;flex-direction:column;gap:3px;min-width:0}
.zc-d-field .zc-d-label{font-weight:600}
.zc-d-field input,.zc-d-field textarea,.zc-d-field select{box-sizing:border-box;width:100%;resize:vertical;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:6px 8px;font:inherit;font-size:11.5px;line-height:1.5;outline:none}
.zc-d-field input:focus,.zc-d-field textarea:focus,.zc-d-field select:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,transparent)}
.zc-d-field textarea{min-height:58px}
.zc-d-field input::placeholder,.zc-d-field textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.65}
.zc-d-editor-actions{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.zc-d-saved{color:var(--dsw-alias-state-success-primary);font-size:11.5px;font-weight:600;margin:4px 0}
.zc-d-adjust-history .zc-d-adjust-entry{padding-left:8px;border-left:2px solid var(--dsw-alias-brand-primary);line-height:1.5}
.zc-d-detail-hint{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.5;margin-top:6px;opacity:.85}
@media (max-width:620px){.zc-d-details-head .zc-d-btn{margin-left:0!important}.zc-d-form-grid{grid-template-columns:1fr}.zc-d-editor-title .zc-d-pill{display:block}}
@media (prefers-reduced-motion:reduce){.zc-d-indeterminate,.zc-d-live-dot,.zc-d-edge-active path,.zc-d-status-dot{animation:none!important}.zc-d-progress-fill,.zc-d-node{transition:none!important}}
@media (max-width:620px){.zc-d-hero{padding-bottom:8px}.zc-d-activity-time{align-items:flex-start;text-align:left;flex-basis:100%}.zc-d-section-head{flex-wrap:wrap}.zc-d-pipeline{gap:4px}.zc-d-step{font-size:10.5px}.zc-d-node-owner{max-width:72px}}
.zc-d-backdrop{position:fixed;inset:0;z-index:10000;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent);backdrop-filter:blur(3px)}
.zc-d-card[data-maximized="true"]{position:fixed;z-index:10001;inset:clamp(8px,2vh,24px) clamp(8px,2vw,32px);width:auto;max-width:none;max-height:none;height:auto;border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.38)}
.zc-d-card[data-maximized="true"] .zc-d-graph-scroll{max-height:min(58vh,720px)}
@media (max-width:620px){.zc-d-card[data-maximized="true"]{inset:6px;border-radius:12px}}
`

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'zongcaiEnDashboard: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
      name: 'conversation.composer.dock', id: 'zongcai-en-dashboard', order: 25, label: 'Zongcai Thinktank progress',
        }, props => h(Dashboard, { sessionId: props.sessionId, t, Portal: props.useDocumentPortal(), useProjection: props.useProjection })))
      },
    }
  },
})
