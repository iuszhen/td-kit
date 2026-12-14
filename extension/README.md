# 浏览器插件

把当前 PC 页面转成 TDesign 移动端页面。基于 kit 的规范和变量。

---

## 它是什么

一个 Chrome / Edge 插件。打开任意 PC 页面，点图标 → 生成 → 得到移动端原型。

```
你打开一个 ERP 的付款单列表（PC 版，9 列表格）
        ↓ 点插件
   提取页面结构（表格/表单/导航/按钮）
        ↓ 拼 prompt（读 kit 的规则和变量）
   调你配置的 AI API
        ↓
   产出移动端 HTML（卡片列表）+ 缺口清单
```

---

## 和 kit 的关系

```
tdesign-ai-kit/          ← 核心，唯一真相源
├── 01-rules/
├── 02-tokens/
├── 03-components/
├── 04-patterns/
├── 05-gaps/
└── 06-contract/         ← 契约层，插件和 WorkBuddy 共用

        ↓ build.js 同步

extension/kit/           ← kit 的镜像（插件读这个）
extension/contract/      ← prompt-builder（插件和 WorkBuddy 共用同一份）
```

**插件里没有任何设计逻辑。** 颜色、组件、规则、转换规则，全部从 kit 读。

所以：**改 kit → 重新 build → 刷新插件 → 立刻生效。** 不用改插件代码。

---

## 两种用法

### 用法 A：配 API，在插件里直接生成

点 ⚙ 填 API 地址、Key、模型，然后点「生成移动端页面」。

适合：想当场看效果。

### 用法 B：不配 Key，下载 kit 包给 AI

点「下载 kit 包」，得到 zip，自己拿去 Claude / ChatGPT 里跑。

适合：
- 不想在插件里填 Key
- 想用更强的模型（Claude、GPT-4o）
- 想留档或发给同事

详见下方「下载 kit 包」。

---

## 安装

### 第 1 步：同步 kit

```bash
cd tdesign-ai-kit-v0.2
node build.js
```

看到 `完成：8 个 kit 文件 + 1 个契约文件` 就对了。

### 第 2 步：加载插件

1. Chrome / Edge 地址栏输入 `chrome://extensions`（Edge 是 `edge://extensions`）
2. 右上角开「开发者模式」
3. 点「加载已解压的扩展程序」
4. 选 `tdesign-ai-kit-v0.2/extension/` 目录

### 第 3 步：配 API

点插件图标 → 右上角 ⚙ → 填三项：

| 项 | 填什么 | 例子 |
|---|---|---|
| API 地址 | OpenAI 兼容的 base url | `https://api.openai.com/v1` |
| API Key | 你的 key | `sk-...` |
| 模型 | 模型名 | `gpt-4o` |

点「测试连接」确认通。

**支持的 API**：

| 服务 | API 地址 | 模型 |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-4o` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 阿里通义 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| Moonshot | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 本地 Ollama | `http://localhost:11434/v1` | `llama3.1` |

> API Key 只存在浏览器本地（`chrome.storage.local`），不上传任何服务器。

---

## 下载 kit 包

不配 API Key 也能用。插件底部有两个按钮：

| 按钮 | 内容 |
|---|---|
| **下载 kit 包（只含规范）** | 只有 kit，约 205KB，17 个文件 |
| **下载任务包（规范 + 当前页面）** | kit + 当前页面的结构、HTML、拼好的 prompt |

### 下载后怎么用

解压，打开 `START-HERE.md`，三步：

1. 打开 Claude / ChatGPT / DeepSeek
2. 把 `kit/` 目录传上去
3. 复制 `kit/PROMPT.md` 的提示词，填需求，发出去

**任务包更快**：打开 `page/PROMPT-READY.md`，整段复制就能用——prompt 已经拼好了。

### 最少要给 AI 哪几个

```
kit/01-rules/RULES.md
kit/02-tokens/tokens.json
kit/03-components/classnames.json
kit/05-gaps/GAPS.md
```

约 90KB。做 PC 转移动端再加 `kit/06-contract/PAGE-ANALYZER.md`。

