/**
 * Bundled catalog of free/open-source capabilities collected from the v1.5
 * GitHub research report. The catalog contains links and metadata only; it
 * never embeds third-party source code. Matching is purely local/offline.
 */
import fs from 'node:fs'

const CATALOG_URL = new URL('../catalog/free-capabilities.json', import.meta.url)

export const CATALOG_CATEGORY_LABELS = {
  documents: '文档/Office/PDF处理',
  ocr: 'OCR文字识别',
  images: '图片处理与生成',
  markdown: 'Markdown解析与转换',
  mindmap: '思维导图',
  video: '视频/音频/语音/字幕',
  charts: '图表与数据可视化',
  academic: '学术论文/写作/审稿/组会',
  presentation: 'PPT/演示文稿',
  scientific: '科学计算/符号/数值/科研',
  physics: '物理/力学/仿真',
  chemistry: '化学/材料/热力学',
  battery: '电池/电化学',
  cfd: 'CFD/流体仿真',
  fem: '有限元/结构/多物理场',
  electromagnetics: '电磁/光子/天线/加速器',
  formal: 'Lean4/形式化验证/定理证明',
  crawler: '爬虫/网页抓取/浏览器自动化',
  'web-search': '网络搜索/搜索引擎/搜索API/研究检索',
  'web-download': '网页下载/内容提取/HTML转Markdown/浏览器抓取',
  agents: 'Agent/多智能体/编排',
  rag: 'RAG/检索/知识库',
  workflow: '自动化与工作流',
  serving: 'LLM推理与服务',
  edge: '端侧/嵌入式/NPU推理',
  deeplearning: '深度学习/模型开发',
  vision: '计算机视觉/检测/分割/跟踪',
  rl: '强化学习',
  evaluation: '评测/可观测性/质量与安全',
  embodied: '具身智能/机器人/世界模型',
  mcp: 'MCP工具协议',
  'research-agents': '科研Agent/自主发现/AI for Science',
  education: '教学/论文实现/学习示例',
  reference: '目录/基准/参考资源',
  'general-ai': '通用AI',
  multiphysics: '多物理场耦合/联合仿真',
  cad: 'CAD参数化建模/商业CAD自动化',
  cae: 'CAE仿真自动化/商业CAE控制',
  patents: '专利检索/查新/撰写/创新挖掘',
  pcb: 'PCB/原理图/电子电路设计',
  'circuit-simulation': 'SPICE/模拟与混合信号电路仿真',
  'digital-eda': '数字EDA/FPGA/ASIC/RTL验证',
  'industrial-automation': '工业自动化/PLC/SCADA/OPC UA/Modbus',
  'generative-ai': '生成式AI/基础模型/创作应用',
  'prompt-engineering': '提示工程/结构化生成/创意技能',
  'image-editing': '图像P图/修复/抠图/超分/渲染',
  'poster-render': '海报排版/画布编辑/矢量渲染',
  'ai-drama': 'AI短剧/漫剧全流程/剧本分镜/角色一致性',
  'video-generation': 'AI视频生成/图生视频/数字人',
  'tts-voice': '语音合成/配音/声音克隆/口型同步',
  'music-audio': 'AI音乐/配乐/音效生成',
  'post-production': '字幕/翻译/剪辑/补帧/视频超分',
  'market-research': '市场调研/竞品分析/客户研究/营销技能',
  'prompt-optimization': '提示词优化/对比测试/版本管理/MCP提示工具',
  'knowledge-base': '本地/线上知识库/第二大脑/笔记/Wiki/知识编译',
  'rag-vector': 'RAG/嵌入/向量检索/知识图谱基础设施',
  'self-hosted': '自托管免费软件索引/网络服务',
  'robotics-ai': '机器人AI/VLA/模仿学习/强化学习/具身仿真',
  'kinematics-dynamics': '机器人运动学/动力学计算/控制/规划/ROS',
  'robot-hardware': '机器人结构设计/开源硬件/人形/四足/机械臂样机',
  'materials-science': '材料科学与工程/材料信息学/材料模拟',
  'polymer-composites': '高分子/复合材料/层合板/软物质',
  'quantum-chemistry': '量子化学/电子结构/DFT/第一性原理',
  'machining': '机械加工/铣削/切削/CNC/CAM/制造',
  'coding-agents': '编码Agent/CLI/工程自动化/代码能力',
  'coding-skills': '工程能力技能包/规划实现测试评审/软件交付',
  'video-model-apis': '主流商业视频模型 API/SDK/MCP/Sora·Veo·Runway等',
  'video-platform-automation': '短剧平台与剪映CapCut自动化/草稿/导出',
  'photoshop-automation': 'Photoshop/PSD/JSX/UXP 自动化与图像编辑',
  'self-evolution': '自我进化/自更新/自迭代/技能与工作流优化',
  wireless: '无线通信/5G/6G/SDR/通信信号处理',
  'network-simulation': '网络仿真/网络数字孪生/核心网实验',
  'signal-processing': '数字信号处理/通信基带/波形与均衡',
  'workflow-optimization': '工作流拓扑与算法优化（DAG/并行/难度路由/演化搜索）',
}

