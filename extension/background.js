/**
 * background.js —— Service Worker
 *
 * 职责：
 *   1. 加载 kit 数据（从 extension/kit/ 目录）
 *   2. 调 prompt-builder 拼 prompt
 *   3. 调 AI API（支持 OpenAI 兼容接口）
 *   4. 把结果回传 popup
 *
 * 关键设计：这里没有任何设计逻辑。
 *   颜色、组件、规则全部来自 kit。改 kit 就改行为。
 */

import { buildPrompt, analyzeResult, validateKit } from './contract/prompt-builder.mjs';

/* ==========================================================================
   kit 加载
   ========================================================================== */

let kitCache = null;

/**
 * 从扩展包内读 kit 文件
 * 目录约定：extension/kit/ 是 kit 的镜像（构建时复制或软链接）
 */
async function loadKit() {
  if (kitCache) return kitCache;

  const base = chrome.runtime.getURL('kit/');

  async function readText(rel) {
    const res = await fetch(base + rel);
    if (!res.ok) {
      throw new Error('kit 文件缺失：' + rel + '（HTTP ' + res.status + '）');
    }
    return res.text();
  }

  async function readJson(rel) {
    const txt = await readText(rel);
    try {
      return JSON.parse(txt);
    } catch (e) {
      throw new Error('kit JSON 解析失败：' + rel);
    }
  }

  const kit = {
    rules:        await readText('01-rules/RULES.md'),
    tokens:       await readJson('02-tokens/tokens.json'),
    classnames:   await readJson('03-components/classnames.json'),
    components:   await readJson('03-components/components.json'),
    gaps:         await readText('05-gaps/GAPS.md'),
    patterns:     await readText('04-patterns/PATTERNS.md'),
    pageAnalyzer: await readText('06-contract/PAGE-ANALYZER.md'),
    icons:        await readJson('03-components/icons/official-paths.json')
  };

  validateKit(kit);
  kitCache = kit;
  return kit;
}

/* ==========================================================================
   配置
   ========================================================================== */

async function getConfig() {
  const cfg = await chrome.storage.local.get([
    'apiBase', 'apiKey', 'model'
  ]);
  return {
    apiBase: cfg.apiBase || 'https://api.openai.com/v1',
    apiKey: cfg.apiKey || '',
    model: cfg.model || 'gpt-4o'
  };
}

/* ==========================================================================
   提取页面
   ========================================================================== */

async function extractPage(tabId) {
  // 先 ping，确认 content script 在
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { action: 'ping' });
    if (!pong || !pong.injected) throw new Error('not injected');
  } catch (e) {
    // 动态注入（有些页面打开时 content script 没跑起来）
    await chrome.scripting.executeScript({
      target: { tabId: tabId, allFrames: false },
      files: ['content.js']
    });
    await new Promise(function (r) { setTimeout(r, 300); });
  }

  const res = await chrome.tabs.sendMessage(tabId, { action: 'analyzePage' });
  if (!res || !res.ok) {
    throw new Error('页面提取失败：' + (res && res.error ? res.error : '未知'));
  }
  return res.data;
}

/* ==========================================================================
   截图
   ========================================================================== */

/**
 * 截当前可见区域，返回 dataURL
 *
 * 为什么需要截图：
 *   DOM 能告诉 AI「有几个字段」，但告诉不了「这些元素怎么排布的」。
 *   截图能补充视觉信息：表头在哪、按钮什么颜色、信息密度如何。
 *   两者结合，AI 判断「哪些字段该进卡片」会准得多。
 */
async function captureScreenshot(tabId, windowId) {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: 'jpeg',
      quality: 75
    });
    return dataUrl;
  } catch (e) {
    console.warn('[tdkit] 截图失败:', e.message);
    return null;
  }
}

/**
 * 压缩截图（避免 base64 过大撑爆 token）
 *
 * 策略：在 offscreen Canvas 里缩放 + 转 jpeg
 * 但 Service Worker 里没有 DOM，所以用 OffscreenCanvas
 */
async function compressScreenshot(dataUrl, maxWidth) {
  maxWidth = maxWidth || 1024;

  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);

    if (bitmap.width <= maxWidth) {
      return dataUrl; // 已经够小
    }

    const scale = maxWidth / bitmap.width;
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);

    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.75 });
    return await blobToDataUrl(outBlob);
  } catch (e) {
    console.warn('[tdkit] 截图压缩失败，用原图:', e.message);
    return dataUrl;
  }
}