### 产出后校验

```bash
node check.js 你的页面.html
```

---

### 进度与停止

生成时显示**真实阶段进度**，不是假装动一下：

```
⟳ AI 生成中                    63%
━━━━━━━━━━━━━━━━━━━━━░░░░░░░░░░░
已输出 2,100 字符              [停止]
─────────────────────────────
提取  组装  请求  生成  解析
 ✓     ✓     ✓     ●
```

**8 个阶段，按实际耗时分配权重**：

| 阶段 | 权重 | 全局区间 |
|---|---|---|
| 准备 | 3% | 0-3% |
| 提取页面结构 | 7% | 3-10% |
| 处理截图 | 5% | 10-15% |
| 组装提示词 | 3% | 15-18% |
| 连接 AI | 5% | 18-23% |
| **AI 生成** | **65%** | 23-88% |
| 解析结果 | 2% | 88-90% |
| 完成 | — | 100% |

AI 生成占 65%，因为那是最慢的一步。阶段内的百分比用对数曲线逼近
（没有总量信息时），避免一直卡在很低的数字。

**细节文案实时反映当前动作**：

- 提取阶段：`识别到数据表格页 · 1 个表格`
- 组装阶段：`约 14,300 tokens`
- 请求阶段：`发送请求到 deepseek-flash`
- 生成阶段：`已输出 2,100 字符`

**停止**：点「停止」立刻中断，三件事同时发生：

1. 标记任务 cancelled —— 各阶段检查点会抛错中止
2. `AbortController.abort()` —— 正在流的 HTTP 请求立即断开
3. 进度区显示「已停止」，不出结果

停止是**幂等**的，重复点不会出错。

---

## 版本检测

插件自动检查 GitHub 有没有新版本：

- 打开时后台静默检查，结果缓存 6 小时
- 有新版本顶部显示黄色提示条
- 底部「检查更新」手动触发

仓库：https://github.com/iuszhen/td-kit

**注意**：走 GitHub API，未认证每小时限 60 次。网络不通或超时静默失败，不影响使用。

---

## 界面

popup 用 kit 的设计变量和组件类名做的，图标全部来自 `kit/03-components/icons/official-paths.json`。

### 组件类名

| 元素 | 用的 TDesign 类名 |
|---|---|
| 顶部导航 | `t-navbar__content` / `__left` / `__center` / `__right` |
| 信息行 | `t-cell` / `__title` / `__title-text` / `__note` |
| 输入框 | `t-input` / `__wrap` / `__label` / `__control` |
| 标签 | `t-tag--light` / `--round` / `--checked` |
| 按钮 | `t-button--primary` / `--outline` / `--size-medium` / `__content` |
| 结果切换 | `t-tabs__item` / `--active` |
| 多行输入 | `t-textarea__wrapper` |

### 图标

21 个图标，全部来自官方图标包，用 `data-icon` 属性声明：

```html
<span data-icon="setting" data-size="20"></span>
```

`icons.js` 在初始化时扫描并填充 SVG。**缺图标时渲染虚线圆圈占位，不会自己画一个假的。**

已用：`setting` `arrow-up` `link` `close` `check` `desktop` `chevron-right`
`chevron-down` `template` `view-list` `code` `filter` `image` `scan`
`cloud-download` `file` `download` `loading` `copy` `file-zip` `refresh`

### 动效

| 场景 | 效果 |
|---|---|
| 区块入场 | 淡入 + 上移 6px |
| 点击标签 | 缩放 0.96 + 图标弹跳 |
| 按钮 hover | 主色加深 + 投影；图标按语义位移（下载↓、外链↗） |
| 设置图标 hover | 旋转 45° |
| 新版本提示条 | 弹出 + 箭头弹跳 |
| 进度条 | 渐变 + 流光扫过 + 旋转图标 |
| Tab 切换 | 下划线从中间展开 + 面板淡入 |
| 检查更新 | 图标旋转 |
| 页面卡片读取中 | 图标脉冲 |

