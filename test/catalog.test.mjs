import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { promises as fs } from 'node:fs'
import { loadCatalog, catalogStats, searchCatalog, inferCategories } from '../lib/catalog.mjs'
import { CapabilityDiscovery, eligible } from '../lib/capabilities.mjs'

const NOW = new Date('2026-12-27T04:00:00Z')

test('内置目录覆盖历轮调研的 GitHub 仓库与任务型 skill 条目，并明确许可/安装方式', () => {
  const info = catalogStats()
  const raw = loadCatalog()
  assert.ok(info.totalEntries >= 760)
  assert.ok(info.freeOpenSourceEntries >= 671)
  assert.equal(info.offline, true)
  const repos = new Set(raw.entries.map(e => e.repo.toLowerCase()))
  for (const r of ['pytorch/pytorch', 'sympy/sympy', 'docling-project/docling', 'paddlepaddle/paddleocr', 'wanglin2/mind-map', 'ffmpeg/ffmpeg', 'vllm-project/vllm', 'leanprover/lean4', 'cantera/cantera', 'dolfinx', 'csml-rpi/foam-agent', 'google-deepmind/mujoco', 'hugohe3/ppt-master', 'microsoft/agent-framework', 'precice/precice', 'idaholab/moose', 'elmercsc/elmerfem', 'openfoam/openfoam-dev', 'su2code/su2', 'pybamm-team/pybamm', 'cai-aa/cad-agent-hub', 'cai-aa/cae-agent-hub', 'ansys/pyfluent-mcp', 'freecad/freecad', 'cadquery/cadquery', 'parkerhancock/patent_client', 'kicad/kicad-source-mirror', 'devbisme/skidl', 'tscircuit/tscircuit', 'yosyshq/yosys', 'verilator/verilator', 'open62541/open62541', 'pymodbus-dev/pymodbus', 'gijzelaerr/python-snap7', 'ottowayi/pycomm3', 'thiagoralves/openplc_v3', 'beremiz/beremiz', 'frangoteam/fuxa', 'huggingface/transformers', 'huggingface/diffusers', 'ggml-org/llama.cpp', 'danielgatis/rembg', 'sanster/iopaint', 'vercel/satori', 'typst/typst', 'palxiao/poster-design', 'wan-video/wan2.2', 'comfy-org/comfyui', 'bilibili/gpt-sovits', 'qwenaudio/cosyvoice', 'coreyhaines31/marketingskills', 'stanford-oval/storm', 'assafelovic/gpt-researcher', 'zenstory-ai/oh-story-dsh', 'eternityspring/shuohao-skills']) {
    if (r === 'dolfinx') assert.ok(repos.has('fenics/dolfinx'))
    else assert.ok(repos.has(r), `missing ${r}`)
  }
  assert.equal(new Set(raw.entries.map(e => e.id)).size, raw.entries.length, 'catalog ids must be unique')
  for (const e of raw.entries) {
    assert.match(e.url, /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    assert.ok(Array.isArray(e.categories) && e.categories.length >= 1)
    assert.ok(['permissive', 'copyleft', 'conditional', 'noncommercial', 'unclear'].includes(e.licenseClass))
    if (e.freeOpenSource && e.kinds[0] === 'reference') {
      assert.equal(e.install.mode, 'reference')
    } else if (e.freeOpenSource) {
      assert.ok(['permissive', 'copyleft'].includes(e.licenseClass), `${e.repo} free flag vs class`)
      assert.ok(!['reference'].includes(e.install.mode), `${e.repo} free but no install plan`)
      assert.ok(['python-wheel', 'npm-package', 'skill', 'dsh_plugin', 'source', 'manual'].includes(e.install.mode))
    } else {
      assert.equal(e.kinds[0], 'reference')
      assert.equal(e.install.mode, 'reference')
    }
    assert.ok(['code_package', 'skill', 'dsh_plugin', 'reference'].includes(e.kinds[0]))
  }
  const by = Object.fromEntries(raw.entries.map(e => [e.repo.toLowerCase(), e]))
  assert.equal(by['microsoft/autogen'].archived, true)
  assert.equal(by['microsoft/autogen'].freeOpenSource, false)
  assert.equal(by['n8n-io/n8n'].freeOpenSource, false)
  assert.equal(by['sakanaai/ai-scientist'].licenseClass, 'conditional')
  assert.equal(by['riteouschris-max/journal-club-ppt'].licenseClass, 'unclear')
  assert.equal(by['sympy/sympy'].install.mode, 'python-wheel')
  assert.equal(by['nvidia/tensorrt-edge-llm'].freeOpenSource, true)
  assert.equal(by['nvidia/tensorrt-edge-llm'].install.mode, 'manual')
  assert.equal(by['endless-frontic/endless-math-physics'].kinds[0], 'dsh_plugin')
  const skillEntries = raw.entries.filter(e => e.kinds[0] === 'skill')
  assert.ok(skillEntries.length >= 53)
  assert.ok(skillEntries.some(e => e.id === 'skill-kdense-scientific' && e.install.skillPack === true))
  assert.ok(skillEntries.some(e => e.id === 'skill-easyslides'))
  assert.ok(skillEntries.some(e => e.id === 'skill-cad-agent-hub' && e.install.skillPack === true))
  assert.ok(skillEntries.some(e => e.id === 'skill-patent-research'))
  assert.equal(by['thiagoralves/openplc_v3'].licenseClass, 'copyleft')
  assert.equal(by['vishakha2121/patentmind-ai'].freeOpenSource, false)
  assert.equal(by['freecad/freecad'].archived, false)
  assert.equal(by['index-tts/index-tts'].freeOpenSource, false)
  assert.equal(by['tencent-hunyuan/hunyuanvideo'].freeOpenSource, false)
  assert.equal(by['nirdiamant/genai_agents'].freeOpenSource, false)
  assert.equal(by['vercel/satori'].license, 'MPL-2.0')
  assert.ok(skillEntries.some(e => e.id === 'skill-marketingskills' && e.licenseClass === 'permissive'))
  assert.ok(skillEntries.some(e => e.id === 'skill-seedance2'))
  assert.ok(skillEntries.some(e => e.id === 'skill-oh-story-drama'))
  assert.ok(skillEntries.some(e => e.id === 'skill-drama-skills'))
  const pluginEntry = raw.entries.find(e => e.id === 'plugin-oh-story-dsh')
  assert.equal(pluginEntry.kinds[0], 'dsh_plugin')
  assert.equal(pluginEntry.install.package, '@oh-story/dsh')
  assert.equal(pluginEntry.install.version, '0.2.1')
  assert.ok(skillEntries.some(e => e.id === 'skill-voicestudio' && e.repo === 'debpalash/VoiceStudio'))
  assert.ok(skillEntries.some(e => e.id === 'skill-book-to-skill' && e.licenseClass === 'permissive'))
  assert.ok(skillEntries.some(e => e.id === 'skill-obsidian-skills'))
  assert.ok(skillEntries.some(e => e.id === 'skill-obsidian-wiki'))
  assert.equal(by['awesome-selfhosted/awesome-selfhosted'].install.mode, 'reference')
  assert.equal(by['awesome-selfhosted/awesome-selfhosted'].freeOpenSource, false)
  assert.equal(by['agentscope-ai/reme'].license, 'Apache-2.0')
  assert.equal(by['modoojunko/my-wiki-skill'].freeOpenSource, false)
  for (const r of ['kratosmultiphysics/kratos','frontistr/frontistr','febiosoftware/febio','usnistgov/fipy','huggingface/lerobot','stack-of-tasks/pinocchio','petercorke/robotics-toolbox-python','stanfordasl/frax','xiaojie-xue/dynibo','synria-robotics/robocore','peng-zhihui/electronbot','loongopen/miniloong','haraduka/mevita','asimovinc/asimov-v0','unitreerobotics/unitree_robotskills','arpitg1304/robotics-agent-skills','matta-research-group/swiftpol','saullocastro/composites','pycalphad/pycalphad','sfetni/deep-matter-chem-skills']) {
    assert.ok(by[r], `missing v1.9/v2.0 repo ${r}`)
  }
  assert.equal(by['opensees/opensees'].freeOpenSource, false)
  assert.equal(by['dingyanglyu/matos'].freeOpenSource, false)
  assert.equal(by['asimovinc/asimov-v0'].licenseClass, 'copyleft')
  assert.ok(skillEntries.some(e => e.id === 'skill-femis'))
  assert.ok(skillEntries.some(e => e.id === 'skill-unitree-robotskills'))
  assert.ok(skillEntries.some(e => e.id === 'skill-robotics-agent-skills'))
})

test('rc.8 网络搜索/爬虫/下载优先：SearXNG、Jina Reader、Stagehand、newspaper3k、Readability 与 web-access skill 已入目录', () => {
  const raw = loadCatalog()
  const by = Object.fromEntries(raw.entries.map(e => [e.id, e]))
  for (const id of ['searxng--searxng', 'jina-ai--reader', 'browserbase--stagehand', 'codelucas--newspaper', 'mozilla--readability', 'skill-web-access']) {
    assert.ok(by[id], `缺少 ${id}`)
    assert.equal(by[id].freeOpenSource, true)
    assert.equal(by[id].webPriority, true)
    assert.equal(by[id].tier, 1)
    assert.match(by[id].url, /^https:\/\/github\.com\//)
    assert.ok(['permissive', 'copyleft'].includes(by[id].licenseClass))
  }
  assert.equal(by['skill-web-access'].install.mode, 'skill')
  assert.deepEqual(by['skill-web-access'].install.skillPaths, ['SKILL.md'])
  assert.equal(by['codelucas--newspaper'].install.mode, 'python-wheel')
  assert.equal(by['browserbase--stagehand'].install.mode, 'npm-package')
  assert.ok(by['firecrawl--firecrawl'].webPriority && by['d4vinci--scrapling'].webPriority && by['skill-scrapling-official'].webPriority)
})

test('rc.8 任务上下文优先排序：调研/爬虫/网页下载任务把搜索抓取包和 skill 排到前面', () => {
  const research = searchCatalog(
    { kind: 'code_package', need: '市场调研 联网搜索 网页抓取', why: '调研任务', search_queries: ['web search crawler'] },
    '需要做市场调研、联网检索和网页抓取', { limit: 12 })
  const codeIds = research.candidates.map(c => c.catalogId)
  assert.ok(codeIds.slice(0, 6).some(id => id === 'jina-ai--reader'))
  assert.ok(codeIds.slice(0, 6).some(id => id === 'firecrawl--firecrawl'))
  assert.ok(codeIds.slice(0, 6).some(id => id === 'searxng--searxng'))
  assert.ok(codeIds.slice(0, 6).some(id => id === 'browserbase--stagehand'))
  assert.ok(research.candidates.some(c => c.catalogMatch.reasons.some(r => /调研\/爬虫\/网页下载任务优先加权/.test(r))))
  const download = searchCatalog(
    { kind: 'code_package', need: '网页下载 抓取正文 HTML 转 Markdown', why: '网页下载', search_queries: ['web page to markdown', 'article extraction'] },
    '将网页下载并抽取正文', { limit: 10 })
  assert.ok(download.candidates.some(c => c.catalogId === 'jina-ai--reader'))
  assert.ok(download.candidates.some(c => c.catalogId === 'adbar--trafilatura'))
  assert.ok(download.candidates.some(c => c.catalogId === 'mozilla--readability'))
  const skill = searchCatalog(
    { kind: 'skill', need: '联网搜索 网页抓取 浏览器自动化', why: '调研', search_queries: ['web access skill'] },
    '调研任务需要联网搜索和网页下载', { limit: 6 })
  assert.equal(skill.candidates[0].catalogId, 'skill-web-access')
  assert.ok(skill.candidates.some(c => c.catalogId === 'skill-scrapling-official'))
  assert.ok(skill.candidates.some(c => c.catalogId === 'skill-browser-use'))
  assert.ok(skill.candidates.some(c => c.catalogId === 'skill-playwright-cli'))
})

test('任务类型与具体需求本地匹配：OCR、组会PPT、OpenFOAM、Lean4、电池、热物性', () => {
  const top = (kind, q, limit = 5) => searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  const ocr = top('code_package', '需要从PDF扫描件OCR提取表格', 12)
  assert.ok(ocr.candidates.some(c => c.name.toLowerCase() === 'paddlepaddle/paddleocr'))
  assert.ok(ocr.candidates.some(c => c.name.toLowerCase() === 'opendatalab/mineru'))
  assert.ok(ocr.candidates[0].categories.includes('ocr'))
  const pptSkills = top('skill', 'paper to editable pptx journal club')
  assert.equal(pptSkills.candidates[0]?.name.toLowerCase(), 'rimagination/easyslides')
  assert.equal(top('skill', '需要安装PDF处理技能').candidates[0].id, 'catalog:skill-anthropic-docx-pdf-pptx-xlsx')
  const cfd = top('code_package', 'OpenFOAM CFD simulation')
  assert.match(cfd.candidates[0].name, /foam-agent$/i)
  assert.equal(top('code_package', 'lean4 physics formal proof').candidates[0].name, 'leanprover/lean4')
  const battery = top('code_package', 'battery model LFP NMC111')
  assert.equal(battery.candidates[0].name.toLowerCase(), 'pybamm-team/pybamm', 'broad battery modelling should prefer the active general framework')
  assert.ok(battery.candidates.some(c => /nmc111-model/.test(c.name)))
  assert.ok(battery.candidates.some(c => /lfp-model/.test(c.name)))
  assert.equal(top('code_package', 'CoolProp thermodynamic properties').candidates[0].name.toLowerCase(), 'coolprop/coolprop')
  const research = top('skill', 'vllm serving large language model inference', 6)
  assert.equal(research.candidates[0].id, 'catalog:skill-orchestra-ai-research')
  const kdense = top('skill', 'materials science pymatgen computational chemistry', 6)
  assert.equal(kdense.candidates[0].id, 'catalog:skill-materials-simulation')
  assert.ok(kdense.candidates.some(c => c.id === 'catalog:skill-kdense-scientific'))
  assert.deepEqual(top('dsh_plugin', 'need math physics Lean skill router for DSH').candidates[0].name, 'endless-frontic/endless-math-physics')
  const refs = top('reference', 'awesome solvers list')
  assert.ok(refs.candidates.length >= 1 && refs.candidates.every(c => c.installMode === 'reference'))
})

test('新增工程领域：多物理场、商业CAD/CAE、专利、PCB/电路/EDA、工业自动化按任务匹配', () => {
  const top = (kind, q, limit = 6) => searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  assert.equal(top('code_package', 'multiphysics coupling precice fsi').candidates[0].name, 'precice/precice')
  const coupled = top('code_package', '多物理场耦合 流固耦合 共轭传热 多求解器联合仿真')
  assert.ok(coupled.candidates.slice(0, 5).some(c => c.name === 'precice/precice'))
  assert.ok(coupled.candidates.slice(0, 5).some(c => c.name === 'idaholab/moose'))
  assert.ok(coupled.candidates.slice(0, 5).some(c => c.name.toLowerCase() === 'elmercsc/elmerfem'))
  for (const q of ['需要控制 SolidWorks 自动建模并导出工程图', 'AutoCAD 2024 DWG 自动化 MCP', 'CATIA V5 MCP 自动建模']) {
    const r = top('code_package', q)
    assert.equal(r.candidates[0].name.toLowerCase(), 'cai-aa/cad-agent-hub', q)
    assert.equal(r.candidates[0].installMode, 'manual')
    assert.equal(r.candidates[0].license, 'MIT')
  }
  // 2026-12 调研新增了专门的 SolidWorks 自动化技能包，应优先于通用 CAD Agent Hub。
  assert.equal(top('skill', 'SolidWorks 自动建模 工程图 CAD skill').candidates[0].id, 'catalog:skill-solidworks-automation')
  assert.equal(top('code_package', 'ANSYS Workbench 结构仿真 自动化').candidates[0].name.toLowerCase(), 'cai-aa/cae-agent-hub')
  assert.equal(top('code_package', 'Abaqus job submission MCP').candidates[0].name.toLowerCase(), 'cai-aa/abaqus-mcp')
  const fluent = top('code_package', 'Fluent CFD PyFluent MCP 自动化')
  assert.ok(fluent.candidates.slice(0, 3).some(c => c.name === 'ansys/pyfluent-mcp'))
  assert.ok(fluent.candidates.slice(0, 3).some(c => c.name === 'ansys/pyfluent'))
  const patent = top('skill', '专利撰写 挖掘创新点 查新')
  assert.ok(patent.candidates.some(c => c.id === 'catalog:skill-rezvani-patent'))
  assert.ok(patent.candidates.some(c => c.id === 'catalog:skill-patent-research'))
  const priorArt = top('code_package', '专利检索 现有技术 新颖性 创造性 prior art')
  assert.ok(priorArt.candidates.some(c => c.name === 'parkerhancock/patent_client'))
  assert.ok(priorArt.candidates.some(c => c.catalogId === 'cyy1018abc-kyy--patent-research-skill' || c.name === 'cyy1018abc-kyy/patent-research-skill'))
  assert.equal(top('code_package', 'KiCad schematic circuit design SDK').candidates[0].name.toLowerCase(), 'kicad/kicad-source-mirror')
  assert.ok(top('code_package', 'PCB设计 Altium Designer 自动化').candidates.some(c => c.name === 'tscircuit/tscircuit' && c.installMode === 'npm-package'))
  assert.equal(top('code_package', 'LTspice 电路仿真').candidates[0].name, 'ra3xdh/qucs_s')
  assert.equal(top('code_package', 'Vivado Verilog RTL 仿真 FPGA').candidates[0].name.toLowerCase(), 'yosyshq/yosys')
  assert.equal(top('code_package', 'TIA Portal 博途 PLC 编程 工业自动化').candidates[0].name.toLowerCase(), 'thiagoralves/openplc_v3')
  assert.equal(top('code_package', 'Siemens S7 PLC 读取数据').candidates[0].name.toLowerCase(), 'gijzelaerr/python-snap7')
  assert.equal(top('code_package', 'Allen Bradley Studio 5000 EtherNet/IP').candidates[0].name.toLowerCase(), 'ottowayi/pycomm3')
  const aero = top('code_package', '空气动力学 流体力学 CFD 气动优化')
  assert.ok(aero.candidates.some(c => c.name.toLowerCase() === 'openfoam/openfoam-dev'))
  assert.ok(aero.candidates.some(c => c.name.toLowerCase() === 'su2code/su2'))
  const cats = inferCategories('分析多物理场耦合，并做PCB与电路设计、SPICE仿真和工业PLC控制')
  for (const c of ['multiphysics', 'pcb', 'circuit-simulation', 'industrial-automation']) assert.ok(cats.some(x => x.category === c), c)
})

test('v1.8 点名项目与知识库：提示优化器、VoiceStudio、book-to-skill、离线/在线知识库与RAG组件', () => {
  const top = (kind, q, limit = 8) => searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  const optimizer = top('code_package', '提示词优化器 prompt optimizer 优化提示词 对比测试')
  assert.equal(optimizer.candidates[0].name, 'linshenkx/prompt-optimizer')
  assert.equal(optimizer.candidates[0].installMode, 'manual')
  assert.match(optimizer.candidates[0].url, /github\.com\/linshenkx\/prompt-optimizer$/)
  const voice = top('code_package', 'VoiceStudio 本地声音克隆 配音 有声书')
  assert.equal(voice.candidates[0].name.toLowerCase(), 'debpalash/voicestudio')
  assert.match(voice.candidates[0].license, /AGPL-3\.0/)
  assert.equal(voice.candidates[0].installMode, 'manual')
  assert.ok(voice.candidates.some(c => c.name === 'bayshier/voicestudio-zh'))
  const voiceSkill = top('skill', 'VoiceStudio 配音 skill')
  assert.equal(voiceSkill.candidates[0].id, 'catalog:skill-voicestudio')
  assert.equal(voiceSkill.candidates[0].skillPaths[0], 'skills/voicestudio/SKILL.md')
  const book = top('skill', 'book-to-skill 把书籍 PDF 转成 Agent 技能 读书笔记')
  assert.equal(book.candidates[0].id, 'catalog:skill-book-to-skill')
  assert.deepEqual(book.candidates[0].skillPaths, ['SKILL.md'])
  const everything = top('code_package', 'HeyPuter everything 开源软件替代')
  assert.equal(everything.candidates[0].name.toLowerCase(), 'heyputer/everything')
  assert.match(everything.candidates[0].license, /MIT/)
  assert.equal(everything.candidates[0].installMode, 'manual')
  assert.ok(top('code_package', 'HeyPuter Puter 自托管互联网计算机').candidates.some(c => c.name.toLowerCase() === 'heyputer/puter'))
  const local = top('code_package', '创建本地知识库 Obsidian 官方 skills Markdown知识管理')
  assert.ok(local.candidates.some(c => c.name.toLowerCase() === 'obsidianmd/obsidian-skills'))
  assert.ok(local.candidates.some(c => c.name.toLowerCase() === 'ar9av/obsidian-wiki' && c.installMode === 'python-wheel'))
  const kbSkills = top('skill', '本地知识库 Obsidian wiki ingest query 知识编译')
  assert.equal(kbSkills.candidates[0].id, 'catalog:skill-obsidian-wiki')
  assert.ok(kbSkills.candidates.some(c => c.id === 'catalog:skill-obsidian-skills'))
  assert.equal(kbSkills.candidates[0].skillPack, true)
  const memory = top('code_package', '本地 Markdown 知识图谱 AI长期记忆 Basic Memory MCP')
  assert.equal(memory.candidates[0].name.toLowerCase(), 'basicmachines-co/basic-memory')
  assert.equal(memory.candidates[0].installMode, 'python-wheel')
  assert.equal(memory.candidates[0].installPackage, 'basic-memory')
  const notes = top('code_package', '自托管笔记软件 Logseq Joplin SiYuan Trilium 第二大脑')
  for (const r of ['logseq/logseq', 'laurent22/joplin', 'siyuan-note/siyuan', 'triliumnext/trilium']) assert.ok(notes.candidates.some(c => c.name.toLowerCase() === r), r)
  const team = top('code_package', '自托管知识库 AFFiNE AppFlowy Docmost Wiki.js Outline Memos')
  for (const r of ['toeverything/affine', 'appflowy-io/appflowy', 'docmost/docmost', 'requarks/wiki', 'outline/outline', 'usememos/memos']) assert.ok(team.candidates.some(c => c.name.toLowerCase() === r), r)
  const vectors = top('code_package', '向量数据库 RAG FAISS pgvector Qdrant Weaviate Milvus Chroma')
  for (const r of ['facebookresearch/faiss', 'pgvector/pgvector', 'qdrant/qdrant', 'weaviate/weaviate', 'milvus-io/milvus', 'chroma-core/chroma']) assert.ok(vectors.candidates.some(c => c.name.toLowerCase() === r), r)
  const ref = top('reference', 'awesome-selfhosted 自托管免费软件清单')
  assert.equal(ref.candidates[0].name, 'awesome-selfhosted/awesome-selfhosted')
  assert.equal(ref.candidates[0].installMode, 'reference')
  assert.match(ref.candidates[0].license, /CC BY-SA/)
  assert.ok(top('skill', 'my-wiki 个人知识库 SKILL').candidates.every(c => c.id !== 'catalog:skill-my-wiki'))
  assert.ok(top('skill', '本地知识库构建').candidates.every(c => c.installMode === 'skill' && c.source === 'bundled_catalog'))
})

test('v1.9/v2.0 新增CAE/机械加工/材料/机器人按任务匹配，非商业或未许可仅参考', () => {
  const top = (kind, q, limit = 7) => searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  assert.equal(top('skill', '流体力学 有限元 CFD CAE 分析 GCI V&V femis').candidates[0].id, 'catalog:skill-femis')
  const structure = top('code_package', '结构强度 刚度 有限元 模态分析 CAE Kratos FrontISTR CalculiX')
  assert.ok(structure.candidates.slice(0, 3).some(c => c.name.toLowerCase() === 'kratosmultiphysics/kratos'))
  assert.ok(structure.candidates.some(c => c.name.toLowerCase() === 'frontistr/frontistr'))
  const heat = top('code_package', '传热学 有限元 热分析 共轭传热 Elmer FEniCS FiPy')
  assert.ok(heat.candidates.some(c => c.name.toLowerCase() === 'usnistgov/fipy' && c.installMode === 'python-wheel'))
  assert.ok(heat.candidates.some(c => c.name.toLowerCase() === 'fenics/dolfinx'))
  assert.equal(top('code_package', '机械加工 铣削 切削力 颤振 稳定性叶图 MillPlus').candidates[0].name.toLowerCase(), 'gourpe23/millplus')
  assert.equal(top('code_package', '复合材料 层合板 刚度 复合材料与工程').candidates[0].name.toLowerCase(), 'saullocastro/composites')
  assert.equal(top('code_package', '高分子材料 聚合物 模拟 SwiftPol 分子动力学').candidates[0].name.toLowerCase(), 'matta-research-group/swiftpol')
  const alloy = top('code_package', '金属材料 合金 相图 热力学 CALPHAD pycalphad')
  assert.ok(alloy.candidates.slice(0, 3).some(c => c.name.toLowerCase() === 'pycalphad/pycalphad'))
  assert.ok(top('skill', '材料科学 材料化学 计算材料 skills').candidates.some(c => c.id === 'catalog:skill-matsci-ai'))
  const ai = top('code_package', '机器人强化学习 VLA LeRobot OpenPI RLinf robo-gym')
  for (const r of ['huggingface/lerobot','physical-intelligence/openpi','rlinf/rlinf','jr-robotics/robo-gym']) assert.ok(ai.candidates.some(c => c.name.toLowerCase() === r), r)
  const kin = top('code_package', '机器人运动学 动力学 计算 Pinocchio Robotics Toolbox frax')
  for (const r of ['petercorke/robotics-toolbox-python','stack-of-tasks/pinocchio','stanfordasl/frax']) assert.ok(kin.candidates.some(c => c.name.toLowerCase() === r), r)
  assert.equal(top('skill', '机器人 AI 算法 软件 Agent skills ROS LeRobot').candidates[0].id, 'catalog:skill-robotics-agent-skills')
  assert.equal(top('skill', 'Unitree 机器人技能 整理桌面 下棋').candidates[0].id, 'catalog:skill-unitree-robotskills')
  const hw = top('code_package', '机器人结构设计 开源人形 四足 ElectronBot MiniLoong MEVITA')
  for (const r of ['peng-zhihui/electronbot','haraduka/mevita','loongopen/miniloong']) assert.ok(hw.candidates.some(c => c.name.toLowerCase() === r), r)
  const seen = top('reference', 'OpenSees OpenSeesPy 有限元结构分析', 20)
  assert.ok(seen.candidates.every(c => c.installMode === 'reference'))
  assert.ok(seen.candidates.some(c => c.name.toLowerCase() === 'opensees/opensees'))
  assert.ok(top('code_package', 'MatOS materials agent noncommercial').candidates.every(c => c.name.toLowerCase() !== 'dingyanglyu/matos'))
})

test('v2.1 编码Agent与工程能力Skills匹配，缺许可/不明确项目不自动', () => {
  const top = (q, limit = 7) => searchCatalog({ kind: 'code_package', need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  assert.equal(top('OpenCode 开源编码Agent CLI anomalyco opencode').candidates[0].name.toLowerCase(), 'anomalyco/opencode')
  assert.equal(top('gptme 终端编码Agent github').candidates[0].name.toLowerCase(), 'gptme/gptme')
  assert.equal(top('Hermes Agent NousResearch').candidates[0].name.toLowerCase(), 'nousresearch/hermes-agent')
  assert.equal(top('earendil-works/pi AI agent toolkit unified LLM API TUI').candidates[0].name.toLowerCase(), 'earendil-works/pi')
  assert.equal(top('ZhikunCode 中文开源AI编程工作台').candidates[0].name.toLowerCase(), 'zhikunqingtao/zhikuncode')
  assert.equal(top('Claw Code Rust coding agent').candidates[0].name.toLowerCase(), 'ultraworkers/claw-code')
  for (const [kind, q, expected] of [['skill','addyosmani agent skills 生产级工程技能','skill-addyosmani'],['skill','mattpocock skills spec plan build test review','skill-mattpocock'],['skill','superpowers obra 工程能力 agent skills','skill-superpowers'],['skill','Everything Claude Code ECC harness skills','skill-ecc'],['skill','badlogic/pi-skills Pi skills coding agent engineering skills','skill-pi-skills']]) {
    assert.equal(searchCatalog({kind,need:q,why:'',search_queries:[q],blocking:false},'',{limit:1}).candidates[0].id,`catalog:${expected}`)
  }
  assert.ok(top('KISS Sorcar GitHub').candidates.every(c => !c.name.toLowerCase().includes('kiss')))
  assert.ok(top('agent-toolkit-cli').candidates.some(c => c.name.toLowerCase() === 'ajanderson1/agent-toolkit-cli'))
})

test('v2.2 视频模型/SDK、剪映草稿、Photoshop自动化匹配；无许可平台与商业模型只按边界处理', () => {
  const top = (kind, q, limit = 8) => searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  const seed = top('skill', 'Seedance 2.0 视频创意镜头词库 全模态API CLI')
  assert.ok(seed.candidates.some(c => c.id === 'catalog:skill-seedance2-api'))
  const sdk = top('code_package', 'OpenAI Sora 2 API Python SDK 官方')
  assert.ok(sdk.candidates.some(c => c.name.toLowerCase() === 'openai/openai-python' && c.installMode === 'python-wheel'))
  const veo = top('code_package', 'Google Gen AI Python SDK Veo 3.1')
  assert.ok(veo.candidates.some(c => c.name.toLowerCase() === 'googleapis/python-genai' && c.installMode === 'python-wheel'))
  const runway = top('code_package', 'Runway API Python SDK Gen-3')
  assert.ok(runway.candidates.some(c => c.name.toLowerCase() === 'runwayml/sdk-python' && c.installMode === 'python-wheel'))
  const luma = top('code_package', 'Luma Dream Machine Ray API Python SDK')
  assert.ok(luma.candidates.some(c => c.name.toLowerCase() === 'lumalabs/lumaai-python' && c.installMode === 'python-wheel'))
  assert.ok(top('code_package', 'MiniMax 海螺 Hailuo 视频 MCP 官方').candidates.some(c => c.name.toLowerCase() === 'minimax-ai/minimax-mcp' && c.installMode === 'manual'))
  assert.ok(top('code_package', '阿里 通义万相 Wan DashScope API SDK').candidates.some(c => c.name.toLowerCase() === 'dashscope/dashscope-sdk-python' && c.installMode === 'python-wheel'))
  assert.ok(top('code_package', '火山引擎 Seedance API Python SDK').candidates.some(c => c.name.toLowerCase() === 'volcengine/volcengine-python-sdk'))
  assert.ok(top('code_package', '可灵 Kling API 视频生成').candidates.some(c => c.name.toLowerCase() === 'yihong0618/klingcreator'))
  const social = top('skill', 'Kling Luma Runway Veo CapCut AI视频 社交技能')
  assert.ok(social.candidates.some(c => c.id === 'catalog:skill-social-video'))
  const edit = top('code_package', '剪映 pyJianYingDraft Python 草稿生成 自动化')
  assert.ok(edit.candidates.some(c => c.name.toLowerCase() === 'guanyixuan/pyjianyingdraft' && c.installMode === 'python-wheel'))
  const ps = top('code_package', 'Photoshop MCP Python API 图层 JSX 自动化')
  for (const r of ['loonghao/photoshop-python-api-mcp-server','loonghao/photoshop-python-api','psd-tools/psd-tools','adobedocs/uxp-photoshop']) assert.ok(ps.candidates.some(c => c.name.toLowerCase() === r), r)
  assert.ok(ps.candidates.some(c => c.name.toLowerCase() === 'psd-tools/psd-tools' && c.installMode === 'python-wheel'))
  const ref = top('reference', 'DU8866-nice awesome-ai-drama AI短剧漫剧索引')
  assert.ok(ref.candidates.some(c => c.name.toLowerCase() === 'du8866-nice/awesome-ai-drama' && c.installMode === 'reference'))
  assert.ok(top('reference', '万兴剧厂 ReelMate CLI 自动化').candidates.some(c => c.name.toLowerCase() === 'infometa/workbuddyskills' && c.installMode === 'reference'))
  assert.ok(top('code_package', '小云雀 Pippit 短剧工作台 开源').candidates.some(c => c.name.toLowerCase() === 'tengxianhai/ai-short-drama-agent' && c.installMode === 'manual'))
  assert.ok(top('code_package', 'Pika H3 Flex 视频生成').candidates.every(c => c.name.toLowerCase() !== 'pika-labs/pika-h3-flex'))
})

test('非商用/自定义/归档项目不会进入自动免费开源推荐', () => {
  for (const [kind, q] of [['code_package', 'n8n automation workflow'], ['code_package', 'Dify LLM platform'], ['code_package', 'Microsoft AutoGen multi-agent'], ['code_package', 'Sakana AI Scientist autonomous research'], ['code_package', 'Dify workflow'], ['code_package', 'Rockchip RKNN3 toolkit']]) {
    const r = searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit: 20 })
    for (const name of ['n8n-io/n8n', 'langgenius/dify', 'microsoft/autogen', 'sakanaai/ai-scientist', 'airockchip/rknn3-toolkit']) {
      assert.ok(!r.candidates.some(c => c.name.toLowerCase() === name), `${name} must not be auto-recommended for ${q}`)
    }
  }
  const cats = inferCategories('需做有限元结构分析并做CFD流场仿真，最后Lean4证明')
  assert.ok(cats.some(x => x.category === 'fem'))
  assert.ok(cats.some(x => x.category === 'cfd'))
  assert.ok(cats.some(x => x.category === 'formal'))
})

test('v1.7 新领域：生成式AI、P图/渲染/海报、AI漫剧、市场调研按任务需求匹配', () => {
  const top = (kind, q, limit = 6) => searchCatalog({ kind, need: q, why: '', search_queries: [q], blocking: false }, '', { limit })
  const local = top('code_package', '本地部署开源生成式AI模型运行 Ollama llama.cpp')
  assert.ok(['ggml-org/llama.cpp', 'ollama/ollama'].every(r => local.candidates.slice(0, 4).some(c => c.name.toLowerCase() === r)))
  const creativeSkill = top('skill', '生成式AI营销文案 广告创意技能')
  assert.equal(creativeSkill.candidates[0].id, 'catalog:skill-marketingskills')
  assert.equal(creativeSkill.candidates[0].installMode, 'skill')
  const retouch = top('code_package', '图像P图 去掉背景 rembg 修图 inpainting')
  assert.equal(retouch.candidates[0].name.toLowerCase(), 'danielgatis/rembg')
  assert.equal(retouch.candidates[0].installMode, 'python-wheel')
  assert.ok(retouch.candidates.some(c => c.name.toLowerCase() === 'sanster/iopaint'))
  const poster = top('code_package', '海报设计 海报制作 HTML转SVG渲染排版')
  assert.equal(poster.candidates[0].name.toLowerCase(), 'vercel/satori')
  assert.equal(poster.candidates[0].installMode, 'npm-package')
  assert.equal(poster.candidates[0].license, 'MPL-2.0')
  assert.ok(poster.candidates.some(c => c.name.toLowerCase() === 'linebender/resvg'))
  const t2i = top('code_package', 'AI绘画 文生图 Stable Diffusion ComfyUI')
  assert.ok(t2i.candidates.some(c => c.name.toLowerCase() === 'comfy-org/comfyui'))
  assert.ok(t2i.candidates.some(c => c.name.toLowerCase() === 'huggingface/diffusers' && c.installMode === 'python-wheel'))
  const drama = top('skill', 'AI漫剧制作 剧本 分镜 角色设定 全流程')
  const dramaIds = drama.candidates.slice(0, 6).map(c => c.id)
  assert.ok(dramaIds.includes('catalog:skill-seedance2'))
  assert.ok(dramaIds.includes('catalog:skill-shuohao-drama'))
  assert.ok(dramaIds.includes('catalog:skill-drama-skills'))
  assert.ok(dramaIds.includes('catalog:skill-oh-story-drama'))
  const plugin = top('dsh_plugin', 'AI短剧 漫剧 创作工作台 DSH插件')
  assert.equal(plugin.candidates[0].id, 'catalog:plugin-oh-story-dsh')
  assert.equal(plugin.candidates[0].installPackage, '@oh-story/dsh')
  assert.equal(plugin.candidates[0].installVersion, '0.2.1')
  assert.equal(top('code_package', 'AI漫剧 开源 视频生成模型 Wan2.2 LTX').candidates[0].name.toLowerCase(), 'wan-video/wan2.2')
  const voice = top('code_package', '配音 声音克隆 多角色 TTS 中文')
  assert.ok(voice.candidates.slice(0, 4).some(c => c.name.toLowerCase() === 'bilibili/gpt-sovits'))
  assert.ok(voice.candidates.slice(0, 4).some(c => c.name.toLowerCase() === 'qwenlm/qwen3-tts'))
  assert.ok(top('code_package', 'AI配乐 音乐生成 ACE-Step').candidates[0].name.toLowerCase().includes('ace-step'))
  assert.ok(top('code_package', '视频字幕 翻译 剪辑 自动配音').candidates.some(c => c.name.toLowerCase() === 'huanshere/videolingo'))
  const market = top('skill', '市场调研 客户研究 竞品分析 营销技能')
  assert.equal(market.candidates[0].id, 'catalog:skill-marketingskills')
  const research = top('code_package', '市场调研 深度研究报告 竞品分析 gpt-researcher')
  assert.equal(research.candidates[0].name.toLowerCase(), 'assafelovic/gpt-researcher')
  assert.ok(research.candidates.some(c => c.name.toLowerCase() === 'stanford-oval/storm'))
  const nc = top('skill', 'AI漫剧 一键成片 火宝 drama')
  assert.ok(!nc.candidates.some(c => ['chatfire-ai/huobao-drama', 'liangdabiao/seedance2-storyboard-generator', 'songguoxs/seedance-prompt-skill'].includes(c.name.toLowerCase())))
  assert.ok(nc.candidates.every(c => c.source === 'bundled_catalog' && c.installMode === 'skill'))
  for (const category of ['generative-ai', 'ai-drama', 'market-research']) assert.ok(inferCategories(category === 'generative-ai' ? '用生成式AI做创作' : category === 'ai-drama' ? '制作AI漫剧和分镜' : '做市场调研和竞品分析').some(x => x.category === category))
})

test('离线时先从内置目录选出 SymPy；已有可信命中不调用GitHub，批准动作说明为隔离二进制wheel', async () => {
  let fetchCalls = 0
  const d = new CapabilityDiscovery({ get() {} }, { fetch: async () => { fetchCalls += 1; throw new Error('offline fixture') }, sleep: async () => {}, now: () => NOW, minGithubSearchIntervalMs: 0, githubToken: null })
  const r = await d.discover({ kind: 'code_package', need: 'sympy symbolic math', why: 'verify formulas', search_queries: ['sympy symbolic math'], blocking: true })
  assert.equal(r.catalog.status, 'ok')
  assert.equal(r.catalog.matched, true)
  assert.equal(r.catalog.fallbackTriggered, false)
  assert.equal(r.github.status, 'skipped_catalog_match')
  assert.equal(r.pluginMarket.status, 'skipped_catalog_match')
  assert.equal(fetchCalls, 0, 'catalog match must avoid external GitHub search/commit resolution for the wheel')
  assert.ok(r.catalog.matchedCategories.includes('scientific'))
  const rec = r.candidates.find(c => c.candidateId === r.recommendedCandidateId)
  assert.equal(rec.source, 'bundled_catalog')
  assert.equal(rec.name, 'sympy/sympy')
  assert.equal(rec.installMode, 'python-wheel')
  assert.equal(rec.installVersion, '1.14.0')
  assert.ok(eligible({ kind: 'code_package' }, rec))
  assert.match(r.requestedActions.join(' '), /二进制wheel/)
  assert.match(rec.caveats.join(' '), /未审计/)
})

test('内置目录无匹配/无合格候选时回退GitHub检索，失败状态如实记录', async () => {
  let fetchCalls = 0
  const d = new CapabilityDiscovery({ get() {} }, { fetch: async () => { fetchCalls += 1; throw new Error('offline fixture') }, sleep: async () => {}, now: () => NOW, minGithubSearchIntervalMs: 0 })
  const r = await d.discover({ kind: 'code_package', need: 'zqxjk nonexistent proprietary niche capability', why: 'unlisted tool', search_queries: ['zqxjk nonexistent proprietary niche capability'], blocking: true })
  assert.equal(r.catalog.status, 'ok')
  assert.equal(r.catalog.candidateCount, 0)
  assert.equal(r.catalog.matched, false)
  assert.equal(r.catalog.fallbackTriggered, true)
  assert.equal(r.github.status, 'error')
  assert.ok(fetchCalls >= 1, 'GitHub fallback should actually be attempted')
  assert.equal(r.github.attempts.length, 1)
  assert.equal(r.recommendedCandidateId, null)
})

function tarHeader(name, size, type = '0') {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100, 'utf8')
  h.write('0000644\0', 100, 8, 'ascii'); h.write('0000000\0', 108, 8, 'ascii'); h.write('0000000\0', 116, 8, 'ascii')
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii'); h.write('00000000000\0', 136, 12, 'ascii')
  h.fill(32, 148, 156); h.write(type, 156, 1, 'ascii'); h.write('ustar\0', 257, 6, 'ascii'); h.write('00', 263, 2, 'ascii')
  return h
}
function tarEntry(name, text, type = '0') {
  const data = Buffer.from(text, 'utf8'); const h = tarHeader(name, data.length, type); const pad = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([h, data, pad])
}
function tarGz(entries) { return zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)])) }

