# DEPENDENCIES — 依赖说明

**结论：不依赖 Figma。拿到文件夹就能用，网络是正常可用的。**

---

## 一句话回答

> 产品和前端**不需要**连接你的 Figma。整个 `tdesign-ai-kit/` 文件夹是**自包含**的，拷过去就能交付给 AI 使用。

---

## 为什么不需要 Figma

工具包的本质是**把 Figma 里的设计资产翻译成文本**：

| Figma 里是什么 | 文件夹里变成什么 |
|---|---|
| 337 个设计变量 | `02-tokens/tokens.json` 的 57 个语义色 + 实际色值 |
| 21 个文字样式 | `02-tokens/tokens.json` 的 19 个字阶级 |
| 54 个组件、5973 个变体 | `03-components/components.json` 的变体维度 |
| 2364 个图标 | `03-components/ICONS.md` 的 90 个高频 + 分类统计 |

**色值是实际值，不是 ID。**

```json
"--td-brand-color": "#0052D9"
```

这句就能直接用，不需要回 Figma 查。

**组件变体是文字描述。**

```json
"Button 按钮": {
  "dims": {
    "theme": ["primary", "default", "light", "danger"],
    "size": ["large", "medium", "small", "extraSmall"]
  }
}
```

AI 读到这个就知道能怎么变，不需要拿组件 ID 去实例化。

---

## 各部分依赖情况

| 文件 | 依赖 Figma？ | 需要连网？ | 说明 |
|---|---|---|---|
| `README.md` | ❌ | ❌ | 纯文档 |
| `PROMPT.md` | ❌ | ❌ | 纯文档 |
| `01-rules/RULES.md` | ❌ | ✅ 查 API 时 | 给了 tdesign.tencent.com 链接 |
| `02-tokens/tokens.json` | ❌ | ❌ | 色值已固化 |
| `02-tokens/tokens.css` | ❌ | ❌ | 可直接引入 |
| `03-components/components.json` | ❌ | ❌ | 变体维度已固化 |
| `03-components/ICONS.md` | ❌ | ❌ | 90 个高频图标已固化 |
| `03-components/VUE-MAPPING.md` | ❌ | ✅ 查 API 时 | 有官方文档链接，对照表已写全 |
| `04-patterns/PATTERNS.md` | ❌ | ❌ | 纯 CSS 代码 |
| `05-gaps/GAPS.md` | ❌ | ❌ | 纯文档 |
| `05-gaps/EXPORT.md` | ✅ **需要** | ✅ | **只在重新导出数据时才用**，日常不用 |
| `03-components/EXPORT-ICONS.md` | ✅ **需要** | ✅ | 全量图标导出，可选 |
| `check.js` | ❌ | ❌ | 纯本地 Node 脚本 |
| `examples/` | ❌ | ❌ | 静态 HTML |

**只有 `EXPORT.md` 和 `EXPORT-ICONS.md` 需要 Figma**，因为它们是「数据过期了怎么重新导出」的操作手册。

**日常使用完全不碰这两个文件。**

---

## 需要什么

### 最简：什么都不需要

把文件夹丢给 AI（Claude / ChatGPT / Cursor 等），说「读这个文件夹，按 RULES.md 做页面」就行。

AI 能直接读 `.md` 和 `.json`，不需要任何环境。

### 想跑合规检查：需要 Node.js

```bash
node check.js output/页面名/index.html
```

| 项 | 要求 |
|---|---|
| Node.js | ≥ 14（只用了 `fs` `path`，无第三方依赖） |
| 网络 | 不需要 |
| Figma | 不需要 |

没装 Node 也不影响出页面，只是没法自动检查，退回人工看 `RULES.md` 的自检清单。

### 想跑 Vue 代码：需要 npm

```bash
npm i tdesign-mobile-vue
```

| 项 | 说明 |
|---|---|
| 网络 | 需要（装 npm 包） |
| Figma | 不需要 |

---

## 三种交付场景

### 场景一：产品要可交互原型

给 AI：

```
读完 tdesign-ai-kit 文件夹，帮我做一个付款申请页。
按 README.md 的流程走，产出 index.html。
```

AI 输出单文件 HTML，**双击就能在浏览器打开**，不依赖任何外部资源。

### 场景二：前端要有 Vue 代码

同一个文件夹，追加：

```
同时产出 Vue 代码。写 Vue 前先读 03-components/VUE-MAPPING.md。
```

前端拿到 `.vue` 文件，`npm i tdesign-mobile-vue` 后整合进项目。

### 场景三：设计评审要看清单

```
读完 tdesign-ai-kit，帮我review这个页面用到的组件和 token，
并列出缺口。
```

AI 输出规格文档，不动代码。

---

## 常见疑问

### Q：我改了 Figma 的色值/组件，文件夹会自动更新吗？

**不会。** 需要手动重新导出，见 `05-gaps/EXPORT.md`。

**建议节奏**：设计系统有版本变更时跑一次，平时不用管。

### Q：文件夹里的 token 和 Figma 里的不一致，以哪个为准？

**以文件夹为准**（对于 AI 产出而言）。

因为产品/前端手上只有文件夹。如果发现不一致，说明需要重新导出。

### Q：我想加自己的颜色/组件怎么办？

改 `02-tokens/tokens.json` 和 `03-components/components.json`，然后：

1. 同步改 `02-tokens/tokens.css`
2. 跑一次 `check.js` 确认新值能通过
3. 在 `05-gaps/GAPS.md` 记录改了什么

### Q：AI 产出的页面和 Figma 里长得不一样？

可能原因：

1. AI 没用 token（跑 `check.js` 能查出来）
2. 文件夹里的数据和 Figma 不同步（重新导出）
3. AI 用了错的组件变体（看 `components.json` 的 `recommended`）

### Q：能不能让 AI 直接改我的 Figma？

能，但**不是这套工具包的目标**。

那需要 Figma MCP + Desktop Bridge 插件，属于另一套能力。这套工具包是为了解决「产品/前端手上没有 Figma 权限」的场景。

---

## 最小可交付清单

如果只想给产品和前端一份够用的东西，**至少带这三个**：

| 文件 | 大小 | 作用 |
|---|---|---|
| `01-rules/RULES.md` | 11 KB | 约束，防止 AI 乱来 |
| `02-tokens/tokens.json` | 9 KB | 颜色字号圆角 |
| `03-components/components.json` | 33 KB | 组件和变体 |

加一句话：

```
按 RULES.md 做页面，用 tokens.json 的颜色，组件从 components.json 里选，
没有的标 🚧 并说明。
```

这样就能跑。剩下的 `PATTERNS.md`、`ICONS.md`、`GAPS.md`、`check.js` 是提升质量的，不是必需的。

---

## 数据快照

| 项 | 值 |
|---|---|
| 生成日期 | 2026-12-14 |
| Figma 文件 | `(页面生成)TDesign for mobile (Community)` |
| 有效期 | 直到设计系统变更 |
| 重新导出 | 见 `05-gaps/EXPORT.md` |