**时长和缓动全部用变量**：`--dur-fast`（150ms）、`--dur-base`（220ms）、
`--ease-out`、`--ease-spring`。

**尊重系统「减少动效」**：`prefers-reduced-motion: reduce` 时全部动画降到 0.01ms。

配色全部走 `var(--td-*)`，和 kit 的 `02-tokens/tokens.json` 一致。

---

## 用（配 API 的流程）

1. 打开要转换的 PC 页面
2. 点插件图标

popup 会显示：

```
付款单管理 - 企业ERP
数据表格页 · 1 个表格 · 3 个字段
```

3. 可选：勾选「截取当前页面」（推荐）
4. 可选：填「额外要求」，比如「金额要醒目，列表要能筛选」
5. 点「生成移动端页面」

等 30-90 秒（看模型速度），得到三个 tab：

| Tab | 内容 |
|---|---|
| 预览 | 移动端页面，直接在 popup 里跑 |
| 代码 | HTML 源码 |
| 缺口 | UI-REQUEST.md |

底部三个按钮：下载 HTML / 复制代码 / 新窗口打开。

**「新窗口打开」**最实用——能在完整窗口里看，还能开 F12 调试。

---

## 截图：两种来源

DOM 能告诉 AI「有哪些字段」，但告诉不了「这些元素怎么排布」。

截图能补充视觉信息：哪些字段占了更大面积（说明更重要）、表头怎么对齐、按钮在哪。**两者结合，AI 判断「哪些字段该进卡片」会准得多。**

### 方式 1：自动截取当前页面

勾选「截取当前页面」，插件会：

1. 用 `chrome.tabs.captureVisibleTab()` 截当前可见区域
2. 压到宽 1024px、JPEG 质量 75（控制 token 消耗）
3. 和页面结构一起发给 AI

**注意**：只截**可见区域**。页面如果很长，下面看不到的部分截不到。需要完整页面就往下滚再截一次，或用方式 2。

### 方式 2：上传自己的截图

勾选「截取当前页面」后会出现「📎 上传自己的截图」。

**什么时候用**：

| 场景 | 为什么 |
|---|---|
| 页面在 iframe 里，插件读不到 | 手动截图能绕过限制 |
| 页面很长，自动截图不全 | 自己拼几张图 |
| 想指定某一块重点 | 截图时聚焦那个区域 |
| 页面有 canvas / 图表 | DOM 提取不到图表内容 |
| 有敏感数据要打码 | 先处理再传 |

支持 png / jpg / webp，单张 ≤8MB。

**优先级**：手动上传 > 自动截取。传了自己的图就不再用自动截的。

### 模型要求

图片输入需要**支持视觉的模型**：

| 服务 | 可用模型 |
|---|---|
| OpenAI | `gpt-4o`、`gpt-4-turbo`、`gpt-4o-mini` |
| 阿里通义 | `qwen-vl-max`、`qwen-vl-plus` |
| Google | `gemini-2.0-flash`、`gemini-1.5-pro` |
| 智谱 | `glm-4v` |
| DeepSeek | ⚠️ `deepseek-chat` **不支持图片**，勾选截图会报错 |

用不支持的模型时，插件会提示：
```
👉 当前模型可能不支持图片输入。请在设置里换成支持视觉的模型
   （gpt-4o / qwen-vl-max / gemini-2.0-flash 等），或取消「截取当前页面」。
```

### 图片对 token 的影响

| 图片规格 | 约消耗 token |
|---|---|
| 1024×768（插件默认压缩后） | 约 1100 |
| 1024×2000（长页面） | 约 2900 |
| 原图 2560×1440 不压缩 | 约 4500+ |

所以插件默认压到宽 1024。**建议勾选截图**，多花 1000 tokens 换判断准确度是值的。

---

## 它会做什么，不会做什么

### 会做

