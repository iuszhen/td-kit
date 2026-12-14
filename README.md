# TDesign AI Kit

`v0.2.0` · 2026-12-14

给 AI 读的 TDesign 移动端页面生成工具包。

> **不依赖 Figma。** 拷走文件夹就能用，产品和前端不需要有你的 Figma 权限。
> 详见 [DEPENDENCIES.md](./DEPENDENCIES.md)。变更记录见 [CHANGELOG.md](./CHANGELOG.md)。
>
> **第一次用？** 直接看 [使用手册.md](./使用手册.md)，手把手讲怎么投喂给 AI。

**读完这个文件夹后，AI 应该能：**
1. 用 TDesign 真实存在的组件和设计变量，产出可交互 HTML 原型 + Vue 代码
2. 把现有 PC 页面改成移动端（不是缩小，是重新组织）
3. 遇到组件库没有的东西，明确标出来并等人补设计，**不许自己编造**

---

## 两条使用路径

```
        ┌──────────────────────────────────┐
        │   tdesign-ai-kit（唯一真相源）    │
        │   规则 / 变量 / 组件 / 缺口        │
        └───────────────┬──────────────────┘
                        │  06-contract（契约层）
            ┌───────────┴───────────┐
            ↓                       ↓
    ┌───────────────┐       ┌───────────────┐
    │  浏览器插件    │       │  WorkBuddy    │
    │  单页临时需求  │       │  批量成体系    │
    │  就地转换      │       │  直接读文件夹  │
    └───────────────┘       └───────────────┘
```

| 场景 | 用什么 | 怎么开始 |
|---|---|---|
| **1-3 页临时需求**，想当场看效果 | 浏览器插件 | `node build.js` → 加载 `extension/` → 见 [extension/README.md](./extension/README.md) |
| **5-20 页成体系**，要风格统一 | WorkBuddy / AI 对话 | 把文件夹给 AI，贴 [PROMPT.md](./PROMPT.md) |

**两边读同一份 kit。** 改 kit，两条路径同时生效。

---

## 目录

```
tdesign-ai-kit/
├── README.md                    ← 你在这里
├── 使用手册.md                  ← 第一次用先看这个（四种投喂方式 + 手把手）
├── DEPENDENCIES.md              ← 依赖说明（不依赖 Figma）
├── PROMPT.md                    ← 给 AI 的入口提示词（复制用）
├── CHANGELOG.md                 ← 版本记录
├── check.js                     ← 合规检查器
├── build.js                     ← 把 kit 同步进插件
│
├── 06-contract/                 ← 【新增】契约层
│   ├── INTERFACE.md             ← 外部程序怎么读 kit
│   ├── prompt-builder.js        ← 拼 prompt（插件和 WorkBuddy 共用）
│   └── PAGE-ANALYZER.md         ← PC→移动端 转换规则
│
├── extension/                   ← 【新增】浏览器插件
│   ├── manifest.json
│   ├── content.js               ← 页面结构提取
│   ├── background.js            ← 调 AI
│   ├── popup.*                  ← 界面
│   └── README.md                ← 插件安装和使用
│
├── 01-rules/
│   └── RULES.md                 ← 硬约束，必读
│
├── 02-tokens/
│   ├── tokens.json              ← 全部设计变量 + 实际值
│   └── tokens.css               ← CSS 变量（可直接引入）
│
├── 03-components/
│   ├── components.json          ← 54 个组件、5973 个变体的清单
│   ├── classnames.json          ← 303 个官方 CSS 类名（写 HTML 必查）
│   ├── VUE-MAPPING.md           ← Figma 变体 → Vue prop 对照（写 Vue 必读）
│   ├── ICONS.md                 ← 图标规范 + 业务场景速查
│   ├── EXPORT-ICONS.md          ← 全量清单说明 + 重新导出脚本
│   └── icons/
│       ├── ALL-ICONS.json       ← 全量 2362 个图标名
│       └── official-paths.json  ← 18 个常用图标的官方 SVG path
│
├── 04-patterns/
│   └── PATTERNS.md              ← 11 种常见页面模式的组合方式
│
├── 05-gaps/
│   ├── GAPS.md                  ← 缺口清单（动手前必看）
│   └── EXPORT.md                ← 数据重新导出方法
│
├── examples/
│   ├── list-page/               ← 列表页（筛选项 + Cell 列表 + 空态）
│   ├── detail-page/             ← 详情页（金额 + Steps + 信息行 + Dialog）
│   └── form-page/               ← 填表页（金额输入 + 选择器 + 附件 + 校验）
│
└── output/                      ← 生成结果放这里
```

