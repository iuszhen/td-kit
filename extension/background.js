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
async function callAI(config, systemPrompt, userPrompt, onProgress, imageDataUrl) {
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

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + config.apiKey
    },
    body: JSON.stringify(body)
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

  while (true) {
    const chunk = await reader.read();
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
        const delta = json.choices && json.choices[0] && json.choices[0].delta;
        if (delta && delta.content) {
          fullText += delta.content;
          if (onProgress) onProgress(fullText.length);
        }
      } catch (e) {
        // 跳过解析失败的行
      }
    }
  }

  return fullText;
}

/* ==========================================================================
   主流程
   ========================================================================== */

async function generate(tabId, options) {
  const config = await getConfig();
  if (!config.apiKey) {
    throw new Error('尚未配置 API Key。点右上角「设置」填入。');
  }

  const kit = await loadKit();

  // 1. 提取页面
  const page = await extractPage(tabId);

  // 2. 视觉参考（可选）
  //    优先级：用户手动上传的截图 > 自动截取当前页面
  let screenshot = null;
  if (options.useScreenshot) {
    if (options.manualScreenshot) {
      // 用户自己传的，直接压缩后使用
      chrome.runtime.sendMessage({ type: 'progress', phase: 'screenshot', chars: 0 }).catch(function () {});
      screenshot = await compressScreenshot(options.manualScreenshot, 1024);
    } else {
      chrome.runtime.sendMessage({ type: 'progress', phase: 'screenshot', chars: 0 }).catch(function () {});
      try {
        const tab = await chrome.tabs.get(tabId);
        const raw = await captureScreenshot(tabId, tab.windowId);
        if (raw) {
          screenshot = await compressScreenshot(raw, 1024);
        }
      } catch (e) {
        console.warn('[tdkit] 自动截图失败:', e.message);
      }
    }
  }

  // 3. 拼 prompt
  const prompt = buildPrompt({
    kit: kit,
    mode: options.mode || 'pc-to-mobile',
    pageHtml: page.html,
    pageMeta: { title: page.title, url: page.url },
    requirement: options.requirement || '',
    output: options.output || ['html', 'uirequest']
  });

  // 4. 组装 user prompt
  //    截图和结构化摘要放最前面，AI 先建立「这是什么页面」的整体认知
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
  let lastReport = 0;
  const fullText = await callAI(
    config,
    prompt.system,
    finalUser,
    function (len) {
      const now = Date.now();
      if (now - lastReport > 800) {
        lastReport = now;
        chrome.runtime.sendMessage({
          type: 'progress',
          phase: 'generating',
          chars: len
        }).catch(function () {});
      }
    },
    screenshot
  );

  // 6. 抽结果
  const parsed = analyzeResult(fullText);

  return {
    ok: true,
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
      raw: fullText
    },
    meta: prompt.meta
  };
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
        sendResponse({ ok: false, error: e.message });
      });
    return true; // 异步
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