function blobToDataUrl(blob) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onload = function () { resolve(reader.result); };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/* ==========================================================================
   调 AI
   ========================================================================== */

/**
 * 调用 OpenAI 兼容接口
 *
 * 兼容：OpenAI / DeepSeek / 通义 / Moonshot / 本地 Ollama 等
 */
async function callAI(config, systemPrompt, userPrompt, onProgress, imageDataUrl, task) {
  const url = config.apiBase.replace(/\/+$/, '') + '/chat/completions';

  // 有截图 → 用多模态格式（content 变数组）
  let userContent;
  if (imageDataUrl) {
    userContent = [
      { type: 'text', text: userPrompt },
      { type: 'image_url', image_url: { url: imageDataUrl } }
    ];
  } else {
    userContent = userPrompt;
  }

  const body = {
    model: config.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent }
    ],
    temperature: 0.3,
    stream: true
  };

  // 挂一个 AbortController，让 cancelTask 能随时掐断
  const ctrl = new AbortController();
  if (task) task.abort = ctrl;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + config.apiKey
    },
    body: JSON.stringify(body),
    signal: ctrl.signal
  }).catch(function (e) {
    if (e.name === 'AbortError') {
      const err = new Error('已停止');
      err.cancelled = true;
      throw err;
    }
    throw e;
  });

  if (!res.ok) {
    let detail = '';
    try {
      const err = await res.json();
      detail = (err.error && err.error.message) || JSON.stringify(err).slice(0, 300);
    } catch (e) {
      detail = await res.text().catch(function () { return ''; });
    }

    // 模型不支持图片时给出人话提示
    if (imageDataUrl && /image|vision|multimodal|content.*type/i.test(detail)) {
      detail += '\n\n👉 当前模型可能不支持图片输入。请在设置里换成支持视觉的模型（gpt-4o / qwen-vl-max / gemini-2.0-flash 等），或取消「截取当前页面」。';
    }

    throw new Error('API 请求失败（HTTP ' + res.status + '）：' + detail);
  }

  // 流式读取
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let expectedTotal = 0;   // 服务商如果给了 usage 或 max_tokens，用来估总长

  while (true) {
    // 每轮都检查是否被停止
    if (task && task.cancelled) {
      try { reader.cancel(); } catch (e) { /* 忽略 */ }
      const err = new Error('已停止');
      err.cancelled = true;
      throw err;
    }

    let chunk;
    try {
      chunk = await reader.read();
    } catch (e) {
      if (e.name === 'AbortError' || (task && task.cancelled)) {
        const err = new Error('已停止');
        err.cancelled = true;
        throw err;
      }
      throw e;
    }

    if (chunk.done) break;

    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed === 'data: [DONE]') continue;
      if (!trimmed.startsWith('data: ')) continue;

      try {
        const json = JSON.parse(trimmed.slice(6));

        // 有些服务商在最后一个 chunk 给 usage，可以反推总量
        if (json.usage && json.usage.completion_tokens) {
          expectedTotal = json.usage.completion_tokens * 3.2;  // token → 字符粗估
        }

        const delta = json.choices && json.choices[0] && json.choices[0].delta;
        if (delta && delta.content) {
          fullText += delta.content;
          if (onProgress) onProgress(fullText.length, expectedTotal);
        }
      } catch (e) {
        // 跳过解析失败的行
      }
    }
  }

  return fullText;
}

/* ==========================================================================
   状态持久化
   ==========================================================================
   popup 一关，它的 JS 内存就没了。
   但任务可能还在跑，结果也还有用。
   所以把状态存到 storage.session（关浏览器才清）。
   ========================================================================== */

const STATE_KEY = 'panelState';

/**
 * 读面板状态
 */
async function loadPanelState() {
  try {
    var r = await chrome.storage.session.get(STATE_KEY);
    return r[STATE_KEY] || null;
  } catch (e) {
    return null;
  }
}

/**
 * 写面板状态（合并）
 */
async function patchPanelState(patch) {
  try {
    var cur = await loadPanelState() || {};
    var obj = {};
    obj[STATE_KEY] = Object.assign({}, cur, patch, { updatedAt: Date.now() });
    await chrome.storage.session.set(obj);
    return obj[STATE_KEY];
  } catch (e) {
    console.warn('[tdkit] 状态保存失败:', e.message);
    return null;
  }
}