// Keywords are matched only against local need/search-query/task text. They
// are never sent to GitHub or any external service.
export const CATALOG_CATEGORY_KEYWORDS = {
  documents: ['文档', 'office', 'word', 'docx', 'doc', 'pdf', 'excel', 'xlsx', 'xls', '表格', '幻灯片', 'ppt', 'pptx', 'presentation', '合同', '报告', 'mammoth', 'openpyxl', 'xlsxwriter', 'xlrd', 'python-docx', 'python-pptx', 'markitdown', 'docling', 'mineru', 'pdfplumber', 'pypdf', 'pdf2docx'],
  ocr: ['ocr', '文字识别', '识别文字', '提取文字', '扫描件', '扫描', '图片文字', '手写', 'paddleocr', 'tesseract', 'rapidocr', 'easyocr', 'surya', 'text recognition', 'extract text from image', 'hardcoded subtitle', '硬字幕'],
  images: ['图片', '图像', '照片', 'image', 'png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'tif', 'tiff', '修图', '裁剪', '截图', '缩略图', 'pillow', 'imagemagick', 'libvips', 'sharp', 'cv2', 'scikit-image'],
  markdown: ['markdown', 'commonmark', 'mdx', 'marked', 'markdown-it', 'remark', 'pandoc', 'goldmark', 'markmap', 'mermaid'],
  mindmap: ['思维导图', 'mindmap', 'mind map', 'xmind', 'opml', 'freemind', 'markmap', 'mmap', 'mermaid'],
  video: ['视频', 'video', '音频', 'audio', 'movie', 'mp4', 'mov', 'mkv', 'avi', 'webm', 'moviepy', 'ffmpeg', 'pyav', '字幕', 'subtitle', '剪辑', '语音', 'speech', 'asr', 'whisper', '转写', 'transcrib'],
  charts: ['图表', 'chart', 'plot', '柱状图', '折线图', '曲线图', '可视化', 'dashboard', '仪表盘', '数据作图', 'matplotlib', 'plotly', 'echarts', 'xlsxwriter'],
  academic: ['学术', '论文', 'paper', '期刊', 'journal', '文献', 'literature', 'cite', 'citation', '引用', '审稿', 'reviewer', 'rebuttal', 'thesis', '学位', '组会', 'journal club', '科研写作', 'latex', 'bibtex', 'texmark', 'md2docx'],
  presentation: ['ppt', 'pptx', '幻灯片', '演示', '汇报', 'slides', 'deck', 'presentation', '组会', 'easyslides', 'ppt-master', 'pptagent', 'guizang'],
  scientific: ['科学计算', 'scientific', 'symbolic', '符号', '数值计算', 'pinn', 'scientific machine learning', 'sciml', 'physics-informed', 'differentiable', '可微', '仿真', 'simulation', '物理', 'physics', '化学', 'chemistry', '材料', 'materials', 'quantum', '量子', '科研', 'research', 'sympy', 'scipy', 'pint', 'julum?'],
  physics: ['物理', 'physics', '力学', 'mechanics', '热力学', 'thermodynamics', '电磁', 'electromagnet', '量子', 'quantum', '声学', 'acoustics', '粒子', 'particle', '加速器', 'accelerator', '光子', 'photonics', 'mujoco', 'dolfinx', 'fenics', 'openfoam'],
  chemistry: ['化学', 'chemistry', 'chemical', '分子', 'molecule', 'molecular', '材料', 'materials', '催化', 'catalyst', '燃烧', 'combustion', '电池', 'battery', 'electrolyte', '电解液', '热物性', 'thermophysical', '工质', '制冷剂', '相平衡', 'rdkit', 'openbabel', 'pymatgen', 'cantera', 'coolprop', 'thermo'],
  battery: ['电池', 'battery', 'nmc', 'nmc111', 'lfp', 'lifepo4', 'li-ion', 'lithium', 'electrode', '电极', 'electrolyte', '电解液', 'battery model', 'frumkin', 'bandsolver'],
  cfd: ['cfd', '计算流体', '流体', 'fluid', 'openfoam', '流场', '网格无关', '湍流', 'turbulence', '空气动力', '空气动力学', '气动', 'aerodynamic', 'aerodynamics', 'airfoil', '机翼', 'drag', 'lift', '风洞', 'flume', 'su2', 'foam-agent', 'fluent'],
  fem: ['有限元', 'finite element', 'fem', '结构分析', 'structural', 'elasticity', '塑性', 'plasticity', '应力', 'strain', 'shell', 'plate', '计算力学', '工程仿真', 'multiphysics', '多物理场', 'pde', '偏微分', 'dolfinx', 'suanpan', 'calculix', 'agentfem', 'pyfe3d', 'structfea'],
  electromagnetics: ['电磁', 'electromagnet', '天线', 'antenna', '光子', 'photonic', 'fdtd', '矩量法', 'method of moments', 'wake potential', 'impedance', '束流', '微波', 'microwave', 'optics', 'meep', 'wakis', 'nec81', 'nec-81'],
  formal: ['lean', 'lean4', '形式化', 'formal verification', 'formalization', '定理证明', 'theorem proving', 'proof assistant', 'mathlib', '证明', 'autoformalization', 'physlib', 'leandojo'],
  crawler: ['爬虫', 'crawler', 'crawl', 'scrape', 'scraping', '抓取', '采集', '网页', 'web', 'html', 'url', '浏览器', 'browser', 'playwright', 'selenium', 'puppeteer', '搜索网页', 'trafilatura', 'scrapy', 'crawlee', 'scrapling', 'firecrawl', 'crawl4ai', 'colly', 'stagehand', 'newspaper3k', 'readability', 'jina reader', 'web-access'],
  'web-search': ['网络搜索', '联网搜索', '搜索网页', '网页搜索', '搜索引擎', '检索', '调研', '研究', '文献检索', '文献调研', '市场调研', '竞品调研', 'web search', 'web-search', 'search the web', 'search engine', 'metasearch', 'searxng', 'serp', 'search api', 'deep research', 'research', 'literature search', 'literature review', 'market research', 'competitive research'],
  'web-download': ['网页下载', '下载网页', '网页抓取', '抓取网页', '抓取', '采集', '下载', '内容提取', '正文提取', '网页正文', 'html to markdown', 'url to markdown', 'web to markdown', 'web download', 'download', 'fetch', 'fetch page', 'readability', 'trafilatura', 'jina reader', 'reader'],
  agents: ['agent', '智能体', '多agent', 'multi-agent', 'multiagent', 'team', 'workflow', '工作流', '编排', 'orchestrat', 'tool use', '工具调用', 'langgraph', 'crewai', 'adk', 'skill', 'autogen', 'agent-framework', 'langchain', 'smolagents'],
  rag: ['rag', '检索增强', '知识库', 'vector', '向量', 'embedding', '检索', 'search', '知识图谱', 'graphrag', 'document question', '文档问答', 'llamaindex', 'llama_index', 'haystack', 'ragflow'],
  workflow: ['工作流', 'workflow', '编排', 'automation', '自动化', '低代码', 'low-code', 'no-code', '可视化', 'n8n', 'dify', 'langflow', 'flowise', 'airflow', 'prefect', 'temporal', 'pipeline', 'dagster', 'activepieces'],
  serving: ['llm推理', 'llm serving', 'serving', '部署', 'deploy', 'vllm', 'lmdeploy', '推理引擎', '推理服务', '大模型服务', 'inference server', '吞吐', '量化', 'quantization', 'gpu inference'],
  edge: ['端侧', '边缘', 'edge', '嵌入式', 'embedded', 'android', 'ios', '手机', '移动端', 'npu', 'dsp', 'rknn', 'rkllm', 'rockchip', '瑞芯微', 'jetson', 'executorch', 'litert', 'mnn', 'tengine', '模型转换', 'onnx', 'tensorrt'],
  deeplearning: ['深度学习', 'deep learning', 'neural network', '神经网络', '训练', 'training', 'pytorch', 'tensorflow', 'keras', 'jax', 'flax', 'equinox', '模型开发', '机器学习', 'transformer'],
  vision: ['计算机视觉', 'computer vision', '检测', 'detection', '目标检测', 'yolo', 'detr', 'mmdetection', 'segmentation', '分割', '跟踪', 'tracking', 'supervision', '图像识别', '分类', 'pose'],
  rl: ['强化学习', 'reinforcement learning', 'rl', 'ppo', 'dqn', '策略训练', 'policy', 'agentgym', 'tianshou', 'rollout', 'reward'],
  evaluation: ['评测', '评估', 'evaluation', 'eval', 'benchmark', '测试', 'test', '可观测性', 'observability', 'tracing', 'trace', '监控', '红队', 'red team', 'prompt evaluation', '回归测试', 'langfuse', 'promptfoo', 'deepeval', 'phoenix', 'openllmetry'],
  embodied: ['具身', 'embodied', '机器人', 'robot', 'robotics', 'vla', '操作', 'manipulation', '控制', 'control', '世界模型', 'world model', 'sim2real', 'lerobot', 'openpi', 'openvla', 'mujoco', 'genesis', 'isaaclab', 'cosmos', 'vjepa', 'dreamerv3'],
  mcp: ['mcp', 'model context protocol', '工具服务器', 'mcp server', 'mcp client', 'fastmcp'],
  'research-agents': ['科研agent', 'scientific agent', 'research agent', 'ai scientist', 'autonomous discovery', '自主发现', 'ai for science', 'ai4science', '实验设计', '假设生成', '自动研究', 'paper qa', '文献调研', 'autonomous research', 'get physics done', 'gpd', 'ai-newton', 'code-as-world', 'evoscientist', 'paper-qa', 'sciagents', 'awesome-ai-for-science'],
  education: ['教学', '学习', '教程', '课程', '教学示例', 'annotated', 'paper implementation', '学习论文', 'learning', 'tutorial', 'physicskit', 'formulon'],
  reference: ['awesome', 'list', '目录', '资料', 'benchmark', '评测集'],
  'general-ai': ['general', '通用'],
  multiphysics: ['多物理场', '多物理', '耦合仿真', '耦合求解', 'multiphysics', 'multi-physics', 'coupled simulation', 'coupled physics', 'coupling', 'co-simulation', 'fsi', '流固耦合', '热固耦合', '热电耦合', '共轭传热', 'conjugate heat transfer', 'precice', 'moose', 'elmer', 'deal.ii', 'dealii', 'pymatgen', 'pybamm'],
  cad: ['cad', 'autocad', 'auto cad', 'solidworks', 'solid works', 'creo', 'proe', 'pro/e', 'pro engineer', 'catia', 'siemens nx', '西门子nx', 'fusion 360', 'autodesk fusion', '参数化建模', '三维建模', '3d建模', 'parametric modeling', 'freecad', 'cadquery', 'build123d', 'pythonocc', 'opencascade', 'occt', 'ezdxf', 'dxf', 'dwg', 'xcad', 'pycatia', 'pyautocad'],
  cae: ['cae', 'ansys', 'ansys workbench', 'workbench', 'fluent', 'pyfluent', 'abaqus', 'comsol', 'hypermesh', 'hyperworks', 'cst studio', 'cst studio suite', 'ansys mechanical', 'mapdl', 'ansys aedt', '有限元分析软件', '仿真软件控制', '工程仿真自动化', 'cad automation', 'cae automation', 'simulation automation'],
  patents: ['专利', 'patent', 'patents', '专利撰写', '专利写作', '专利挖掘', '创新点', '创新挖掘', '发明点', '发明构思', '专利查新', '查新', '新颖性', '创造性', '实用性', '权利要求', 'claims', '权利要求书', '说明书', '发明专利申请', '实用新型', '现有技术', 'prior art', 'novelty search', 'inventive step', 'patentability', 'patent drafting', 'patent writing', 'invention disclosure', '专利检索', '专利分析', '专利布局', '专利规避', 'fto', 'freedom to operate', 'uspto', 'epo', 'patentsview', 'patent_client'],
  pcb: ['pcb', 'pcb设计', 'pcb板', '电路板', '印制电路板', '印制板', '原理图', 'schematic', 'layout', '布线', 'layout设计', 'gerber', 'kicad', 'skidl', 'tscircuit', 'horizon eda', 'altium designer', 'altium', 'altium designer (ad)', 'cadence allegro', 'allegro', 'mentor pads', 'pads', 'orcad', 'easyeda', '嘉立创eda', '立创eda', 'eagle pcb'],
  'circuit-simulation': ['电路仿真', 'spice', 'spice仿真', 'ltspice', 'multisim', 'pspice', 'tina-ti', 'tina ti', 'cadence pspice', '模拟电路', '混合信号', 'analog simulation', 'mixed signal', 'ngspice', 'xyce', 'qucs', 'qucs-s', '电路分析', '电路模拟'],
  'digital-eda': ['eda', '芯片设计', '数字电路', '数字集成电路', '数字ic', '集成电路', 'fpga', 'cpld', 'asic', 'rtl', 'rtl设计', 'verilog', 'systemverilog', 'vhdl', 'rtl验证', '数字验证', '硬件验证', 'testbench', 'uvm', 'chip design', 'digital design', 'rtl to gds', 'gds', 'gdsii', '布局布线', 'place and route', 'logic synthesis', '逻辑综合', '物理设计', 'physical design', '兼容性验证', 'yosys', 'nextpnr', 'verilator', 'iverilog', 'cocotb', 'openroad', 'openlane', 'klayout', 'f4pga', 'vivado', 'quartus', 'vcs', 'xcelium', 'questa', 'modelsim', 'synopsys', 'cadence', 'siemens eda'],
  'industrial-automation': ['工业自动化', 'plc', 'plc编程', '可编程逻辑控制器', '梯形图', '结构化文本', 'ladder logic', 'iec 61131', 'iec61131', 'codesys', 'tia portal', '博途', '西门子博途', 'studio 5000', 'rockwell', '罗克韦尔', 'cx-one', 'sysmac', '欧姆龙', 'omron', 'ecoStruxure', 'ecostruxure', 'machine expert', '施耐德', 'schneider', 'gx works', '三菱plc', 'mitsubishi plc', 'opc ua', 'opcua', 'opc-ua', 'modbus', 'ethernet/ip', 'ethernet ip', 'profinet', 'profibus', 's7', 's7-1200', 's7-1500', 'scada', 'hmi', 'iiot', '工业协议', '工业控制', '工业通信', '数据采集与监控', 'openplc', 'beremiz', 'open62541', 'pymodbus', 'snap7', 'pycomm3', 'libplctag', 'fuxa'],
  'generative-ai': ['生成式ai', '生成式人工智能', '生成式', '文生图', '文生视频', '图生图', '图生视频', '文生音', 'aigc', 'generative ai', 'generative', 'text to image', 'text-to-image', 'image generation', 'image gen', 'video generation', 'text to speech', 'text-to-speech', 'tts', 'music generation', 'song generation', 'diffusion', 'diffusers', 'stable diffusion', 'comfyui', 'ollama', 'llama.cpp', 'llm', '大模型', '模型微调', 'lora', '提示词', 'prompt', 'ai绘画', 'ai作图', 'ai短片', 'ai创作'],
  'prompt-engineering': ['提示工程', '提示词工程', '提示词', 'prompt engineering', 'prompt', 'prompts', '结构化提示词', '结构化输出', 'structured output', 'structured generation', 'constrained generation', 'json schema', 'guidance', 'outlines', 'langgpt', 'system prompt', '角色提示词'],
  'image-editing': ['p图', '修图', '抠图', '去背景', '换背景', '图片编辑', '图像编辑', '图像修复', '消除', '擦除', '物体移除', '扩图', 'inpaint', 'inpainting', 'outpaint', 'outpainting', 'remove background', 'background removal', 'matting', 'image edit', 'image editing', 'retouch', 'photo editing', 'photo restoration', 'super resolution', 'super-resolution', 'upscale', 'upscaling', '超分', '放大图片', '高清放大', '补帧', '调色', 'color management', 'opencolorio', 'gmic', 'rembg', 'real-esrgan', 'iopaint', 'lama', 'krita'],
  'poster-render': ['海报', '海报设计', 'poster', 'poster design', '封面', '宣传图', 'banner', 'flyer', '封面设计', '排版', 'typesetting', 'typst', 'svg', '矢量', 'canvas', '画布', '图片设计', '平面设计', '渲染', 'render', 'rendering', '3d渲染', 'satori', 'resvg', 'fabric.js', 'konva', 'html-to-image', '海报制作', '长图', '缩略图', 'thumbnail', '封面图', '电商产品图'],
  'ai-drama': ['漫剧', 'ai漫剧', '短剧', 'ai短剧', 'ai短剧制作', '动态漫画', '漫画视频', '动漫短剧', '小说推文', '小说转视频', '小说改短剧', '小说改编', '剧本', '编剧', '分镜', '分镜脚本', '故事板', '角色一致性', '角色设定', '角色三视图', '三视图', '动漫', 'ai动漫', '影视', '微短剧', 'ai drama', 'ai comic', 'motion comic', 'manga drama', 'short drama', 'short-drama', 'micro drama', 'screenwriting', 'storyboard', 'story board', 'character consistency', 'toonflow', 'seedance', '漫剧老李', 'oh-story', 'shuohao', 'drama-skills', 'ai-comic', '漫剧制作'],
  'video-generation': ['视频生成', 'ai视频', 'ai视频生成', '图生视频', '文生视频', '首尾帧', '视频模型', '视频扩散', '长视频生成', '万相', 'wan2', 'wan 2', 'ltx', 'open-sora', 'framepack', 'hunyuanvideo', 'skyreels', 'seedance', 'sora', 'veo', 'kling', '可灵', '即梦', '视频提示词', 'text to video', 'text-to-video', 'image to video', 'i2v', 'video generation', 'talking video', 'talking head', '数字人', '口型', '口型同步', 'lip sync', 'lipsync'],
  'tts-voice': ['语音合成', '配音', '声音克隆', '语音克隆', '音色', '角色配音', '分角色配音', '零样本tts', '声音生成', '多说话人', 'tts', 'text to speech', 'text-to-speech', 'voice cloning', 'voice clone', 'voice design', 'zero shot tts', 'sovits', 'vibevoice', 'indextts', 'cosyvoice', 'f5-tts', 'qwen3-tts', 'voxcpm', 'megatts', 'fish speech', '口型同步', 'lip sync'],
  'music-audio': ['音乐生成', 'ai音乐', '配乐', '背景音乐', '歌曲生成', '写歌', '编曲', '翻唱', '音效', '拟音', '音乐', 'music generation', 'song generation', 'musicgen', 'ace-step', 'yue', 'suno', 'foley', 'sound effect', 'sound effects', 'video to audio', 'mmaudio', 'heartmula'],
  'post-production': ['剪辑', '视频剪辑', '字幕', '视频字幕', '自动字幕', '字幕翻译', '视频翻译', '配音翻译', '解说', '短视频解说', '视频超分', '画质修复', '补帧', '插帧', '后期', '剪映', 'video editing', 'video editor', 'subtitle', 'subtitles', 'caption', 'captions', 'video translation', 'dubbing', 'frame interpolation', 'video upscal', 'video restoration', 'moneyprinter', 'shotcut', 'videocaptioner', 'videolingo', 'pyvideotrans', 'video2x', 'seedvr', 'rife'],
  'market-research': ['市场调研', '市场研究', '行业研究', '行业调研', '行业分析', '竞品', '竞品分析', '竞品研究', '竞争对手', '竞争情报', '客户研究', '用户研究', '消费者研究', '消费者洞察', '品牌研究', '市场分析', '市场规模', '市场进入', '商业模式', '定价研究', '定价策略', '营销策略', '营销', '营销技能', '市场策略', '市场计划', '洞察', 'market research', 'market analysis', 'market research report', 'market intelligence', 'competitor analysis', 'competitor research', 'competitor intelligence', 'competitive intelligence', 'competitive research', 'customer research', 'consumer research', 'industry research', 'go-to-market', 'marketing strategy', 'marketing skills', 'pricing', 'survey', 'questionnaire', 'questionnaire design', 'focus group', 'persona', 'customer interview', 'market sizing', 'tam', 'sam', 'som', 'swot', 'porter five forces', 'storm', 'gpt-researcher', 'deep research', 'deep-research', 'deepresearch', 'marketing', '竞品广告', '市场调研报告'],
  'prompt-optimization': ['提示优化', '提示词优化', '优化提示词', 'prompt optimizer', 'prompt-optimizer', 'prompt optimization', 'optimize prompt', 'prompt improve', '提示词测试', '提示词版本', '提示词对比', 'prompt testing', 'prompt evaluation', '提示工程', '提示词工程', '提示词管理', 'prompt management', 'prompt library', '提示词库', '提示词模板', 'prompt template', 'system prompt', 'a/b测试提示词', '提示词改写'],
  'knowledge-base': ['知识库', '本地知识库', '线上知识库', '个人知识库', '企业知识库', '团队知识库', '私有知识库', '第二大脑', '第二大脑应用', '知识管理', '知识工作空间', '知识编译', '知识提取', '知识图谱', '知识沉淀', '记忆库', '长期记忆', '笔记', '笔记软件', '记笔记', '双链笔记', '闪念笔记', '卡片盒', 'zettelkasten', 'wiki', '维基', '协作文档', '文档库', '资料库', '收藏', '书签', '阅读笔记', '读书笔记', 'book notes', 'knowledge base', 'knowledge-base', 'knowledge management', 'knowledge workspace', 'knowledge repository', 'knowledge graph', 'second brain', 'personal knowledge', 'pkm', 'note taking', 'note-taking', 'notes app', 'notebook', 'digital garden', 'obsidian', 'logseq', 'joplin', 'siyuan', '思源', 'trilium', 'foam', 'quartz', 'basic memory', 'obsidian-wiki', 'book-to-skill', 'wiki.js', 'docmost', 'outline', 'affine', 'appflowy', 'memos', 'bookstack', 'markdown notes', '个人 wiki', '团队 wiki', '本地优先', 'local-first', 'knowledge compiler', 'llm wiki', 'llm-wiki', '知识编译'],
  'rag-vector': ['向量数据库', '向量检索', '向量搜索', '向量库', '向量引擎', '向量索引', '嵌入', 'embedding', 'embeddings', 'faiss', 'pgvector', 'qdrant', 'milvus', 'weaviate', 'chroma', 'chromadb', '矢量检索', '混合检索', '语义检索', 'similarity search', 'vector database', 'vector search', 'vector store', 'ann search', 'rerank', '重排', 'rag', '检索增强', '知识检索', 'chunking', '分块', 'document ingestion', '文档入库'],
  'self-hosted': ['自托管', '自部署', '私有部署', '本地部署', 'self-hosted', 'selfhosted', 'self hosted', 'homelab', 'awesome selfhosted', 'awesome-selfhosted', '免费软件', '开源应用清单', '替代服务', '替代软件', 'self-host', '私有化部署', 'own your data', 'nas', 'docker compose', '内网知识库'],
  'robotics-ai': ['机器人', '机器人学', '具身智能', '具身', 'robot', 'robotics', 'embodied', 'vla', 'vision-language-action', '视觉语言动作', 'lerobot', 'openpi', 'rlinf', 'openvla', '模仿学习', 'imitation learning', '行为克隆', 'behavior cloning', '机器人强化学习', 'robot learning', 'robot rl', '策略学习', 'policy learning', '机器人基础模型', 'robot foundation model', 'robomimic', 'robosuite', 'maniskill', 'isaac', 'locomotion', '运动控制学习'],
  'kinematics-dynamics': ['运动学', '逆运动学', '正运动学', '动力学', '刚体动力学', '机器人动力学', '机器人运动学', '运动规划', '轨迹规划', '轨迹优化', '机械臂控制', '关节力矩', '雅可比', 'jacobian', 'kinematics', 'inverse kinematics', 'forward kinematics', 'dynamics', 'rigid body dynamics', 'pinocchio', 'robotics toolbox', 'robotics toolbox python', 'frax', 'dynibo', 'robocore', 'mujoco', 'mpc', 'model predictive control', 'moveit', 'moveit2', 'ros2', 'ros2_control', 'navigation2', 'nav2', 'mink', '机械臂', '机械手', '无人机', '飞控', 'px4', 'ardupilot', '感知', 'realsense', 'unitree_legged'],
  'robot-hardware': ['机器人结构设计', '机器人设计', '结构设计', '开源机器人', '开源硬件', '电子机器人', '人形机器人', '双足机器人', '四足机器人', '桌面机器人', '舵机', '关节模组', '谐波减速器', '机器人本体', 'robot hardware', 'robot design', 'open source robot', 'humanoid', 'biped', 'quadruped', 'robot leg', 'electronbot', 'miniloong', '青龙mini', 'mevita', 'skootr', 'asimov', 'stoch3', 'reachy', '硬件设计', '结构图纸', '3d打印机器人', '钣金焊接'],
  'materials-science': ['材料科学', '材料科学与工程', '材料科学工程', '材料物理', '材料化学', '材料信息学', '计算材料', '计算材料学', '材料模拟', '材料基因', '材料设计', 'materials science', 'materials engineering', 'materials modeling', 'materials simulation', 'computational materials', 'materials informatics', 'materials discovery', 'materials project', 'pymatgen', 'matminer', 'matbench', 'deepchem', 'chemprop', 'smol', 'fireworks', 'macc?', '晶体', '材料', 'crystal', 'perovskite', 'semiconductor', 'alloy', 'polymer', 'composite', 'biomaterial', 'nanomaterial', 'metamaterial', 'materials'],
  'polymer-composites': ['高分子', '高分子材料', '高分子材料与工程', '聚合物', '聚合物材料', '塑料', '橡胶', '纤维', '树脂', '高分子物理', '高分子化学', '复合材料', '复合材料与工程', '层合板', '层压板', '复合板', '纤维增强', '树脂基', '陶瓷基', '金属基', '夹层结构', 'polymer', 'polymers', 'polymeric', 'polymer physics', 'polymer simulation', 'polygnn', 'swiftpol', 'adscf', 'composites', 'composite materials', 'laminate', 'laminated composite', 'clpt', 'fsdt', 'fibre reinforced', 'fiber reinforced', 'resin', 'polyamide', 'epoxy', 'peek', 'plga', 'micromechanics', 'multiscale'],
  'quantum-chemistry': ['量子化学', '电子结构', '第一性原理', '从头算', '密度泛函', '密度泛函理论', 'dft', '量子计算化学', 'dft计算', 'vasp', 'ab initio', 'quantum chemistry', 'electronic structure', 'first principles', 'first-principles', 'density functional', 'pyscf', 'quantum espresso', 'qe', 'abinit', 'abinit', 'wannier', 'wannier90', 'gpaw', '波函数', '能带', '声子', 'phonon', 'band structure', 'dftb', 'cp2k', 'orca', 'mopac', 'psi4'],
  'machining': ['机械加工', '机加工', '切削加工', '切削', '铣削', '车削', '钻削', '磨削', '镗削', '锯切', '切削力', '切削热', '刀具', '铣刀', '刀轨', '刀路', '加工仿真', '振动铣削', '颤振', '稳定性叶图', '表面质量', '材料去除率', 'cnc', 'cam', 'machining', 'milling', 'turning', 'cutting force', 'toolpath', 'tool path', 'chatter', 'stability lobe', 'nc program', 'g-code', 'gcode', 'grbl', 'linuxcnc', 'cncjs', 'millplus', 'mastercam', 'powermill', 'vericut', '五轴', '后处理器', '数控'],
  'coding-agents': ['编码agent', '编码代理', '编程agent', '编程代理', '代码agent', '代码代理', '软件工程agent', 'coding agent', 'coding cli', 'code agent', 'opencode', 'claude code', 'codex', 'gptme', 'hermes agent', 'claw code', 'zhikuncode', 'pi coding', 'cody ai', 'sourcegraph cody', 'kiss sorcar', 'coding assistant', 'ai编程', '终端agent', 'ai程序员', '代码助手', '写代码agent'],
  'coding-skills': ['agent-skills', 'agent skills', 'engineering skills', 'engineering skills', 'coding skills', 'code skills', 'software engineering skills', 'superpowers', 'everything-claude-code', 'ecc', 'addyosmani', 'mattpocock', 'matt pocock', 'obra', '工程能力', '工程技能', '代码能力', '代码技能', '软件工程技能', '软件交付', 'spec driven', 'spec-driven', 'test driven', 'tdd', '代码评审', 'code review', 'code-simplify', '开发工作流', '研发流程', '工程效率', 'harness', 'skills framework', 'instincts', 'planning skills'],
  'video-model-apis': ['seedance', 'kling', '可灵', '通义万相', '万相', 'wan api', 'wan2', 'wan3', 'dashscope', 'minimax', '海螺', 'hailuo', 'vidu', 'sora', 'sora2', 'sora 2', 'veo', 'veo3', 'veo 3', 'runway', 'gen-3', 'gen3', 'luma', 'dream machine', 'ray-2', 'ray flash', 'pika', '视频模型api', '视频生成api', 'api sdk', '模型网关', '聚合api', 'mcp video', 'seedance2-skill'],
  'video-platform-automation': ['万兴剧厂', 'reelmate', '万兴', '百度一镜', '一镜', '短漫剧studio', '小云雀', 'pippit', '剪映', '剪映专业版', 'capcut', 'pyjianyingdraft', 'pycapcut', '草稿生成', '草稿编辑', 'draft_content', '剪映草稿', 'capcut api', '剪映自动化', '剪辑自动化', '自动导出', '时间线', 'jianying'],
  'photoshop-automation': ['photoshop', 'adobe photoshop', 'psd', 'psd-tools', 'photoshop-python-api', 'photoshop mcp', 'photoshop jsx', 'jsx', 'uxp', 'adobe uxp', 'ps自动化', 'ps脚本', 'photoshop自动化', 'photoshop脚本', '图层', '智能对象', '图像编辑', '海报修图', '批处理修图', 'com photoshop'],
  'self-evolution': ['自进化', '自我进化', '自更新', '自我更新', '自我迭代', '自迭代', '自我优化', 'self-evolution', 'self evolution', 'self-evolving', 'self evolving', 'self-improving', 'self-improvement', 'self-update', 'self update', 'self-iteration', 'skillopt', 'a-evolve', 'agentfactory', 'agent factory', 'gbase', 'quickagents', 'paperthin', 'weevolve', 'dsh-double', 'dsh-evolve', 'self-evolving-workflow', 'harness-self-evolution', 'self-iteration-forge'],
  wireless: ['5g', '5g nr', '6g', '无线', '无线通信', '移动通信', 'wireless', 'cellular', '蜂窝', 'sdr', 'software defined radio', '软件无线电', '软件定义无线电', 'sionna', 'open5gs', 'commkit', 'neoradium', 'tiny twin', 'tiny-twin', 'c-uav', 'uav', 'mimo', 'ofdm', 'antenna', '天线', 'channel model', '信道模型', '物理层', '基带', '通信仿真'],
  'network-simulation': ['网络仿真', 'network simulation', 'network simulator', 'tiny twin', 'digital twin', '数字孪生', 'open5gs', '5g core', '5gc', '核心网', 'sionna', 'ray tracing', '射线追踪', 'ns-3', 'o-ran'],
  'signal-processing': ['信号处理', 'signal processing', 'digital communications', '数字通信', '调制', 'modulation', '解调', 'demodulation', 'ofdm', 'mimo', '均衡', 'equalization', '同步', 'synchronization', 'sdr', 'commkit', '波形', '基带', '信道编码'],
  'workflow-optimization': ['工作流优化', 'workflow optimization', 'dag', '拓扑排序', 'topological sort', '并行执行', 'parallel execution', '难度感知', 'difficulty-aware', 'difficulty aware', 'daao', 'aflow', 'evoagentx', 'todoevolve', 'agentforge', 'octamind', 'flash-searcher', 'flash searcher', 'omninova', 'omnival', 'orchflows', 'rein-orchestrator', 'adaptive routing', '自适应路由', '模型路由', 'model routing', 'mcts', 'workflow search', '编排优化', 'orchestration optimization', 'dag parallel', 'agentforge-framework', 'agentforge-lite', 'meta planning', '元规划'],
}
// Highly task-specific categories should outrank broad generic classification
// when a request names the concrete engineering/creative discipline.
const SPECIFIC_CATEGORY = new Set(['workflow-optimization','self-evolution','wireless','network-simulation','signal-processing','multiphysics','cad','cae','patents','pcb','circuit-simulation','digital-eda','industrial-automation','image-editing','poster-render','ai-drama','video-generation','tts-voice','music-audio','post-production','market-research','prompt-optimization','knowledge-base','rag-vector','materials-science','polymer-composites','quantum-chemistry','machining','robotics-ai','kinematics-dynamics','robot-hardware','coding-agents','coding-skills','video-model-apis','video-platform-automation','photoshop-automation','crawler','web-search','web-download'])
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'for', 'with', 'to', 'of', 'in', 'on', 'from', 'into', 'using', 'use', 'need', 'needs', 'required', 'require', 'library', 'package', 'packages', 'skill', 'skills', 'code', 'source', 'open', 'free', 'github', 'plugin', 'plugins', 'tool', 'tools', 'python', 'javascript', 'node', 'js', 'dsh', 'api', 'sdk', 'based', 'support', 'supports', 'file', 'files', 'format', 'formats', 'processing', 'process', 'task', 'tasks', 'work', 'working', 'help', 'with', 'that', 'this', 'are', 'is', 'be', 'by', 'as', 'at', 'it', 'can', 'should', 'would', 'want', 'make'])

