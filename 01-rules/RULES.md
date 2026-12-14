# RULES — 硬约束

违反任何一条，产出即不合格。不要解释、不要变通、不要"这次特殊"。

---

## R1. 不许发明设计值

**禁止**：任何不在 `02-tokens/tokens.json` 里的颜色、字号、行高、圆角、间距。

```css
/* ❌ 禁止 —— #1890ff 不在 token 里 */
color: #1890ff;
font-size: 13px;
border-radius: 10px;

/* ✅ 正确 —— 全部来自 token */
color: var(--td-brand-color);
font-size: var(--td-font-size-body-medium);
border-radius: var(--td-radius-medium);
```

**唯一例外**：布局尺寸（宽高、gap、padding）。这些可以用 4 的倍数自由组合，例如 `padding: 12px 16px; gap: 8px;`。

---

## R2. 颜色必须走语义层

token 分两层，**只准用语义层**：

| 层 | 例子 | 能不能用 |
|---|---|---|
| 语义层（basic 集合） | `--td-brand-color`、`--td-text-color-primary` | ✅ 只能用这个 |
| 底层色阶（color 集合） | `--td-brand-color-7`、`--td-gray-color-3` | ❌ 不许直接引用 |

原因：语义层会自动跟随 light/dark 模式，底层色阶不会。

**文本颜色对照表**

| 场景 | 用什么 |
|---|---|
| 标题、正文、数值 | `--td-text-color-primary` |
| 标签名、辅助说明 | `--td-text-color-secondary` |
| 输入框占位符 | `--td-text-color-placeholder` |
| 禁用态文字 | `--td-text-color-disabled` |
| 品牌色文字、链接按钮 | `--td-text-color-brand` |
| 深色/彩色底上的文字 | `--td-text-color-anti` |

---

## R3. 组件必须用库里的

**禁止**用 div + CSS 手搓一个长得像 Button 的东西。

- 库里有的 → 直接用，并写清用的是哪个变体
- 库里没有 → **走 R5 流程**，不许手搓替代品

判断"有没有"看 `03-components/components.json` 的 `sets` 键。

### 纯 HTML 原型里，组件表现为 `t-*` 类名

这是 R3 的落地方式，也是最容易糊弄的地方。**HTML 里必须用官方类名**，不能用自己起的名字。

```html
<!-- ❌ 禁止：自己起的名字，看着像但不是组件 -->
<div class="btn btn-primary">提交</div>
<div class="card">
  <div class="row"><span class="label">收款单位</span><span class="value">xxx</span></div>
</div>

<!-- ✅ 正确：官方类名 -->
<button class="t-button t-button--primary t-button--size-medium">
  <span class="t-button__content">提交</span>
</button>
<div class="t-cell-group">
  <div class="t-cell">
    <div class="t-cell__title"><span class="t-cell__title-text">收款单位</span></div>
    <div class="t-cell__note">xxx</div>
  </div>
</div>
```

**类名从哪来**：`03-components/classnames.json` 的 `allClasses`（303 个），从官方样式表逐组件提取。

**命名规则**：

| 类型 | 格式 | 例子 |
|---|---|---|
| 基础类 | `t-组件名` | `t-button`、`t-cell`、`t-tag` |
| 修饰符 | `t-组件名--变体` | `t-button--primary`、`t-tag--large` |
| 元素 | `t-组件名__元素` | `t-button__content`、`t-cell__title` |

**自查**：`check.js` 的 R3 规则会统计 `t-*` 类名占比，低于 15% 直接判不合格，等于 0 报「全是手搓的」。

**注意**：业务布局容器（页面骨架、区块标题、底部操作栏）允许自建类名，因为它们不是 TDesign 组件。但要和 `t-*` 区分开，命名上不要用 `t-` 前缀。

---

## R4. 组件变体必须显式声明

每个组件用法必须写明变体，不许只说"用个 Button"。

```markdown
<!-- ✅ 正确 -->
Button 按钮 · variant=base, theme=primary, size=medium, shape=rectangle

<!-- ❌ 错误 -->
一个主要按钮
```