async function clearPanelState() {
  try {
    await chrome.storage.session.remove(STATE_KEY);
  } catch (e) { /* 忽略 */ }
}

/* ==========================================================================
   任务控制（支持中途停止）
   ========================================================================== */

const runningTasks = new Map();
let taskSeq = 0;

/**
 * 生成开始前的活动标签页
 *
 * 截图需要把源页面切到前台，
 * 截完要切回用户原来在看的页（通常是对比视图）。
 */
let lastActiveTabId = null;

// 监听标签页切换，持续记录
try {
  chrome.tabs.onActivated.addListener(function (info) {
    lastActiveTabId = info.tabId;
  });
} catch (e) { /* 忽略 */ }

function newTaskId() {
  taskSeq += 1;
  return 'task-' + Date.now() + '-' + taskSeq;
}

/**
 * 发送进度给 popup
 *
 * @param {string} taskId
 * @param {string} phase   阶段 key
 * @param {number} percent 全局百分比 0-100
 * @param {string} detail  细节文案
 */
function emitProgress(taskId, phase, percent, detail) {
  var payload = {
    phase: phase,
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    detail: detail || '',
    at: Date.now()
  };

  // 1. 发给 popup（如果开着）
  chrome.runtime.sendMessage(Object.assign({ type: 'progress', taskId: taskId }, payload))
    .catch(function () { /* popup 已关，忽略 */ });

  // 2. 存起来（popup 重开时能恢复）
  patchPanelState({
    status: phase === 'done' ? 'done' : 'running',
    taskId: taskId,
    progress: payload
  });
}

/**
 * 阶段权重
 *
 * 按实际耗时估：AI 生成占大头（65%），因为那是最慢的一步。
 * start 是累积起点，weight 是这一步占多少。
 */
const PHASES = {
  prepare:    { label: '准备中',        start: 0,  weight: 3 },
  extract:    { label: '提取页面结构',  start: 3,  weight: 7 },
  screenshot: { label: '处理截图',      start: 10, weight: 5 },
  prompt:     { label: '组装提示词',    start: 15, weight: 3 },
  request:    { label: '连接 AI',       start: 18, weight: 5 },
  generate:   { label: 'AI 生成中',     start: 23, weight: 65 },
  parse:      { label: '解析结果',      start: 88, weight: 2 },
  done:       { label: '完成',          start: 100, weight: 0 }
};

/**
 * 阶段内部进度 → 全局百分比
 * @param {string} phase
 * @param {number} inner 0-1
 */
function phasePercent(phase, inner) {
  var p = PHASES[phase];
  if (!p) return 0;
  var clamped = Math.max(0, Math.min(1, inner || 0));
  return Math.round(p.start + p.weight * clamped);
}

/* ==========================================================================
   主流程
   ========================================================================== */

async function generate(tabId, options) {
  const task = { id: newTaskId(), cancelled: false, abort: null };
  runningTasks.set(task.id, task);

  // 开始前先记下任务（万一 popup 中途关掉，重开能看到「还在跑」）
  await patchPanelState({
    status: 'running',
    taskId: task.id,
    tabId: tabId,
    startedAt: Date.now(),
    result: null,
    error: null,
    progress: { phase: 'prepare', percent: 0, detail: '准备中', at: Date.now() }
  });

  try {
    const res = await runGenerate(task, tabId, options);

    // 结果落盘 —— 这是关键：popup 关了也能拿回来
    await patchPanelState({
      status: 'done',
      result: res,
      error: null
    });

    // 广播一次，让可能开着的新 popup 立刻显示
    chrome.runtime.sendMessage({ type: 'generateDone', taskId: task.id }).catch(function () {});

    return res;
  } catch (e) {
    const cancelled = !!e.cancelled;
    await patchPanelState({
      status: cancelled ? 'cancelled' : 'error',
      error: cancelled ? '已停止' : e.message,
      result: null
    });

    chrome.runtime.sendMessage({
      type: 'generateFailed',
      taskId: task.id,
      cancelled: cancelled,
      error: e.message
    }).catch(function () {});

    throw e;
  } finally {
    runningTasks.delete(task.id);
  }
}

