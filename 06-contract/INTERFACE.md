# INTERFACE — kit 对外接口约定

**这份文件定义「外部程序怎么用 kit」。**

浏览器插件、CLI 工具、WorkBuddy，全部按这个约定读 kit。这样你改 kit，所有调用方同时生效。

---

## 核心原则

> **调用方不许自己写设计逻辑。**
>
> 颜色、组件、规则、模式，全部从 kit 读。调用方只负责「取数据 → 拼 prompt → 调 AI → 存结果」。

违反这条，就会出现「改了 kit 但插件没变」的问题。

---

## 一、kit 的文件契约

调用方需要读这些文件（路径相对于 kit 根目录）：

| 文件 | 必读 | 用途 |
|---|---|---|
| `01-rules/RULES.md` | ✅ | 拼进 system prompt，定义硬约束 |
| `02-tokens/tokens.json` | ✅ | 颜色字号圆角，拼进 prompt |
| `03-components/classnames.json` | ✅ | 官方类名（`allClasses` 数组） |
| `03-components/components.json` | ✅ | 组件变体维度 |
| `05-gaps/GAPS.md` | ✅ | 缺口清单，让 AI 知道什么不该做 |
| `04-patterns/PATTERNS.md` | 建议 | 页面模式组合 |
| `06-contract/PAGE-ANALYZER.md` | ✅ | PC→移动端 映射规则 |
| `03-components/icons/official-paths.json` | 按需 | 图标 SVG path |

---

## 二、统一入口：prompt-builder

**不要自己手拼 prompt。** 用 `06-contract/prompt-builder.js`。

### Node 环境（CLI / WorkBuddy）

```js
const { buildPrompt, buildSystemPrompt, analyzeResult } = require('./06-contract/prompt-builder.js');

const result = buildPrompt({
  kitRoot: __dirname,
  mode: 'pc-to-mobile',        // 'blank' | 'pc-to-mobile'
  pageHtml: htmlString,         // 提取到的页面 HTML
  pageMeta: { title: '付款单管理', url: 'https://...' },
  requirement: '把订单列表改成移动端',  // 可选
  output: ['html', 'vue']       // 产出类型
});

// result.system   → 系统提示词（含 RULES.md 全文）
// result.user     → 用户提示词（含页面结构 + tokens + 类名 + 需求）
// result.meta     → 元信息（用了哪些文件、token 数、类名数）
```

### 浏览器环境（插件）

```js
import { buildPrompt } from './contract/prompt-builder.js';

const result = buildPrompt({
  kit: loadedKitObject,   // 见下方「在浏览器里怎么拿到 kit 数据」
  mode: 'pc-to-mobile',
  ...
});
```

### 在没有文件系统的环境里，怎么拿到 kit 数据

三种方式，按场景选：

| 方式 | 实现 | 适用 |
|---|---|---|
| **打包进插件** | 构建时把 kit 文件复制到 `extension/kit/`，用 `fetch(chrome.runtime.getURL('kit/xxx.json'))` 读 | 插件正式发布 |
| **软链接** | `extension/kit` 是符号链接指向 kit 根目录，开发时实时生效 | 开发调试 |
| **远程拉取** | kit 托管在服务器，`fetch('https://.../tokens.json')` | 多端共享、希望改完即生效 |

---

## 三、kit 数据对象的形状

`prompt-builder.js` 接受两种输入：`kitRoot`（Node 下自动读文件）或 `kit`（已加载的对象）。

```js
{
  rules:       '...RULES.md 全文...',
  tokens:      { semantic: {...}, typography: {...}, radius: {...} },
  classnames:  { allClasses: ['t-button', ...], components: {...} },
  components:  { sets: {...} },
  gaps:        '...GAPS.md 全文...',
  patterns:    '...PATTERNS.md 全文...',
  pageAnalyzer:'...PAGE-ANALYZER.md 全文...',
  icons:       { icons: { 'add': 'M13 4V11...' } }   // 可选
}
```

插件里加载：

```js
async function loadKit() {
  const read = (p) => fetch(chrome.runtime.getURL('kit/' + p)).then(r => {
    if (!r.ok) throw new Error('kit 文件缺失: ' + p);
    return r.text();
  });
  const readJson = (p) => read(p).then(t => JSON.parse(t));

  return {
    rules:       await read('01-rules/RULES.md'),
    tokens:      await readJson('02-tokens/tokens.json'),
    classnames:  await readJson('03-components/classnames.json'),
    components:  await readJson('03-components/components.json'),
    gaps:        await read('05-gaps/GAPS.md'),
    patterns:    await read('04-patterns/PATTERNS.md'),
    pageAnalyzer:await read('06-contract/PAGE-ANALYZER.md'),
    icons:       await readJson('03-components/icons/official-paths.json')
  };
}
```

---

## 四、两种模式

### mode: `blank`（从零做页面）

跟现在 WorkBuddy 的用法一样：给需求，产出页面。

### mode: `pc-to-mobile`（PC 页面改移动端）

多两个输入：`pageHtml` 和 `pageMeta`。

prompt 里会额外注入 `PAGE-ANALYZER.md` 的映射规则，让 AI 先识别页面结构（表格 / 表单 / 列表），再按规则转成移动端模式。

---

## 五、产出契约

调用方不管产出细节，只处理 `buildPrompt` 返回的 prompt。AI 的产出由调用方决定写到哪。

但建议遵守 kit 的输出结构：

```
output/<页面名>/
├── index.html
├── vue/<PageName>.vue
└── UI-REQUEST.md
```

插件无法写本地磁盘，改为：
- 在 popup 里展示 HTML（可下载）
- 用 `chrome.downloads` 存到下载目录

---

## 六、校验

产出后用 `check.js` 校验。插件里没法直接跑 Node，所以：

- **插件**：把 `check.js` 的核心逻辑抽成纯函数（`checkHtml(html, kit)`），供插件调用
- **CLI / WorkBuddy**：直接 `node check.js xxx.html`

---

## 七、版本兼容

kit 的数据结构会演进。调用方要检查 `$meta` 里的信号：

```js
// tokens.json
{
  "$meta": { "schemaVersion": 2, ... }
}
```

`schemaVersion` 变化时，调用方需要更新解析逻辑。

当前：`schemaVersion = 2`

---

## 八、调用方清单

| 调用方 | 位置 | 读 kit 方式 |
|---|---|---|
| WorkBuddy / AI 对话 | 直接读文件夹 | 文件系统 |
| 浏览器插件 | `extension/` | `fetch(chrome.runtime.getURL)` |
| CLI（预留） | 未实现 | 文件系统 |

**加新的调用方，不需要改 kit，只要按本文件约定读就行。**