let cached = null
export function loadCatalog() {
  if (cached) return cached
  const raw = JSON.parse(fs.readFileSync(CATALOG_URL, 'utf8'))
  if (!Array.isArray(raw.entries)) throw new Error('内置能力目录格式无效')
  cached = raw
  return cached
}

export function catalogStats() {
  const raw = loadCatalog()
  const count = (fn) => raw.entries.filter(fn).length
  const byKind = {}
  const byMode = {}
  for (const e of raw.entries) {
    for (const k of e.kinds ?? []) byKind[k] = (byKind[k] ?? 0) + 1
    const mode = e.install?.mode ?? 'unknown'
    byMode[mode] = (byMode[mode] ?? 0) + 1
  }
  return {
    schema: raw.schema, version: raw.version, totalEntries: raw.entries.length,
    freeOpenSourceEntries: count(e => e.freeOpenSource === true), referenceOnly: count(e => !e.freeOpenSource),
    byKind, byMode, offline: true,
  }
}

export function tokenizeText(text) {
  const out = new Set()
  const str = String(text ?? '').toLowerCase().normalize('NFKC')
  for (const m of str.matchAll(/[a-z][a-z0-9_.+-]{1,}/g)) {
    const t = m[0].replace(/^[._+-]+|[._+-]+$/g, '')
    if (t.length >= 2 && !STOP.has(t)) out.add(t)
  }
  return [...out]
}