async function runGenerate(task, tabId, options) {
  const taskId = task.id;

  function checkCancel() {
    if (task.cancelled) {
      const err = new Error('已停止');
      err.cancelled = true;
      throw err;
    }
  }

  emitProgress(taskId, 'prepare', phasePercent('prepare', 0.2), '检查配置');
  checkCancel();

  const config = await getConfig();
  if (!config.apiKey) {
    throw new Error('尚未配置 API Key。点右上角「设置」填入。');
  }

  emitProgress(taskId, 'prepare', phasePercent('prepare', 1), '加载 kit');
  const kit = await loadKit();
  checkCancel();

  // 1. 提取页面
  emitProgress(taskId, 'extract', phasePercent('extract', 0.15), '读取 DOM');
  const page = await extractPage(tabId);
  checkCancel();

  var typeLabel = page.pageType === 'table-list' ? '识别到数据表格页'
    : page.pageType === 'form' ? '识别到表单页'
    : page.pageType === 'list' ? '识别到列表页'
    : page.pageType === 'dashboard' ? '识别到数据看板'
    : '结构已提取';

  var extractDetail = typeLabel;
  if (page.tables && page.tables.length) extractDetail += ' · ' + page.tables.length + ' 个表格';
  if (page.forms && page.forms.length) extractDetail += ' · ' + page.forms.length + ' 个字段';

  emitProgress(taskId, 'extract', phasePercent('extract', 1), extractDetail);

  // 2. 视觉参考（可选）
  let screenshot = null;
  if (options.useScreenshot) {
    if (options.manualScreenshot) {
      emitProgress(taskId, 'screenshot', phasePercent('screenshot', 0.2), '压缩上传的截图');
      screenshot = await compressScreenshot(options.manualScreenshot, 1024);
      emitProgress(taskId, 'screenshot', phasePercent('screenshot', 1), '截图已就绪');
    } else {
      emitProgress(taskId, 'screenshot', phasePercent('screenshot', 0.2), '切到源页面截取');
      try {
        const tab = await chrome.tabs.get(tabId);

        // 关键：captureVisibleTab 只能截「当前可见的标签页」。
        // 用户在对比视图里点生成时，前台是对比视图本身，
        // 不切过去就会把对比视图截下来（完全错）。
        var needActivate = !tab.active;
        if (needActivate) {
          await chrome.tabs.update(tabId, { active: true });
          // 等一帧，让页面真正渲染出来
          await new Promise(function (r) { setTimeout(r, 250); });
        }

        const raw = await captureScreenshot(tabId, tab.windowId);

        // 截完切回去，用户几乎不会察觉
        if (needActivate && lastActiveTabId && lastActiveTabId !== tabId) {
          try {
            await chrome.tabs.update(lastActiveTabId, { active: true });
          } catch (e) { /* 原标签可能已关闭，忽略 */ }
        }

        if (raw) {
          emitProgress(taskId, 'screenshot', phasePercent('screenshot', 0.7), '压缩图片');
          screenshot = await compressScreenshot(raw, 1024);
          emitProgress(taskId, 'screenshot', phasePercent('screenshot', 1), '截图已就绪');
        } else {
          emitProgress(taskId, 'screenshot', phasePercent('screenshot', 1), '截图失败，只用文本');
        }
      } catch (e) {
        console.warn('[tdkit] 自动截图失败:', e.message);
        emitProgress(taskId, 'screenshot', phasePercent('screenshot', 1), '截图失败：' + e.message);
      }
    }
    checkCancel();
  }

  // 3. 拼 prompt
  emitProgress(taskId, 'prompt', phasePercent('prompt', 0.3), '读取规范');
  const prompt = buildPrompt({
    kit: kit,
    mode: options.mode || 'pc-to-mobile',
    pageHtml: page.html,
    pageMeta: { title: page.title, url: page.url },
    requirement: options.requirement || '',
    output: options.output || ['html', 'uirequest']
  });
  emitProgress(
    taskId,
    'prompt',
    phasePercent('prompt', 1),
    '约 ' + prompt.meta.estimatedTokens.toLocaleString() + ' tokens'
  );
  checkCancel();

  // 4. 组装 user prompt
  let finalUser = '## 页面结构摘要（自动提取）\n\n' + page.summary + '\n\n---\n\n' + prompt.user;

  if (screenshot) {
    finalUser =
      '## 说明\n' +
      '我提供了两张信息源：\n' +
      '1. 下面第一张图是这个 PC 页面的截图（能看到实际排布）\n' +
      '2. 后面的文本是提取出的页面结构（能看到具体字段和数据）\n' +
      '两者结合判断哪些信息最重要。以文本里的字段为准，截图用来判断视觉层次。\n\n' +
      '---\n\n' +
      finalUser;
  }

  // 5. 调 AI
  emitProgress(taskId, 'request', phasePercent('request', 0.6), '发送请求到 ' + config.model);
  let lastReport = 0;
  let lastPercent = -1;

  const fullText = await callAI(
    config,
    prompt.system,
    finalUser,
    function (len, total) {
      const now = Date.now();
      if (now - lastReport < 400) return;
      lastReport = now;

      // 生成阶段内部进度：
      //   有总量用线性；没有就用对数曲线逼近，避免卡在低百分比很久
      //   上限 0.98 —— 留最后一点给「流结束」，别提前到 88% 抢解析阶段的位
      var inner;
      if (total && total > 0) {
        inner = Math.min(0.98, len / total);
      } else {
        inner = Math.min(0.98, Math.log10(1 + len / 120) / Math.log10(1 + 12000 / 120));
      }

      var pct = phasePercent('generate', inner);
      if (pct === lastPercent) return;
      lastPercent = pct;

      emitProgress(taskId, 'generate', pct, '已输出 ' + len.toLocaleString() + ' 字符');
    },
    screenshot,
    task
  );

  checkCancel();

  // 6. 解析
  emitProgress(taskId, 'parse', phasePercent('parse', 0.4), '提取代码块');
  const parsed = analyzeResult(fullText);
  emitProgress(taskId, 'parse', phasePercent('parse', 1));

  emitProgress(taskId, 'done', 100, '完成');

  return {
    ok: true,
    taskId: taskId,
    page: {
      title: page.title,
      url: page.url,
      type: page.pageType,
      summary: page.summary,
      iframes: page.iframes,
      hasScreenshot: !!screenshot
    },
    result: {
      html: parsed.html,
      vue: parsed.vue,
      uirequest: parsed.uirequest,
      summary: parsed.summary,
      raw: fullText,
      // 实际发给 AI 的 user 内容（用于界面核对）
      // 可能是几万字，只保留前 12000 字符给界面展示
      sentUserPrefix: finalUser.slice(0, 12000),
      sentUserLength: finalUser.length
    },
    meta: prompt.meta
  };
}