test('批准后任务隔离安装Python wheel：禁止源码构建、记录解析版本、不执行系统安装', async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'tezhan-cat-pip-'))
  try {
    const state = { run_dir: path.join(workspace, '.tezhan', 'runs', 'tz-test') }
    const app = { id: 'APP-001', need: { kind: 'code_package', need: 'sympy symbolic math', search_queries: ['sympy symbolic math'] } }
    const candidate = searchCatalog({ kind: 'code_package', need: 'sympy symbolic math', why: '', search_queries: ['sympy symbolic math'], blocking: false }, '', { limit: 1 }).candidates[0]
    const calls = []
    const commandRunner = async (cmd, args, opts) => {
      calls.push({ cmd, args, cwd: opts.cwd })
      if (args.includes('--version')) return { code: 0, stdout: 'Python 3.12.0', stderr: '' }
      assert.equal(cmd, 'python')
      assert.equal(args.slice(0, 4).join(' '), '-m pip install --disable-pip-version-check')
      assert.ok(args.includes('--only-binary=:all:'))
      assert.ok(args.includes('--target'))
      // --only-binary=:all: rejects sdists instead of building them.
      const target = args[args.indexOf('--target') + 1]
      const report = args[args.indexOf('--report') + 1]
      await fs.mkdir(target, { recursive: true })
      await fs.writeFile(path.join(target, 'sympy.py'), '# stub installed wheel\n')
      await fs.writeFile(report, JSON.stringify({ install: [{ metadata: { name: 'sympy', version: '1.14.0' } }, { metadata: { name: 'mpmath', version: '1.3.0' } }] }))
      return { code: 0, stdout: 'Successfully installed sympy-1.14.0 mpmath-1.3.0', stderr: '' }
    }
    const d = new CapabilityDiscovery({ get() {} }, { catalog: false, commandRunner, pythonExecutable: 'python' })
    const result = await d.executeApproved(workspace, state, app, candidate, { signal: new AbortController().signal })
    assert.equal(result.status, 'installed')
    assert.equal(result.installScope, 'task-local')
    assert.equal(result.pythonPath, '.tezhan/runs/tz-test/runtime/python/site-packages')
    assert.deepEqual(result.installedPackages, [{ name: 'sympy', version: '1.14.0' }, { name: 'mpmath', version: '1.3.0' }])
    assert.ok(calls.some(c => c.args.includes('sympy==1.14.0')))
    assert.ok(!calls.some(c => c.args.includes('--user') || c.args.includes('--break-system-packages')))
    assert.equal(await fs.readFile(path.join(workspace, result.pythonPath, 'sympy.py'), 'utf8'), '# stub installed wheel\n')
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})

