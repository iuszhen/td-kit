# UI 协助需求 · 支付申请详情页

> 生成时间：2026-12-14
> 设计稿：`output/detail-page/index.html`
> 依据：tdesign-ai-kit `05-gaps/GAPS.md`

## 缺口清单

### 🟡 GAP-006 · 状态横条（降级）

- **位置**：页面顶部金额区右上角的状态标签
- **需求描述**：需要展示「待审批 / 已同意 / 已驳回」等状态
- **当前实现**：用 `t-tag t-tag--light t-tag--warning t-tag--large t-tag--round`
- **为什么算缺口**：`Tag` 最大 28px（large），作为页面主状态标识偏轻；`Result` 是整页结果组件，太重。中间态没有现成组件
- **建议**：如果只是标签级状态，当前方案可用；如果要更醒目的横条，需要 UI 出组件
- **优先级**：🟡 降级（能顶，但视觉分量可能不够）

## 已用拼装方案处理的地方

| 位置 | 库里没有 | 我的处理 | 需确认 |
|---|---|---|---|
| 页面容器 | 无「页面骨架」组件 | `page` / `page__scroll` 自建，flex 布局 | 是否引入统一布局组件 |
| 区块标题 | 无「▍标题」组件 | 3×14 竖线 + `title-small` 文字 | 竖线长度和圆角 |
| 金额卡 | 无大字号金额展示组件 | `amount-card` 自建，32px Semibold | 见下方说明 |
| 附件列表 | `Upload` 只做上传结果展示，没有只读列表 | `file-item` 自建 + 官方 `file-image`/`file-pdf` 图标 | 是否需要「附件卡片」组件 |
| 底部操作栏 | 无「操作栏」容器组件 | `bottom-bar` 自建，三个 `t-button` | 按钮宽度比例 |
| Dialog 遮罩 | 官方类名中没有遮罩层 | `dialog-wrap` 自建（属布局容器） | — |

## 需要 UI 确认的三件事

### 1. 金额展示区（GAP-001 相关）

当前用 32px Semibold 自建。TDesign `Input` 最高 16px，没有大字号金额组件。

**请确认**：详情页的只读金额是否也需要统一规格？如果要，建议出一个 `Amount` 展示组件（含大/中/小三档）。

### 2. 信息行用 Cell 还是 Input

当前用 `t-cell` + `t-cell__note`（右对齐值）。

**发现的问题**：`t-cell__note` 在官方样式里是 `flex: 1 1 auto` + 右对齐，设计意图偏「放图标/徽标」，但用来放文本值视觉上可行。

**请确认**：TDesign 移动端官方推荐哪种？如果推荐 `Input readonly`，我改成那个。

### 3. 审批进度的连接线

当前 `t-step-item__line` 用绝对定位画 2px 横线。

**请确认**：官方 Steps 组件的连接线是什么规格（粗细、颜色、与圆点的间距）？

## 组件使用清单

| 组件 | 官方类名 | 用途 | 数量 |
|---|---|---|---|
| NavBar | `t-navbar__content` / `__left` / `__center` / `__right` / `__left-arrow` | 顶部导航 | 1 |
| Cell | `t-cell` / `__title` / `__title-text` / `__note` | 信息行 | 15 |
| Tag | `t-tag` / `--light` / `--warning` / `--success` / `--large` / `--round` / `__text` | 状态标签 | 2 |
| Steps | `t-steps` / `t-step-item` / `__dot` / `__line` / `__content` / `__title` / `__description` | 审批进度 | 3 |
| Avatar | `t-avatar` | 审批人头像 | 1 |
| Button | `t-button` / `--primary` / `--default` / `--light` / `--size-medium` / `__content` | 底部操作 | 3 |
| Dialog | `t-dialog` / `__header` / `__body` / `__body-text` / `__footer` / `__button` | 二次确认 | 1 |
| Toast | `t-toast` / `--with-text` / `__text--row` | 操作反馈 | 1 |

## Token 使用

全部走 `var(--td-*)`，共 34 个变量，无硬编码色值。

## 自查结果

```
R1  无硬编码色值          ✅
R2  用 34 个变量全部已定义  ✅
R3  133 个 TDesign 类名，占比 73%  ✅
R4  组件变体均已声明       ✅
R6  未发现替代品/emoji     ✅
R7  未使用 scrollIntoView  ✅
R4b 未混用 Element Plus    ✅
R11 未发现自绘图标 SVG     ✅
```