```vue
<!-- ✅ 正确 -->
<t-button theme="primary" size="medium">提交</t-button>

<!-- ❌ 错误 -->
<t-button>提交</t-button>
```

### ⚠️ Figma 变体名 ≠ Vue API 名

这是最容易出错的地方。**Figma 里的变体属性是设计侧命名，Vue 代码的 props 是另一套**，不能直接照搬。

| 组件 | Figma 变体属性 | Vue prop | 差异 |
|---|---|---|---|
| 全部 | `prefixIcon` / `suffixIcon` | `icon` / `suffix` 插槽 | Figma 是布尔，Vue 是插槽 |
| Button | `theme=text` | **无** | Vue 的 `theme` 只有 `default/primary/danger/light` |
| Button | `variant=ghost` | **无** | ghost 是独立布尔 prop：`:ghost="true"` |
| Button | `size=extraSmall` | `size="extra-small"` | 驼峰 → 连字符 |
| Button | `press=true` | **无** | 仅设计态的按下效果预览 |
| Input | `disable=true` | `disabled` | 少了 d |
| Input | `label=true` | `label` 插槽 | Figma 是布尔，Vue 用插槽 |
| Textarea | `lable=true` | `label` | Figma 里拼错了，Vue 是正确的 label |
| Textarea | `Indicator=true` | `indicator` | 首字母大小写 |

**处理原则**：