test('批准后任务隔离npm安装：忽略生命周期脚本并记录精确解析版本', async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'tezhan-cat-npm-'))
  try {
    const state = { run_dir: path.join(workspace, '.tezhan', 'runs', 'tz-node') }
    const candidate = searchCatalog({ kind: 'code_package', need: 'marked markdown parser', why: '', search_queries: ['marked markdown parser'], blocking: false }, '', { limit: 1 }).candidates[0]
    assert.equal(candidate.name.toLowerCase(), 'markedjs/marked')
    assert.equal(candidate.installMode, 'npm-package')
    const calls = []
    const commandRunner = async (cmd, args, opts) => {
      calls.push({ cmd, args })
      if (args.includes('--version')) return { code: 0, stdout: '10.0.0', stderr: '' }
      assert.equal(cmd, 'npm.cmd')
      assert.ok(args.includes('--ignore-scripts') && args.includes('--save-exact') && args.includes('marked'))
      const prefix = args[args.indexOf('--prefix') + 1]
      const pj = JSON.parse(await fs.readFile(path.join(prefix, 'package.json'), 'utf8'))
      pj.dependencies = { marked: '12.0.0' }
      await fs.writeFile(path.join(prefix, 'package.json'), JSON.stringify(pj))
      await fs.mkdir(path.join(prefix, 'node_modules', 'marked'), { recursive: true })
      await fs.writeFile(path.join(prefix, 'node_modules', 'marked', 'package.json'), '{"name":"marked","version":"12.0.0"}')
      return { code: 0, stdout: 'added 1 package', stderr: '' }
    }
    const d = new CapabilityDiscovery({ get() {} }, { catalog: false, commandRunner, npmExecutable: 'npm.cmd' })
    const result = await d.executeApproved(workspace, state, { id: 'APP-002', need: { kind: 'code_package' } }, candidate)
    assert.equal(result.status, 'installed')
    assert.equal(result.nodeModulesPath, '.tezhan/runs/tz-node/runtime/node/node_modules')
    assert.deepEqual(result.installedPackages, [{ name: 'marked', version: '12.0.0' }])
    assert.match(result.detail, /未运行第三方生命周期脚本/)
    assert.ok(calls.some(c => c.args.includes('--ignore-scripts')))
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})