/**
 * 停止任务
 *
 * 两件事：
 *   1. 标记 cancelled —— 各阶段检查点会中止
 *   2. abort fetch —— 正在流的请求立即断开
 */
function cancelTask(taskId) {
  var task = runningTasks.get(taskId);
  if (!task) return { ok: false, error: '任务不存在或已完成' };

  task.cancelled = true;
  if (task.abort) {
    try { task.abort.abort(); } catch (e) { /* 忽略 */ }
  }

  return { ok: true };
}

/**
 * 查任务是否还在跑（popup 重开后恢复状态用）
 */
function taskStatus(taskId) {
  var task = runningTasks.get(taskId);
  if (!task) return { running: false };
  return { running: !task.cancelled, cancelled: task.cancelled };
}


/* ==========================================================================
   导出 kit 包
   ========================================================================== */

/**
 * 收集 kit 文件清单（供 popup 打包 zip）
 *
 * 只返回「规范」相关文件，不含插件代码本身。
 * 用户拿到后可以直接丢给 AI 用。
 */
const KIT_EXPORT_FILES = [
  '01-rules/RULES.md',
  '02-tokens/tokens.json',
  '02-tokens/tokens.css',
  '03-components/components.json',
  '03-components/classnames.json',
  '03-components/VUE-MAPPING.md',
  '03-components/ICONS.md',
  '03-components/icons/official-paths.json',
  '04-patterns/PATTERNS.md',
  '05-gaps/GAPS.md',
  '06-contract/INTERFACE.md',
  '06-contract/PAGE-ANALYZER.md',
  '06-contract/prompt-builder.js',
  'README.md',
  'PROMPT.md',
  '使用手册.md'
];

async function readKitFile(rel) {
  // prompt-builder 在 contract/ 下，其余在 kit/ 下
  var base = rel === '06-contract/prompt-builder.js' ? 'contract/' : 'kit/';
  var target = rel === '06-contract/prompt-builder.js' ? 'prompt-builder.js' : rel;

  try {
    const res = await fetch(chrome.runtime.getURL(base + target));
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    return null;
  }
}