---

## 怎么用

### 人用

1. 把整个文件夹交给 AI
2. 复制 `PROMPT.md` 里的提示词，把需求填进去
3. 拿到产出后，跑一次检查：

```bash
node check.js output/<页面名>/index.html
```

全部通过才算合格。

### AI 用

**必读（顺序不能变）**

| 顺序 | 文件 | 为什么 |
|---|---|---|
| 1 | `01-rules/RULES.md` | 硬约束，违反等于没做 |
| 2 | `02-tokens/tokens.json` | 颜色字号圆角的唯一来源 |
| 3 | `03-components/components.json` | 有哪些组件、每个组件能怎么变 |
| 4 | `05-gaps/GAPS.md` | 哪些东西没有，别白费力气 |

**写 Vue 代码前额外必读**

| 文件 | 为什么 |
|---|---|
| `03-components/VUE-MAPPING.md` | Figma 变体名和 Vue prop 不是一套，照着 Figma 写一定错 |

**用到图标时必须查**

| 文件 | 为什么 |
|---|---|
| `03-components/ICONS.md` | 图标规范 + 16 个业务场景的速查表 |
| `03-components/icons/ALL-ICONS.json` | 速查表里没有的，从这里搜（全量 2362 个） |

**按需查**

| 文件 | 什么时候 |
|---|---|
| `04-patterns/PATTERNS.md` | 拼页面时看组合方式 |
| `examples/list-page/` | 不确定详略程度时对照 |
| `05-gaps/EXPORT.md` | 组件 ID 失效时重新导出 |

**产出**

```
output/<页面名>/
├── index.html          # 可交互原型
├── vue/<PageName>.vue  # Vue 代码
└── UI-REQUEST.md       # 缺口清单（没有也要写"无"）
```

---

## 核心原则

> **组件库里有的，严格用组件 + 变量；没有的，标 🚧 并写进 UI-REQUEST.md，不许用相近的东西糊弄。**

三条最容易犯的错：

| 错法 | 正确做法 |
|---|---|
| 用 `Cell` 做「标签-值」信息行 | 用 `Input layout=horizontal, label=true, align=right` |
| 组件库没有就自己画个 div | 标 🚧，写进 UI-REQUEST.md |
| 颜色随手写 `#1890ff` | 用 `var(--td-brand-color)` |

---

## 合规检查器

```bash
node check.js <html路径>
```

检查 9 类问题：

| 规则 | 检查内容 |
|---|---|
| R1 | 硬编码色值 |
| R2 | 用了未定义的 CSS 变量 |
| **R3** | **是否真用 TDesign 组件类名（`t-*` 占比低于 15% 判不合格）** |
| R4 | 组件变体是否显式声明（`t-button` 缺 `--primary`） |
| R4b | 混入 Element Plus（`<el-*>`、`element-plus` 引用、`el-*-__*` 类名）|
| R5 | 缺口标记有没有配 UI-REQUEST.md |
| R6 | 原生控件冒充组件、emoji 当图标 |
| R7 | `scrollIntoView`（会破坏父级滚动） |
| R11 | 自绘图标 SVG（对比官方 path）、图标名不在清单内 |

通过输出 ✅，不通过输出具体问题并返回退出码 1，可接 CI。

---

## 数据来源

- Figma 文件：`(页面生成)TDesign for mobile (Community)`
- fileKey：`IkQxT5vk8g3zNbB6FVgfpH`
- 设计宽度：**375px**
- 字体：**PingFang SC**（Semibold 600 / Regular 400）
- 组件库：TDesign Mobile（Community 版）
- 快照时间：2026-12-14

## 数据规模

| 项 | 数量 |
|---|---|
| 设计变量 | 337（语义层 109，含 light/dark 双模式） |
| 文字样式 | 20 |
| 投影样式 | 3 |
| 组件集 | 54 |
| 变体 | 5973 |
| 图标 | 2364 |

数据过期后按 `05-gaps/EXPORT.md` 重新导出。