test('大型框架/硬件SDK的manual目录项不偷偷执行安装，返回官方来源与人工步骤', async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'tezhan-cat-manual-'))
  try {
    let called = false
    const d = new CapabilityDiscovery({ get() {} }, { catalog: false, commandRunner: async () => { called = true; return { code: 0 } } })
    const manual = { id: 'catalog:vllm-project--vllm', source: 'bundled_catalog', name: 'vllm-project/vllm', title: 'vllm', installMode: 'manual', installReason: '需GPU/CUDA专用环境', url: 'https://github.com/vllm-project/vllm' }
    const result = await d.executeApproved(workspace, { run_dir: path.join(workspace, '.tezhan/runs/zc') }, { id: 'APP-003', need: { kind: 'code_package' } }, manual)
    assert.equal(result.status, 'awaiting_manual_install')
    assert.equal(result.sourceUrl, manual.url)
    assert.equal(called, false)
    assert.ok(result.requestedSteps.length >= 2)
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})

test('oh-story-dsh 目录项交给 DSH 原生插件管理器安装已发布固定 npm 版本；不执行第三方构建脚本', async () => {
  const candidate = searchCatalog({ kind: 'dsh_plugin', need: 'AI短剧 漫剧 创作工作台 DSH插件', why: '', search_queries: ['ai drama dsh plugin'], blocking: false }, '', { limit: 1 }).candidates[0]
  assert.equal(candidate.id, 'catalog:plugin-oh-story-dsh')
  assert.equal(eligible({ kind: 'dsh_plugin' }, candidate), true)
  let received = null
  const ctx = { get(name) { return name === 'pluginManager' ? { installBundle: async (spec, options) => { received = { spec, options }; return { changed: true, application: 'restart-required', target: 'desktop', bundle: '@oh-story/dsh', version: '0.2.1' } } } : undefined } }
  const d = new CapabilityDiscovery(ctx, { catalog: false, commandRunner: async () => { throw new Error('must not run command for plugin install') } })
  const out = await d.executeApproved(os.tmpdir(), { run_dir: os.tmpdir() }, { id: 'APP-DRAMA', need: { kind: 'dsh_plugin' } }, candidate)
  assert.equal(out.status, 'installed_restart_required')
  assert.equal(out.installSpec, '@oh-story/dsh@0.2.1')
  assert.deepEqual(received.options, { enabled: true })
  assert.match(out.detail, /必须重启 DSH/)
})