/**
 * 打包 kit 本体
 *
 * @param {boolean} includePage 是否附带当前页面内容
 * @param {number} tabId 页面 tab（includePage 时用）
 */
async function exportKit(includePage, tabId) {
  const files = [];

  // 1. 读 kit 文件
  for (const rel of KIT_EXPORT_FILES) {
    const text = await readKitFile(rel);
    if (text !== null) {
      files.push({ name: 'kit/' + rel, content: text });
    }
  }

  // 2. 可选：附带当前页面
  if (includePage && tabId) {
    try {
      const page = await extractPage(tabId);

      files.push({
        name: 'page/summary.md',
        content: [
          '# 页面结构摘要',
          '',
          '- 标题：' + page.title,
          '- 地址：' + page.url,
          '- 类型：' + page.pageType,
          '',
          page.summary
        ].join('\n')
      });

      files.push({
        name: 'page/page.html',
        content: page.html
      });

      // 拼好的 prompt，直接能复制
      const kit = await loadKit();
      const prompt = buildPrompt({
        kit: kit,
        mode: 'pc-to-mobile',
        pageHtml: page.html,
        pageMeta: { title: page.title, url: page.url },
        output: ['html', 'uirequest']
      });

      files.push({
        name: 'page/PROMPT-READY.md',
        content: [
          '# 已拼好的 Prompt',
          '',
          '把下面两块内容贴给 AI 即可（system 内容也可以直接用）。',
          '',
          '## System Prompt',
          '',
          '```text',
          prompt.system,
          '```',
          '',
          '## User Prompt',
          '',
          '```text',
          '## 页面结构摘要',
          '',
          page.summary,
          '',
          '---',
          '',
          prompt.user,
          '```'
        ].join('\n')
      });
    } catch (e) {
      // 页面读不到不影响 kit 下载
      files.push({
        name: 'page/读取失败.txt',
        content: '无法读取当前页面：' + e.message + '\n\n可以只用 kit/ 目录的内容，自己描述需求给 AI。'
      });
    }
  }

  // 3. 使用说明
  files.push({
    name: 'START-HERE.md',
    content: buildStartGuide(includePage)
  });

  return { files: files };
}

function buildStartGuide(includePage) {
  const lines = [
    '# 怎么用这个包',
    '',
    '## 三步',
    '',
    '1. 打开 Claude / ChatGPT / DeepSeek 等支持长上下文的 AI',
    '2. 把这个文件夹（或其中的 kit/ 目录）上传给 AI',
    '3. 复制 `kit/PROMPT.md` 里的提示词，填上需求，发出去',
    ''
  ];

  if (includePage) {
    lines.push('## 这个包里已经带了页面内容');
    lines.push('');
    lines.push('- `page/summary.md` —— 页面结构摘要（表格/字段/导航）');
    lines.push('- `page/page.html` —— 简化后的 DOM');
    lines.push('- `page/PROMPT-READY.md` —— **已经拼好的 prompt，直接整段复制**');
    lines.push('');
    lines.push('最快的用法：打开 `page/PROMPT-READY.md`，全选复制，贴给 AI。');
    lines.push('');
  }

  lines.push('## 包内容');
  lines.push('');
  lines.push('```');
  lines.push('kit/');
  lines.push('├── 01-rules/RULES.md          10 条硬约束（最重要）');
  lines.push('├── 02-tokens/                 设计变量，唯一的颜色字号来源');
  lines.push('├── 03-components/             54 个组件、303 个类名、图标');
  lines.push('├── 04-patterns/               11 种页面模式');
  lines.push('├── 05-gaps/                   已知缺口，别自己硬做');
  lines.push('├── 06-contract/               PC→移动端转换规则');
  lines.push('├── PROMPT.md                  给 AI 的入口提示词');
  lines.push('└── 使用手册.md                详细说明');
  lines.push('```');
  lines.push('');
  lines.push('## 最少要给 AI 这几个文件');
  lines.push('');
  lines.push('```');
  lines.push('01-rules/RULES.md');
  lines.push('02-tokens/tokens.json');
  lines.push('03-components/classnames.json');
  lines.push('05-gaps/GAPS.md');
  lines.push('```');
  lines.push('');
  lines.push('90KB，一般不会被截断。要 PC 转移动端再加 `06-contract/PAGE-ANALYZER.md`。');
  lines.push('');
  lines.push('## 产出后用 check.js 校验');
  lines.push('');
  lines.push('在 kit 目录下跑：');
  lines.push('');
  lines.push('```bash');
  lines.push('node check.js 你的页面.html');
  lines.push('```');
  lines.push('');
  lines.push('AI 生成的页面合格与否，这个脚本说了算。');
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('来源：https://github.com/iuszhen/td-kit');
  lines.push('');
  lines.push('导出时间：' + new Date().toLocaleString('zh-CN'));

  return lines.join('\n');
}