- 给 Figma 用的 → 照 Figma 变体名，见 `03-components/components.json`
- 给 Vue 用的 → 查 [官方 API 文档](https://tdesign.tencent.com/mobile-vue/components/button?tab=api)，**不要从 Figma 变体名反推**
- 拿不准的 prop → 查文档，不许猜

**必查的几个官方文档**：

| 组件 | 地址 |
|---|---|
| Button | `https://tdesign.tencent.com/mobile-vue/components/button?tab=api` |
| Input | `https://tdesign.tencent.com/mobile-vue/components/input?tab=api` |
| Textarea | `https://tdesign.tencent.com/mobile-vue/components/textarea?tab=api` |
| Cell | `https://tdesign.tencent.com/mobile-vue/components/cell?tab=api` |
| Tag | `https://tdesign.tencent.com/mobile-vue/components/tag?tab=api` |
| NavBar | `https://tdesign.tencent.com/mobile-vue/components/navbar?tab=api` |
| Steps | `https://tdesign.tencent.com/mobile-vue/components/steps?tab=api` |
| Dialog | `https://tdesign.tencent.com/mobile-vue/components/dialog?tab=api` |
| Toast | `https://tdesign.tencent.com/mobile-vue/components/toast?tab=api` |

---

## R4b. Vue 技术栈说明

**TDesign Vue Next 和 Element Plus 是两个完全独立的产品，没有任何从属关系。**

| 项 | TDesign Vue Next | Element Plus |
|---|---|---|
| 出品方 | 腾讯 | 饿了么 |
| 组件前缀 | `<t-*>` | `<el-*>` |
| 设计语言 | TDesign | Element Design |
| 仓库 | `Tencent/tdesign-vue-next` | `element-plus/element-plus` |

**不要**说"Element Plus 风格的 TDesign"——没这种东西。两者的视觉和 API 都不同。

### 本项目用哪个包

TDesign 有多个 Vue 包，**移动端必须用 mobile 版**：

| 包名 | 用途 | 本工具包是否适用 |
|---|---|---|
| `tdesign-mobile-vue` | **移动端**（375 宽） | ✅ **用这个** |
| `tdesign-vue-next` | 桌面端 | ❌ 组件尺寸和布局都不对 |

```bash
npm i tdesign-mobile-vue
```

```js
// main.js
import TDesign from 'tdesign-mobile-vue';
import 'tdesign-mobile-vue/es/style/index.css';

app.use(TDesign);
```

> 注：早期 TDesign 的移动端 Vue 版本包含在 `tdesign-vue-next` 里，后拆分为独立包 `tdesign-mobile-vue`。本工具包基于 Figma 的 **TDesign for mobile** 文件，对应 `tdesign-mobile-vue`。

---


## R5. 缺组件 → 标记 + 阻塞（核心规则）

发现组件库没有你要的东西时，**按这个顺序做，不许跳步**：

### 第 1 步：先确认真的没有

查 `03-components/components.json`，再用下面三种组合方式试着拼：

1. **组件拼装** —— 用现有组件嵌套能不能实现？
   例：附件列表 = `Upload` + `Cell`
2. **变体组合** —— 是不是某个变体的某个参数没试到？
   例：`Tag` 有 `closable=true` 变体，不需要自己画关闭按钮
3. **布局替代** —— 换个信息组织方式能不能不用它？
   例：没有"横向时间轴"，改用 `Steps layout=vertical`

**只有三种都试过还不行，才算缺口。**

### 第 2 步：产出代码里的标记

```html
<!-- 🚧 GAP-001 开始：日期区间选择器（组件库无） -->
<div class="td-gap" data-gap="GAP-001">
  <span class="td-gap__label">🚧 待 UI 补设计</span>
  <div class="td-gap__placeholder">日期区间选择器</div>
</div>
<!-- 🚧 GAP-001 结束 -->
```

```vue
<!-- 🚧 GAP-001 开始：日期区间选择器（组件库无） -->
<div class="td-gap" data-gap="GAP-001">
  <span class="td-gap__label">🚧 待 UI 补设计</span>
  <div class="td-gap__placeholder">日期区间选择器</div>
</div>
<!-- 🚧 GAP-001 结束 -->
```

配套样式（每个项目复制一次，不许改）：

```css
.td-gap {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 88px;
  padding: 16px;
  background: repeating-linear-gradient(
    45deg,
    rgba(237, 123, 47, 0.04),
    rgba(237, 123, 47, 0.04) 8px,
    transparent 8px,
    transparent 16px
  );
  border: 1px dashed var(--td-warning-color);
  border-radius: var(--td-radius-medium);
}
.td-gap__label {
  font-size: var(--td-font-size-body-small);
  color: var(--td-warning-color);
  font-weight: 600;
}
.td-gap__placeholder {
  font-size: var(--td-font-size-body-small);
  color: var(--td-text-color-placeholder);
  text-align: center;
}
```

### 第 3 步：写进 UI-REQUEST.md

在页面输出目录建 `UI-REQUEST.md`，一个缺口一条，模板见 `05-gaps/GAPS.md`。

### 第 4 步：在最终回复里点名

产出完成后，回复里必须有这一段：

```markdown
## 🚧 需要 UI 协助（2 项）

| 编号 | 位置 | 缺什么 | 影响 |
|---|---|---|---|
| GAP-001 | 筛选区 | 日期区间选择器 | 该区域当前是占位块，无法交互 |

补齐后需重新生成本页面。
```

**不许**：不说、轻描淡写、或者自己画个差不多的糊上去。

---

## R6. 禁止的"糊弄"行为

以下行为一律算违规：

| 行为 | 为什么不行 |
|---|---|
| 用 `<input type="date">` 冒充日期选择器 | 浏览器原生控件，与 TDesign 视觉完全不兼容 |
| 用 `Select` 冒充"多选 + 搜索 + 分组" | 交互能力差太远，用户会以为是 bug |
| 用 `Cell` 拼表单字段行 | TDesign Mobile 的 Cell 没有右侧 value 位，必须用 `Input` |
| 自己画 SVG 图标 | 库里有 2364 个图标，没有的就标缺口（详见 `03-components/ICONS.md`） |
| 用 emoji 当图标 | 同上 |
| 猜图标名（`icon-plus`、`icon_delete`） | 图标名没有统一前缀，猜必错。查 `ICONS.md` 第四节 |
| "简化"设计：把两栏砍成一栏、把图表换成数字 | 这是改需求，不是实现需求 |
| 写 `TODO` 代替实现 | 要么实现，要么标 🚧 |

### 图标专项要求（R6 补充）

图标是最容易做错的地方，单独说明：

1. **只能用库里的名字**，查 `03-components/ICONS.md` 第四节「业务场景速查」
2. **不许自绘 SVG**，不许用 emoji（🚀 ⚡ 📄），不许用 Unicode 符号（▢ ◎ ▤）
3. **尺寸在代码里用 `size` 属性控制** —— 图标在 Figma 里都是 16×16，但代码里可以任意放大，矢量不糊
4. **文件类型图标按扩展名映射**，对照表见 `ICONS.md` 或 `components.json` 的 `icons.fileTypeMap`
5. **同一页面内线条版和填充版不混用**
6. 找不到图标时：换同义词搜 → 查分类 → 还是没有就标 🚧

---

## R7. 移动端硬性规格

| 项 | 要求 |
|---|---|
| 设计宽度 | 375px |
| 触控区域 | 任何可点击元素 **≥ 44×44px** |
| 正文字号 | ≥ 12px（`--td-font-size-body-small`） |
| 底部固定栏 | `padding-bottom: calc(12px + env(safe-area-inset-bottom))` |
| 滚动容器 | `overscroll-behavior-y: contain` |
| 禁止 | `scrollIntoView`（会破坏父级滚动） |
| 禁止 | hover 作为唯一反馈（微信内置浏览器没有 hover） |

---

## R8. 中文排版

- 行高：正文 1.7–1.9，标题 1.25–1.4
- 中英文、中文与数字之间留空格：`使用 Vue 构建`、`共 128 条`
- 标点全角：，。：「」
- **中文不用斜体**（没有真斜体），要强调用字重或颜色
- 段落不首行缩进

---

## R9. 产出结构

```
output/<页面名>/
├── index.html           # 可交互原型（单文件，无外部依赖）
├── vue/
│   ├── <PageName>.vue   # 页面主文件
│   └── README.md        # 依赖的 TDesign 组件和版本
└── UI-REQUEST.md        # 缺口清单（没有缺口也要写：无）
```

### HTML 原型要求

- 单文件，不引 CDN（微信内打开要能跑）
- 必须实现：默认态、空态、加载态、错误态、禁用态
- 主流程能点通
- 桌面预览用 375×812 手机壳，≤460px 全屏铺满 `100dvh`

### Vue 要求

- 用 **`tdesign-mobile-vue`**（TDesign 官方移动端 Vue 组件库）：`<t-button>`、`<t-input>`、`<t-cell>` 等
- prop 必须查官方 API 文档确认，**不许从 Figma 变体名反推**（见 R4 的对照表）
- 样式一律用 TDesign 的 CSS 变量，不写死色值
- 必须能直接 `npm i tdesign-mobile-vue` 后跑起来
- **不要**混入 Element Plus 的任何东西（`<el-*>` 标签、`el-` 类名、Element 的色板）

```vue
<!-- ✅ 正确 -->
<script setup>
import { ref } from 'vue';
const amount = ref('');
const canSubmit = ref(false);
</script>

<template>
  <t-navbar title="支付申请" left-arrow />
  <t-cell-group>
    <t-input label="收款单位" placeholder="请选择" />
  </t-cell-group>
  <t-button theme="primary" block :disabled="!canSubmit">提交</t-button>
</template>

<style scoped>
.page {
  min-height: 100dvh;
  background: var(--td-bg-color-page);
  padding-bottom: calc(16px + env(safe-area-inset-bottom));
}
</style>
```

---

## R10. 交付前自检

产出前逐条过：

- [ ] 所有颜色都来自 `tokens.json` 的语义层，没有硬编码色值
- [ ] 所有字号、圆角都来自 token
- [ ] 所有可点击元素 ≥ 44×44px
- [ ] 每个组件都写明了变体
- [ ] 缺口全部标了 🚧，并写进 `UI-REQUEST.md`
- [ ] 最终回复里有"需要 UI 协助"章节
- [ ] 中文排版符合 R8
- [ ] 没有 `scrollIntoView`
- [ ] 没有 emoji 当图标
- [ ] HTML 能离线打开，不依赖任何 CDN