test('内置目录技能按固定提交与指定SKILL.md安装；大型技能包只选需求最相关的少量技能', async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'tezhan-cat-skill-'))
  try {
    const state = { run_dir: path.join(workspace, '.tezhan', 'runs', 'tz-skill') }
    const rawOfficial = searchCatalog({ kind: 'skill', need: 'pdf skill', why: '', search_queries: ['pdf skill'], blocking: false }, '', { limit: 1 }).candidates[0]
    assert.equal(rawOfficial.id, 'catalog:skill-anthropic-docx-pdf-pptx-xlsx')
    const officialArchive = tarGz([
      tarEntry('skills-abc/skills/pdf/SKILL.md', '---\nname: pdf-skill\ndescription: Work with PDF files\n---\n# PDF\n'),
      tarEntry('skills-abc/skills/docx/SKILL.md', '---\nname: docx-skill\ndescription: Work with Word files\n---\n# DOCX\n'),
    ])
    const fetchOfficial = async (url) => { assert.match(url, /codeload\.github\.com\/anthropics\/skills\/tar\.gz\/a{40}$/); return new Response(officialArchive, { status: 200 }) }
    const d1 = new CapabilityDiscovery({ get() {} }, { catalog: false, fetch: fetchOfficial })
    const pdfOnly = { ...rawOfficial, commit: 'a'.repeat(40), skillPaths: ['skills/pdf/SKILL.md'] }
    let out = await d1.executeApproved(workspace, state, { id: 'APP-S1', need: { kind: 'skill', need: 'pdf skill', search_queries: ['pdf skill'] } }, pdfOnly)
    assert.equal(out.status, 'installed')
    assert.deepEqual(out.installedSkills.map(s => s.name), ['pdf-skill'])
    assert.ok((await fs.stat(path.join(workspace, '.dsh/skills/pdf-skill/SKILL.md'))).isFile())
    await assert.rejects(() => fs.access(path.join(workspace, '.dsh/skills/docx-skill')))

    const rawPack = searchCatalog({ kind: 'skill', need: 'vllm serving large language model inference', why: '', search_queries: ['vllm serving large language model inference'], blocking: false }, '', { limit: 1 }).candidates[0]
    assert.equal(rawPack.id, 'catalog:skill-orchestra-ai-research')
    const packArchive = tarGz([
      tarEntry('research-abc/06-inference/vllm/SKILL.md', '---\nname: vllm-serving\ndescription: High-throughput LLM serving with vLLM\n---\n'),
      tarEntry('research-abc/06-inference/sglang/SKILL.md', '---\nname: sglang-serving\ndescription: Structured generation serving with SGLang\n---\n'),
      tarEntry('research-abc/10-agents/crewai/SKILL.md', '---\nname: crewai-agents\ndescription: Multi-agent role orchestration\n---\n'),
    ])
    const d2 = new CapabilityDiscovery({ get() {} }, { catalog: false, fetch: async () => new Response(packArchive, { status: 200 }) })
    const pack = { ...rawPack, commit: 'b'.repeat(40), skillPack: true, maxSkills: 1 }
    out = await d2.executeApproved(workspace, state, { id: 'APP-S2', need: { kind: 'skill', need: 'vllm serving large language model inference', search_queries: ['vllm serving'] } }, pack)
    assert.equal(out.status, 'installed')
    assert.deepEqual(out.installedSkills.map(s => s.name), ['vllm-serving'])
    assert.equal((await fs.stat(path.join(workspace, '.dsh/skills/vllm-serving'))).isDirectory(), true)
    await assert.rejects(() => fs.access(path.join(workspace, '.dsh/skills/sglang-serving')))
  } finally { await fs.rm(workspace, { recursive: true, force: true }) }
})