/* ==========================================================================
   消息路由
   ========================================================================== */

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg.action === 'generate') {
    generate(msg.tabId, msg.options || {})
      .then(sendResponse)
      .catch(function (e) {
        if (e.cancelled) {
          sendResponse({ ok: false, cancelled: true, error: '已停止' });
        } else {
          sendResponse({ ok: false, error: e.message });
        }
      });
    return true;
  }

  if (msg.action === 'getKitForDiag') {
    loadKit()
      .then(function (kit) { sendResponse({ ok: true, kit: kit }); })
      .catch(function (e) { sendResponse({ ok: false, error: e.message }); });
    return true;
  }

  if (msg.action === 'openCompare') {
    var q = msg.tabId ? '?tabId=' + msg.tabId : '';
    chrome.tabs.create({ url: chrome.runtime.getURL('compare.html' + q) })
      .then(function (tab) { sendResponse({ ok: true, tabId: tab.id }); })
      .catch(function (e) { sendResponse({ ok: false, error: e.message }); });
    return true;
  }

  if (msg.action === 'getSourceTab') {
    (async function () {
      try {
        // 排除扩展自己的页面
        var tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        var tab = tabs.find(function (t) {
          return t.url && !t.url.startsWith('chrome-extension://') &&
            !t.url.startsWith('chrome://');
        });
        sendResponse({ ok: !!tab, tabId: tab ? tab.id : null });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (msg.action === 'getPanelState') {
    (async function () {
      var st = await loadPanelState();

      // 如果状态说「running」但任务其实已经没了（比如 service worker 被回收），
      // 修正成 error，避免 popup 一直显示进度条
      if (st && st.status === 'running' && st.taskId && !runningTasks.has(st.taskId)) {
        await patchPanelState({ status: 'error', error: '任务已中断（浏览器可能回收了后台进程），请重新生成' });
        st = await loadPanelState();
      }

      sendResponse({ ok: true, state: st });
    })();
    return true;
  }

  if (msg.action === 'clearPanelState') {
    clearPanelState().then(function () { sendResponse({ ok: true }); });
    return true;
  }

  if (msg.action === 'cancelGenerate') {
    sendResponse(cancelTask(msg.taskId));
    return true;
  }

  if (msg.action === 'taskStatus') {
    sendResponse(taskStatus(msg.taskId));
    return true;
  }

  if (msg.action === 'getKitInfo') {
    loadKit()
      .then(function (kit) {
        sendResponse({
          ok: true,
          info: {
            classCount: kit.classnames.allClasses.length,
            componentCount: Object.keys(kit.components.sets || {}).length,
            tokenCount: Object.keys((kit.tokens.semantic && kit.tokens.semantic.brand) || {}).length,
            hasPageAnalyzer: !!kit.pageAnalyzer
          }
        });
      })
      .catch(function (e) {
        sendResponse({ ok: false, error: e.message });
      });
    return true;
  }

  if (msg.action === 'exportKit') {
    exportKit(msg.includePage, msg.tabId)
      .then(function (r) { sendResponse({ ok: true, files: r.files }); })
      .catch(function (e) { sendResponse({ ok: false, error: e.message }); });
    return true;
  }

  if (msg.action === 'testApi') {
    (async function () {
      try {
        const cfg = await getConfig();
        if (!cfg.apiKey) throw new Error('未填 API Key');
        const url = cfg.apiBase.replace(/\/+$/, '') + '/chat/completions';
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + cfg.apiKey
          },
          body: JSON.stringify({
            model: cfg.model,
            messages: [{ role: 'user', content: '回复"ok"两个字母即可' }],
            max_tokens: 10
          })
        });
        if (!res.ok) {
          const t = await res.text();
          throw new Error('HTTP ' + res.status + '：' + t.slice(0, 200));
        }
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }
});

/* ==========================================================================
   安装时初始化
   ========================================================================== */

chrome.runtime.onInstalled.addListener(function () {
  console.log('[tdkit] 已安装 v0.2.0');
});