| 能力 | 说明 |
|---|---|
| 识别页面类型 | 表格页 / 表单页 / 列表页 / 看板 |
| 提取表格 | 表头 + 样本行，自动剔除「操作」列 |
| 提取表单 | 字段名、类型、必填、选项 |
| 提取导航和 Tab | 用于决定移动端用 TabBar 还是 Drawer |
| 提取按钮 | 判断有哪些操作 |
| 简化 HTML | 去掉样式和脚本，保留语义结构 |
| 转换 | 按 PAGE-ANALYZER.md 的规则，表格→卡片、表单分段、导航改抽屉 |
| 标缺口 | 组件库没有的标 🚧 并写清为什么 |

### 不会做

| 限制 | 原因 | 怎么办 |
|---|---|---|
| 读不到跨域 iframe 的内容 | 浏览器安全限制，`sandbox` 属性会强制阻止 | 先打开 iframe 的 URL 单独转换 |
| 读不到 JS 异步渲染的内容 | 提取时页面可能还没渲染完 | 等页面加载完再点插件 |
| 读不到 Shadow DOM 内部 | 需要特殊处理 | 暂不支持 |
| 生成的不是生产代码 | 是原型，用于对齐预期 | 前端按 VUE-MAPPING.md 移植 |
| 不会改原系统 | 只生成独立 HTML | — |

---

## 常见问题

### 提示「无法读取页面结构」

页面可能刚打开，content script 还没注入。刷新页面重试。

### 提示「API 请求失败」

先点「测试连接」看具体错误：

| 错误 | 原因 |
|---|---|
| 401 | Key 错了 |
| 404 | API 地址不对（检查 `/v1` 结尾） |
| 429 | 额度用完或频率限制 |
| CORS | 地址不支持浏览器直连，换个服务 |

### 生成的页面还是「缩小版」

说明 AI 没遵守转换规则。检查两点：

1. 底部状态栏是不是显示「转换规则已加载」
2. 点「设置」确认 kit 同步成功（`node build.js`）

### 页面主体在 iframe 里，提取不到

popup 会提示「⚠️ N 个 iframe 读不到」。

**办法**：在浏览器里直接打开 iframe 的 URL（右键 iframe → 复制框架地址），用那个页面单独转换。转换完再拼起来。

### 改了 kit 但插件没变

```bash
node build.js          # 重新同步
```

然后去 `chrome://extensions` 点插件卡片上的刷新按钮。

开发时可以用：

```bash
node build.js --watch
```

改 kit 自动同步（仍需手动刷新插件）。

---

## 开发

### 目录

```
extension/
├── manifest.json              MV3 配置
├── content.js                 页面提取（跑在目标页面）
├── background.js              Service Worker（调 AI）
├── popup.html / .css / .js    界面
├── contract/
│   ├── prompt-builder.js      ← build 时从 06-contract 复制
│   └── prompt-builder.mjs     ESM 包装（插件自带）
├── kit/                       ← build 时从 kit 复制
└── test-pc-page.html          测试用页面
```

### 改提取逻辑

改 `content.js`。改完：

1. `chrome://extensions` 点刷新
2. 刷新目标页面（旧页面的 content script 不会自动更新）

### 改 prompt 组装

**不要改插件里的**。改 `06-contract/prompt-builder.js`，然后 `node build.js`。

这样 WorkBuddy 和插件用的是同一份逻辑。

### 调试

| 位置 | 怎么看日志 |
|---|---|
| content.js | 目标页面 F12 → Console |
| background.js | `chrome://extensions` → 点「Service Worker」 |
| popup.js | popup 上右键 → 检查 |

### 测试页面

打开 `extension/test-pc-page.html`（或在浏览器里直接打开这个文件），模拟了一个 9 列的付款单列表。

点插件应该看到：

```
付款单管理 - 测试用 PC 页面
数据表格页 · 1 个表格 · 3 个字段
```

---

## 隐私

| 项 | 说明 |
|---|---|
| API Key | 存 `chrome.storage.local`，只在本机 |
| 页面内容 | 只发送给你配置的 AI API |
| 其他 | 插件不收集任何数据，无统计、无上报 |

**注意**：页面内容会发到 AI 服务商。如果系统里有敏感数据（客户身份证、银行账号），先在测试环境验证，或换成本地模型（Ollama）。
