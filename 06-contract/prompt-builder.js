/**
 * prompt-builder.js
 *
 * kit 的统一入口。把 kit 的数据组装成 AI 能读的 prompt。
 *
 * 为什么要有这个文件：
 *   浏览器插件和 WorkBuddy 如果各自手拼 prompt，产出会不一致。
 *   把「怎么拼」收敛到这里，改 kit 就两边同时生效。
 *
 * 用法（Node）：
 *   const { buildPrompt } = require('./06-contract/prompt-builder.js');
 *   const r = buildPrompt({ kitRoot: __dirname, mode: 'blank', requirement: '...' });
 *
 * 用法（浏览器）：
 *   import { buildPrompt } from './contract/prompt-builder.js';
 *   const r = buildPrompt({ kit: await loadKit(), mode: 'pc-to-mobile', pageHtml: '...' });
 *
 * 依赖：无。Node 和浏览器都能跑。
 */

/* eslint-disable no-undef */

var KIT_VERSION = '0.2.0';

/* ==========================================================================
   环境判断
   ========================================================================== */

function isNode() {
  return typeof process !== 'undefined'
    && process.versions != null
    && process.versions.node != null;
}

/* ==========================================================================
   加载 kit
   ========================================================================== */

var REQUIRED_FILES = [
  '01-rules/RULES.md',
  '02-tokens/tokens.json',
  '03-components/classnames.json',
  '03-components/components.json',
  '05-gaps/GAPS.md'
];

var OPTIONAL_FILES = [
  '04-patterns/PATTERNS.md',
  '06-contract/PAGE-ANALYZER.md',
  '03-components/VUE-MAPPING.md',
  '03-components/icons/official-paths.json'
];

/**
 * 从文件系统读 kit（Node）
 * @param {string} root kit 根目录
 */
function loadKitFromDisk(root) {
  var fs = require('fs');
  var path = require('path');

  function read(rel) {
    var p = path.join(root, rel);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p, 'utf8');
  }
  function readJson(rel) {
    var t = read(rel);
    if (t === null) return null;
    try { return JSON.parse(t); } catch (e) {
      throw new Error('[kit] JSON 解析失败: ' + rel + ' — ' + e.message);
    }
  }

  // 必读文件缺失直接报错，避免静默降级
  var missing = REQUIRED_FILES.filter(function (f) { return read(f) === null; });
  if (missing.length) {
    throw new Error('[kit] 缺少必读文件：\n  ' + missing.join('\n  '));
  }

  return {
    version: KIT_VERSION,
    rules: read('01-rules/RULES.md'),
    tokens: readJson('02-tokens/tokens.json'),
    classnames: readJson('03-components/classnames.json'),
    components: readJson('03-components/components.json'),
    gaps: read('05-gaps/GAPS.md'),
    patterns: read('04-patterns/PATTERNS.md'),
    pageAnalyzer: read('06-contract/PAGE-ANALYZER.md'),
    vueMapping: read('03-components/VUE-MAPPING.md'),
    icons: readJson('03-components/icons/official-paths.json')
  };
}

/**
 * 校验传入的 kit 对象是否完整
 */
function validateKit(kit) {
  var missing = [];
  if (!kit.rules) missing.push('rules');
  if (!kit.tokens) missing.push('tokens');
  if (!kit.classnames) missing.push('classnames');
  if (!kit.components) missing.push('components');
  if (!kit.gaps) missing.push('gaps');
  if (missing.length) {
    throw new Error('[kit] kit 对象缺字段: ' + missing.join(', '));
  }
  if (!Array.isArray(kit.classnames.allClasses) || !kit.classnames.allClasses.length) {
    throw new Error('[kit] classnames.allClasses 为空，kit 数据可能损坏');
  }
  return true;
}

/* ==========================================================================
   数据压缩（prompt 空间有限，只放 AI 真正需要的）
   ========================================================================== */

/**
 * tokens 压缩：只保留语义色 + 字阶 + 圆角
 */
function compactTokens(tokens) {
  var out = { colors: {}, typography: {}, radius: {} };

  var semantic = tokens.semantic || {};
  Object.keys(semantic).forEach(function (group) {
    if (group.charAt(0) === '$') return;
    var g = semantic[group];
    if (typeof g !== 'object') return;
    Object.keys(g).forEach(function (k) {
      if (k.charAt(0) === '$') return;
      out.colors[k] = g[k];
    });
  });

  var scale = (tokens.typography && tokens.typography.scale) || {};
  Object.keys(scale).forEach(function (k) {
    var v = scale[k];
    out.typography[k] = {
      size: v['font-size'],
      lineHeight: v['line-height'],
      weight: v.weight
    };
  });

  var radius = tokens.radius || {};
  Object.keys(radius).forEach(function (k) {
    if (k.charAt(0) === '$') return;
    out.radius[k] = radius[k];
  });

  return out;
}