/** Infer broad task categories using bilingual domain keywords. */
export function inferCategories(text) {
  const low = String(text ?? '').toLowerCase().normalize('NFKC')
  if (!low.trim()) return []
  const scores = []
  for (const [cat, words] of Object.entries(CATALOG_CATEGORY_KEYWORDS)) {
    let score = 0
    const matched = []
    for (const word of words) {
      const w = word.toLowerCase()
      if (low.includes(w)) { score += w.length >= 6 ? 2 : 1; matched.push(w) }
    }
    if (score > 0) scores.push({ category: cat, score, matched: matched.slice(0, 6) })
  }
  scores.sort((a, b) => b.score - a.score || a.category.localeCompare(b.category))
  return scores
}

function entryText(e) {
  const install = e.install ?? {}
  return [e.id, e.name, e.repo, e.description, install.package, ...(e.categories ?? []), ...(e.tags ?? [])].join(' ').toLowerCase()
}

/**
 * Rank bundled catalog entries for a role's structured need plus optional
 * task context. Only recognized free/open-source entries with a compatible
 * kind are returned. No network calls here.
 */
export function searchCatalog(need, contextText = '', { limit = 5 } = {}) {
  const kind = need?.kind ?? 'code_package'
  const raw = loadCatalog()
  const queryText = [need?.need, need?.why, ...(need?.search_queries ?? []), contextText].filter(Boolean).join(' ')
  const queryOnly = [need?.need, need?.why, ...(need?.search_queries ?? [])].filter(Boolean).join(' ')
  const needCats = inferCategories(queryOnly)
  const ctxCats = inferCategories(contextText)
  const tokens = tokenizeText(queryOnly)
  const ctxTokens = tokenizeText(contextText)
  const scored = []
  const contextCats = inferCategories(contextText).map(c => c.category)
  const researchTask = contextCats.includes('web-search')
  const crawlTask = contextCats.includes('crawler')
  const downloadTask = contextCats.includes('web-download')
  for (const e of raw.entries) {
    const isReadonlyReference = kind === 'reference' && e.install?.mode === 'reference' && (e.kinds ?? []).includes('reference')
    if ((e.freeOpenSource !== true && !isReadonlyReference) || e.archived === true) continue
    if (!(e.kinds ?? []).includes(kind)) continue
    const hay = entryText(e)
    let score = 0
    const reasons = []
    const caveats = []
    const matchedCats = []
    // Type match is required for catalog entries (filtered above).
    score += 35
    reasons.push(`类型匹配：${kindLabel(kind)}`)
    for (const c of needCats.slice(0, 4)) {
      if (e.categories?.includes(c.category)) { score += SPECIFIC_CATEGORY.has(c.category) ? 30 : 14; matchedCats.push(c.category); reasons.push(`需求主题匹配：${CATALOG_CATEGORY_LABELS[c.category] ?? c.category}`) }
    }
    for (const c of ctxCats.slice(0, 4)) {
      if (e.categories?.includes(c.category)) { score += 6; if (!matchedCats.includes(c.category)) matchedCats.push(c.category); reasons.push(`任务上下文匹配：${CATALOG_CATEGORY_LABELS[c.category] ?? c.category}`) }
    }
    const primary = [e.id, e.name, e.repo, e.install?.package ?? '', ...(e.tags ?? [])].join(' ').toLowerCase()
    let primaryHits = 0, descHits = 0
    for (const t of tokens) {
      if (primary.includes(t)) primaryHits += t.length >= 4 ? 20 : 10
      else if (hay.includes(t)) descHits += t.length >= 4 ? 3 : 2
    }
    // Chinese phrases are not whitespace-tokenized; honor explicit bilingual tags.
    const lowQuery = queryOnly.toLowerCase()
    let phraseHits = 0
    for (const tag of e.tags ?? []) {
      if (/[^\x00-\x7f]/.test(tag) && tag.length >= 2 && lowQuery.includes(tag.toLowerCase())) phraseHits += 8
    }
    const entryName = String(e.name ?? '').toLowerCase()
    const nameBonus = tokens.some(t => t.length >= 4 && (entryName === t || entryName.startsWith(`${t}-`) || entryName.startsWith(`${t}_`))) ? 12 : 0
    // An explicitly named repository must outrank broad topical matches.
    const repoLower = String(e.repo ?? '').toLowerCase()
    const explicitRepoBonus = repoLower && lowQuery.includes(repoLower) ? 80 : (entryName && entryName.length >= 4 && lowQuery.includes(entryName) ? 30 : 0)
    const owner = repoLower.split('/')[0]
    const explicitOwnerBonus = owner.length >= 4 && lowQuery.includes(owner) ? 20 : 0
    const tokenHits = Math.min(50, primaryHits + Math.min(16, phraseHits)) + Math.min(12, descHits)
    let ctxHits = 0
    for (const t of ctxTokens) if (hay.includes(t)) ctxHits += 1
    score += Math.min(62, tokenHits) + Math.min(5, ctxHits) + nameBonus + explicitRepoBonus + explicitOwnerBonus
    if (tokenHits > 0) reasons.push(`检索词/名称/别名匹配 +${Math.min(62, tokenHits)}`)
    if (nameBonus > 0) reasons.push(`包名精确/前缀匹配 +${nameBonus}`)
    if (explicitRepoBonus > 0) reasons.push(`需求文本点名了该仓库/项目名 +${explicitRepoBonus}`)
    if (explicitOwnerBonus > 0) reasons.push(`需求文本点名了该仓库所有者 +${explicitOwnerBonus}`)
    if (matchedCats.length === 0 && tokenHits === 0 && ctxHits === 0) continue
    if (tokenHits === 0 && matchedCats.length === 0) continue
    const mode = e.install?.mode ?? 'manual'
    if (mode === 'python-wheel' || mode === 'npm-package') { score += 12; reasons.push(mode === 'python-wheel' ? '可从PyPI仅安装二进制wheel到任务隔离Python目录' : '可在任务隔离Node目录执行npm --ignore-scripts安装') }
    else if (mode === 'skill') { score += 10; reasons.push('可按固定提交安装SKILL.md到工作区 .dsh/skills') }
    else if (mode === 'dsh_plugin') { score += 12; reasons.push('DSH插件，可由原生pluginManager安装固定提交') }
    else if (mode === 'source') { score += 5; reasons.push('可下载固定提交源码到任务隔离vendor（不执行构建脚本）') }
    else if (mode === 'manual') { score += 1; reasons.push('需按官方文档手工安装（目录可提供链接与安装线索）') }
    else if (mode === 'reference') { score += 0; caveats.push('仅参考资料/目录或评测，不是可直接安装的运行库') }
    if (e.tier === 1) score += 12
    else if (e.tier === 2) score += 6
    else score += 2
    if (e.stars) score += Math.min(8, Math.log10(e.stars + 1) * 2)
    const webMatched = (researchTask && e.categories?.includes('web-search'))
      || (crawlTask && e.categories?.includes('crawler'))
      || (downloadTask && e.categories?.includes('web-download'))
    if (webMatched) {
      const webBoost = e.webPriority === true ? 30 : 18
      score += webBoost
      reasons.push(`调研/爬虫/网页下载任务优先加权 +${webBoost}${e.webPriority === true ? '（重点能力）' : ''}`)
    }
    reasons.push(`许可证：${e.license}（${e.licenseClass}）`)
    if (mode === 'manual') caveats.push('不会自动pip/npm/构建安装；批准后程序会提供官方来源与人工步骤')
    caveats.push('内置目录仅来自公开调研元数据；第三方代码/权重/模型服务未审计，仍需用户批准并在沙箱内验证')
    const cand = {
      id: `catalog:${e.id}`, source: 'bundled_catalog', sourceLabel: '内置免费能力目录', catalogId: e.id,
      name: e.repo, repo: e.repo.split('/').at(-1), owner: e.repo.split('/')[0], title: e.name, url: e.url,
      description: e.description ?? '', stars: e.stars ?? null, forks: null, license: e.license ?? null,
      updatedAt: e.lastPush ?? null, archived: e.archived === true, fork: false, defaultBranch: null,
      detectedKinds: e.kinds ?? [], categories: e.categories ?? [], tier: e.tier ?? 3,
      installMode: mode, installPackage: e.install?.package ?? null, installVersion: e.install?.version ?? null,
      installScope: e.install?.scope ?? null, installReason: e.install?.reason ?? null,
      skillPaths: e.install?.skillPaths ?? null, skillPack: e.install?.skillPack ?? null, maxSkills: e.install?.maxSkills ?? null,
      commit: e.install?.commit ?? null, downloadUrl: e.download_url ?? null, homepage: e.homepage ?? null, sourceRepo: e.install?.sourceRepo ?? e.repo,
      catalogMatch: { score: Math.round(score * 10) / 10, reasons, caveats, matchedCategories: matchedCats, matchedAt: '2026-12-27' },
    }
    scored.push(cand)
  }
  // Pure score order; evaluateCandidates performs final cross-source ranking.
  scored.sort((a, b) => b.catalogMatch.score - a.catalogMatch.score || (b.stars ?? -1) - (a.stars ?? -1) || a.id.localeCompare(b.id))
  return { status: 'ok', offline: true, matchedCategories: needCats.slice(0, 6).map(c => c.category), taskCategories: ctxCats.slice(0, 6).map(c => c.category), candidates: scored.slice(0, Math.max(1, Math.min(20, limit))) }
}

function kindLabel(kind) {
  return { code_package: '代码包', skill: '技能包（skill）', dsh_plugin: 'DSH 插件', model_api: '模型 API / 官方 SDK', reference: '参考资料/目录' }[kind] ?? kind
}

/** Task/profile text sent only through local matcher, never as a search query. */
export function taskTextFromState(state) {
  const m = state?.mission ?? {}
  const arr = [m.title, m.background, m.objective, ...(m.deliverables ?? []), ...(m.acceptance_criteria ?? []), ...(m.constraints ?? []), state?.charter?.objective, state?.charter?.scope].filter(Boolean)
  return arr.join(' ').slice(0, 8000)
}