/**
 * 组件压缩：只保留组件名 + 变体维度 + 推荐用法
 *
 * 注意：完整变体维度很占空间（54 个组件约 26K 字符）。
 * 所以分两级：
 *   - 核心组件（常用）给完整 dims + recommended
 *   - 其余组件只给名字和 fits，需要细节时 AI 会问
 */
var CORE_COMPONENTS = [
  'Button 按钮', 'Input 输入框', 'Cell 单元格', 'Tag 标签', 'CheckTag 可选标签',
  'NavBar 导航栏 - H5', 'Textarea 多行文本框', 'Popup 弹出层', 'Dialog 对话框',
  'Toast 轻提示', 'Steps 步骤条', 'Tabs 选项卡', 'ActionSheet 动作面板',
  'Empty 空状态', 'Skeleton 骨架屏', 'Avatar 头像', 'Search 搜索框'
];

function compactComponents(components, level) {
  level = level || 'core';
  var out = {};
  var others = [];
  var sets = (components && components.sets) || {};

  Object.keys(sets).forEach(function (name) {
    var s = sets[name];
    var isCore = CORE_COMPONENTS.indexOf(name) >= 0;

    if (level === 'core' && !isCore) {
      // 非核心组件只收集名字，最后一行带过
      others.push(name);
      return;
    }

    var item = {};
    if (s.variants) item.variants = s.variants;
    if (s.dims) item.dims = s.dims;
    if (s.fits) item.fits = s.fits;
    if (s.notFor) item.notFor = s.notFor;
    if (s.recommended) item.recommended = s.recommended;
    if (s.notes) item.notes = s.notes;
    out[name] = item;
  });

  return { core: out, others: others };
}

/* ==========================================================================
   摘要提取（全文太长，只抽硬结论）
   ========================================================================== */

/**
 * 从 GAPS.md 抽出「已确认缺口」的标题 + 「容易误判」的对照表
 */
function extractGapsSummary(md) {
  if (!md) return '';
  var out = [];

  // 抓 ### GAP-xxx · 标题
  var gapRe = /^###\s+(GAP-\d+)\s*·\s*(.+)$/gm;
  var gaps = [];
  var m;
  while ((m = gapRe.exec(md)) !== null) {
    gaps.push(m[1] + ' · ' + m[2].trim());
  }
  if (gaps.length) {
    out.push('## 已确认缺口（这些不许自己实现，必须标 🚧）');
    gaps.forEach(function (g) { out.push('- ' + g); });
    out.push('');
  }

  // 抓「容易误判为缺口」那节的表格行
  var sectionMatch = md.match(/##[^\n]*容易误判[^\n]*\n([\s\S]*?)(?=\n##\s|$)/);
  if (sectionMatch) {
    var rows = sectionMatch[1].split('\n').filter(function (line) {
      return /^\|/.test(line) && !/^\|\s*[-:]+\s*\|/.test(line) && !/需求\s*\|/.test(line);
    });
    if (rows.length) {
      out.push('## 看着像缺口但能做（别标 🚧，照这个做）');
      rows.forEach(function (r) { out.push(r); });
      out.push('');
    }
  }

  return out.join('\n');
}

/**
 * 从 PATTERNS.md 抽出模式标题列表
 */
function extractPatternsSummary(md) {
  if (!md) return '';
  var out = [];
  var re = /^##\s+(P\d+)\s*·\s*(.+)$/gm;
  var m;
  while ((m = re.exec(md)) !== null) {
    out.push('- **' + m[1] + '** ' + m[2].trim());
  }
  return out.length ? out.join('\n') : '';
}

/**
 * 从 PAGE-ANALYZER.md 抽出核心转换规则
 *
 * 全文 9.8K 字符，但 AI 真正需要的是：
 *   - 第一原则（不是缩放）
 *   - 映射规则核心表
 *   - 表格转卡片的字段挑选法
 * 其余（表单分段、框架布局、弹窗）按需展开。
 */
function extractAnalyzerCore(md) {
  if (!md) return '';
  var out = [];

  // 第一原则
  var p1 = md.match(/##\s*第一原则[\s\S]*?(?=\n##\s)/);
  if (p1) out.push(p1[0].trim());

  out.push('');
  out.push('### 核心认知');
  out.push('不是把 PC 页面缩小，是按移动端习惯重新组织信息。');
  out.push('判断标准：手机一屏（约 600px 高）能不能看完整一条记录。看不全就是错了。');
  out.push('');

  // 映射规则核心表
  var map = md.match(/##\s*映射规则[^\n]*\n([\s\S]*?)(?=\n##\s)/);
  if (map) {
    out.push('### 映射规则');
    out.push(map[1].trim());
    out.push('');
  }

  // 表格转卡片
  var tbl = md.match(/##\s*表格转卡片[^\n]*\n([\s\S]*?)(?=\n##\s)/);
  if (tbl) {
    out.push('### 表格转卡片（最高频）');
    out.push(tbl[1].trim());
    out.push('');
  }

  // 自检清单
  var chk = md.match(/##\s*自检清单[^\n]*\n([\s\S]*?)$/);
  if (chk) {
    out.push('### 自检');
    out.push(chk[1].trim());
    out.push('');
  }

  out.push('（完整规则见 kit 的 06-contract/PAGE-ANALYZER.md：含表单分段、框架布局、弹窗转换、交互保留清单）');

  return out.join('\n');
}

/**
 * 从 VUE-MAPPING.md 抽出核心对照
 *
 * 策略：找「Figma 写法 → Vue 正确写法」这类表格，整表保留（含表头）。
 * 这类表才是 AI 最容易踩坑的地方。
 */
function extractVueMapping(md) {
  if (!md) return '';

  var out = [];
  var lines = md.split('\n');

  // 逐行扫描，找出「⚠️ 标记多」的表格块
  var i = 0;
  while (i < lines.length) {
    var line = lines[i].trim();

    // 遇到表头（下一行是分隔行）
    if (/^\|/.test(line) && i + 1 < lines.length && /^\|[\s\-:|]+\|$/.test(lines[i + 1].trim())) {
      var header = line;
      var sep = lines[i + 1].trim();
      var rows = [];
      var j = i + 2;
      var warnCount = 0;

      while (j < lines.length && /^\|/.test(lines[j].trim())) {
        var row = lines[j].trim();
        rows.push(row);
        if (/⚠️|不是|应为|不存在/.test(row)) warnCount++;
        j++;
      }

      // 只保留含警告的表格（这类是易错点）
      if (warnCount >= 2) {
        out.push(header);
        out.push(sep);
        rows.forEach(function (r) { out.push(r); });
        out.push('');
      }

      i = j;
      continue;
    }
    i++;
  }

  // 兜底：如果上面没抓到，给出最关键几条
  if (!out.length) {
    out.push('| Figma 写法 | Vue 正确写法 | 说明 |');
    out.push('|---|---|---|');
    out.push('| `theme=text` | `variant="text"` | Figma 把文字按钮放在 theme，Vue 放在 variant |');
    out.push('| `variant=ghost` | `:ghost="true"` | ghost 是独立布尔 prop |');
    out.push('| `size=extraSmall` | `size="extra-small"` | 驼峰 → 连字符 |');
    out.push('| `disable` | `disabled` | 少一个 d 就失效 |');
    out.push('| `variant=lightOutline` | `variant="light-outline"` | 驼峰 → 连字符 |');
    out.push('');
  }

  return out.join('\n');
}

/* ==========================================================================
   system prompt
   ========================================================================== */

/**
 * 组装 system prompt（全局约束，每次对话只发一次）
 */
function buildSystemPrompt(kit, options) {
  options = options || {};
  var parts = [];

  parts.push('# 角色');
  parts.push('你是 TDesign 移动端页面的实现者。你只能使用提供的组件库和设计变量，不许自己发明。');
  parts.push('');

  parts.push('# 硬约束（来自 kit 的 01-rules/RULES.md）');
  parts.push('');
  parts.push(kit.rules);
  parts.push('');

  var t = compactTokens(kit.tokens);
  parts.push('# 设计变量（唯一合法来源）');
  parts.push('');
  parts.push('## 颜色（只能从这里取，写成 var(--td-xxx)）');
  parts.push('```json');
  parts.push(JSON.stringify(t.colors, null, 2));
  parts.push('```');
  parts.push('');
  parts.push('## 字阶（字号和行高必须成对使用）');
  parts.push('```json');
  parts.push(JSON.stringify(t.typography, null, 2));
  parts.push('```');
  parts.push('');
  parts.push('## 圆角');
  parts.push('```json');
  parts.push(JSON.stringify(t.radius, null, 2));
  parts.push('```');
  parts.push('');

  parts.push('# 组件清单');
  parts.push('');
  var classes = kit.classnames.allClasses;
  var baseClasses = classes.filter(function (c) { return c.indexOf('__') < 0 && c.indexOf('--') < 0; });
  var modClasses = classes.filter(function (c) { return c.indexOf('--') >= 0; });
  var elemClasses = classes.filter(function (c) { return c.indexOf('__') >= 0; });

  parts.push('## 可用的基础类（共 ' + baseClasses.length + ' 个）');
  parts.push('');
  parts.push('```');
  parts.push(baseClasses.join('\n'));
  parts.push('```');
  parts.push('');

  // 修饰符和元素类按组件分组展示（比平铺更省空间也更好查）
  parts.push('## 修饰符与元素类（按基础类分组）');
  parts.push('');
  var grouped = {};
  baseClasses.forEach(function (b) {
    var mods = modClasses.filter(function (c) { return c.indexOf(b + '--') === 0; });
    var elems = elemClasses.filter(function (c) { return c.indexOf(b + '__') === 0; });
    if (!mods.length && !elems.length) return;
    var line = '**' + b + '**';
    if (mods.length) line += '\n  修饰：' + mods.map(function (c) { return c.slice(b.length); }).join(' ');
    if (elems.length) line += '\n  元素：' + elems.map(function (c) { return c.slice(b.length); }).join(' ');
    grouped[b] = line;
  });
  Object.keys(grouped).forEach(function (b) { parts.push(grouped[b]); });
  parts.push('');
  parts.push('以上是全部 ' + classes.length + ' 个可用类名。不在列表里的一律不许用。');
  parts.push('');

  var comps = compactComponents(kit.components);
  parts.push('## 核心组件变体（做页面主要用这些）');
  parts.push('```json');
  parts.push(JSON.stringify(comps.core, null, 2));
  parts.push('```');
  parts.push('');
  if (comps.others.length) {
    parts.push('## 其他可用组件（需要时按名查 components.json）');
    parts.push(comps.others.join('、'));
    parts.push('');
  }

  parts.push('# 缺口与易错点（来自 kit 的 05-gaps/GAPS.md）');
  parts.push('');
  parts.push(extractGapsSummary(kit.gaps));
  parts.push('');
  parts.push('完整清单见 kit 的 05-gaps/GAPS.md。');
  parts.push('');

  if (kit.patterns && options.includePatterns !== false) {
    parts.push('# 页面模式速查');
    parts.push('');
    parts.push(extractPatternsSummary(kit.patterns));
    parts.push('');
    parts.push('完整写法见 kit 的 04-patterns/PATTERNS.md。');
    parts.push('');
  }

  parts.push('# 输出要求');
  parts.push('');
  parts.push('1. 颜色、字号、圆角全部用 CSS 变量，禁止硬编码色值');
  parts.push('2. 组件用上面的 t-* 类名，禁止 div 手搓');
  parts.push('3. 图标用 official-paths.json 里的 path，禁止自己画');
  parts.push('4. 遇到缺口标 🚧 并在末尾单独列出');
  parts.push('5. 单文件 HTML，不引外部资源，双击能打开');

  return parts.join('\n');
}

/* ==========================================================================
   user prompt
   ========================================================================== */

/**
 * 组装 user prompt（本次任务）
 */
function buildUserPrompt(kit, options) {
  options = options || {};
  var parts = [];

  if (options.mode === 'pc-to-mobile') {
    parts.push('# 任务');
    parts.push('把下面这个 PC 页面改造成移动端（375px 宽）。');
    parts.push('注意：不是把 PC 页面缩小，是按移动端的交互习惯重新组织。');
    parts.push('');

    if (kit.pageAnalyzer) {
      parts.push('# 转换规则（必须遵守）');
      parts.push('');
      parts.push(options.fullAnalyzer ? kit.pageAnalyzer : extractAnalyzerCore(kit.pageAnalyzer));
      parts.push('');
    }

    parts.push('# 源页面');
    if (options.pageMeta) {
      if (options.pageMeta.title) parts.push('- 标题：' + options.pageMeta.title);
      if (options.pageMeta.url) parts.push('- 地址：' + options.pageMeta.url);
    }
    parts.push('');
    parts.push('## 页面结构');
    parts.push('```html');
    parts.push(truncateHtml(options.pageHtml || '', options.maxHtmlChars || 24000));
    parts.push('```');
    parts.push('');
  } else {
    parts.push('# 任务');
    parts.push('根据下面的需求做一个移动端页面（375px 宽）。');
    parts.push('');
    if (options.requirement) {
      parts.push('# 需求');
      parts.push(options.requirement);
      parts.push('');
    }
  }

  if (options.requirement && options.mode === 'pc-to-mobile') {
    parts.push('# 额外要求');
    parts.push(options.requirement);
    parts.push('');
  }

  parts.push('# 产出');
  var output = options.output || ['html'];

  if (output.indexOf('html') >= 0) {
    parts.push('');
    parts.push('## 1. HTML 原型');
    parts.push('单个 ```html 代码块，完整可运行，不依赖 CDN，双击能打开。');
  }

  if (output.indexOf('vue') >= 0) {
    parts.push('');
    parts.push('## 2. Vue 代码');
    parts.push('一个完整的 `.vue` 单文件组件，用 ```vue 包起来。要求：');
    parts.push('');
    parts.push('- 用 `<script setup>` + `ts`（如果需求里提到用 JS 则去掉 ts）');
    parts.push('- 引入 `tdesign-mobile-vue` 的组件，不要写原生 `t-*` 类名');
    parts.push('- **prop 必须查下面的对照表**，Figma 变体名和 Vue prop 是两套');
    parts.push('- `<style scoped>` 里只能用 `var(--td-*)` 变量');
    parts.push('- 数据用 `ref` / `reactive` 定义，接口留 TODO 注释');
    parts.push('- 事件用 `emit` 定义，不要直接调父级方法');
    parts.push('');

    if (kit.vueMapping) {
      parts.push('### Figma 变体名 → Vue prop 对照（必须遵守）');
      parts.push('');
      parts.push(extractVueMapping(kit.vueMapping));
      parts.push('');
      parts.push('完整对照见 kit 的 03-components/VUE-MAPPING.md。');
    }
  }

  if (output.indexOf('uirequest') >= 0 || output.length === 1) {
    parts.push('');
    parts.push('## ' + (output.indexOf('vue') >= 0 ? '3' : '2') + '. UI-REQUEST.md');
    parts.push('用 ```markdown 包起来，没缺口也要写「无」。');
  }

  parts.push('');
  parts.push('# 输出格式要求');
  parts.push('');
  parts.push('每个产出单独一个代码块，顺序如上。代码块外只写简短说明，不要重复贴代码。');

  parts.push('');
  parts.push('# 清单');
  parts.push('产出后，在回复末尾列出：');
  parts.push('- 用了哪些组件（组件名 + 变体）');
  parts.push('- 有几个缺口（按 🔴 阻塞 / 🟡 降级 / 🟢 建议 分级）');
  parts.push('- 有哪些地方是你自己判断的（提示人工复核）');

  return parts.join('\n');
}

/**
 * 截断过长的 HTML，保留结构
 */
function truncateHtml(html, max) {
  if (html.length <= max) return html;
  var head = html.slice(0, max * 0.7);
  var tail = html.slice(-max * 0.25);
  return head
    + '\n\n<!-- ...已截断 ' + (html.length - head.length - tail.length) + ' 字符... -->\n\n'
    + tail;
}

/* ==========================================================================
   主入口
   ========================================================================== */

/**
 * 组装完整 prompt
 *
 * @param {Object} opts
 * @param {string} [opts.kitRoot]     kit 根目录（Node 环境用）
 * @param {Object} [opts.kit]         已加载的 kit 对象（浏览器环境用）
 * @param {string} [opts.mode]        'blank' | 'pc-to-mobile'，默认 'blank'
 * @param {string} [opts.requirement] 需求描述
 * @param {string} [opts.pageHtml]    PC 页面 HTML（pc-to-mobile 必填）
 * @param {Object} [opts.pageMeta]    页面元信息 { title, url }
 * @param {Array}  [opts.output]      产出类型 ['html','vue','uirequest']
 * @param {number} [opts.maxHtmlChars] HTML 截断上限，默认 24000
 * @param {boolean}[opts.includePatterns] 是否包含 PATTERNS.md，默认 true
 * @returns {{system: string, user: string, meta: Object}}
 */
function buildPrompt(opts) {
  opts = opts || {};

  var kit = opts.kit;
  if (!kit) {
    if (!opts.kitRoot) {
      throw new Error('[kit] 需要传入 kitRoot（Node）或 kit（浏览器）');
    }
    if (!isNode()) {
      throw new Error('[kit] 浏览器环境不能读文件系统，请先加载 kit 对象再传入');
    }
    kit = loadKitFromDisk(opts.kitRoot);
  }
  validateKit(kit);

  var mode = opts.mode || 'blank';
  if (mode === 'pc-to-mobile' && !opts.pageHtml) {
    throw new Error('[kit] mode=pc-to-mobile 时必须提供 pageHtml');
  }

  var system = buildSystemPrompt(kit, opts);
  var user = buildUserPrompt(kit, opts);

  return {
    system: system,
    user: user,
    meta: {
      kitVersion: KIT_VERSION,
      mode: mode,
      systemChars: system.length,
      userChars: user.length,
      totalChars: system.length + user.length,
      estimatedTokens: Math.ceil((system.length + user.length) / 2.2),
      tokenCount: Object.keys(compactTokens(kit.tokens).colors).length,
      classCount: kit.classnames.allClasses.length,
      componentCount: Object.keys((kit.components && kit.components.sets) || {}).length,
      htmlChars: opts.pageHtml ? opts.pageHtml.length : 0,
      htmlTruncated: opts.pageHtml ? opts.pageHtml.length > (opts.maxHtmlChars || 24000) : false
    }
  };
}

/* ==========================================================================
   结果整理
   ========================================================================== */

/**
 * 从 AI 的回复里抽出 HTML / Vue / UI-REQUEST
 *
 * @param {string} text AI 回复全文
 * @returns {{html: string|null, vue: string|null, uirequest: string|null, summary: string}}
 */
function analyzeResult(text) {
  if (!text || typeof text !== 'string') {
    return { html: null, vue: null, uirequest: null, summary: '' };
  }

  var html = null;
  var vue = null;
  var uirequest = null;

  // 抓 ```html ... ``` 代码块，取最长的一个
  var htmlBlocks = [];
  var re = /```html\s*\n([\s\S]*?)```/g;
  var m;
  while ((m = re.exec(text)) !== null) {
    htmlBlocks.push(m[1]);
  }
  if (htmlBlocks.length) {
    html = htmlBlocks.reduce(function (a, b) { return a.length > b.length ? a : b; });
    // 补全 DOCTYPE（AI 经常省略）
    if (!/^\s*<!DOCTYPE/i.test(html)) {
      html = '<!DOCTYPE html>\n' + html;
    }
  }

  // 抓 Vue 单文件组件
  // AI 可能用 ```vue 或 ```html 或 ```js 标记，判断依据是内容里有 <template>
  var vueBlocks = [];
  var vueRe = /```(?:vue|html|js|javascript|typescript)\s*\n([\s\S]*?)```/g;
  var vm;
  while ((vm = vueRe.exec(text)) !== null) {
    var block = vm[1];
    if (/<template[\s>]/.test(block) && /<script[\s>]/.test(block)) {
      vueBlocks.push(block);
    }
  }
  if (vueBlocks.length) {
    vue = vueBlocks.reduce(function (a, b) { return a.length > b.length ? a : b; });
  }

  // 抓 UI-REQUEST 的 markdown 块
  var reqMatch = text.match(/```markdown\s*\n(#\s*UI[\s\S]*?)```/);
  if (reqMatch) uirequest = reqMatch[1];

  // 摘要：去掉代码块后的前 500 字
  var summary = text.replace(/```[\s\S]*?```/g, '').trim().slice(0, 500);

  return { html: html, vue: vue, uirequest: uirequest, summary: summary };
}

/* ==========================================================================
   导出
   ==========================================================================
   兼容三种环境：
     1. Node CommonJS —— WorkBuddy / CLI 用 require()
     2. 浏览器 <script> —— popup 页面用 window.KitPromptBuilder
     3. ESM —— background.js 通过 prompt-builder.mjs 包装层引入
   ========================================================================== */

var api = {
  KIT_VERSION: KIT_VERSION,
  buildPrompt: buildPrompt,
  buildSystemPrompt: buildSystemPrompt,
  buildUserPrompt: buildUserPrompt,
  analyzeResult: analyzeResult,
  loadKitFromDisk: loadKitFromDisk,
  validateKit: validateKit,
  extractAnalyzerCore: extractAnalyzerCore
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof globalThis !== 'undefined') {
  globalThis.KitPromptBuilder = api;
}
