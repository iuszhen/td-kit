# UI 协助需求 · 付款单列表页

> 生成时间：2026-12-14
> 设计稿：`output/list-page/index.html`
> 依据：tdesign-ai-kit `05-gaps/GAPS.md`

## 缺口清单

### 🟢 GAP-007 · 列表项金额的排版权重（建议）

- **位置**：列表项右侧金额
- **当前实现**：`title-medium`（16px Semibold），自建 `cell-amount` 类
- **为什么算缺口**：`Cell` 的 `__note` 没有「金额」这个语义，也没有配套的字号规范
- **建议**：确认列表页金额是否统一用 16px Semibold，还是按金额大小分级
- **优先级**：🟢 建议

## 已用拼装方案处理的地方

| 位置 | 库里没有 | 我的处理 | 需确认 |
|---|---|---|---|
| 页面容器 | 无「页面骨架」组件 | `page` / `page__scroll` flex 布局 | — |
| 状态筛选条 | 无「筛选条」组件 | `filter-bar` 容器 + `t-tag--checked` 做选中态 | 是否该用 `DropdownMenu` |
| 列表项金额 | `Cell` 无金额语义 | 自建 `cell-amount` 类 | 见上 |
| 空态图标 | `Empty` 有 `__icon` 但没给默认图 | 用官方 `file` path 放大到 48px | 是否要专属空态插画 |

## 需要 UI 确认的两件事

### 1. 筛选用 CheckTag 还是 DropdownMenu

当前用横向滚动的 CheckTag（4 个还能接受）。

如果筛选项会超过 5 个，横滑体验会变差。

**请确认**：列表页筛选，超过多少个之后改用 `DropdownMenu`？

### 2. 列表项要不要显示更多字段

当前每项显示：单号 + 收款单位 + 时间 + 金额 + 状态。

**请确认**：是否需要加「申请部门」「款项性质」等字段？加了之后要用两行 description 还是换布局？

## 组件使用清单

| 组件 | 官方类名 | 用途 | 数量 |
|---|---|---|---|
| NavBar | `t-navbar__content` / `__left` / `__center` / `__right` | 顶部导航 | 1 |
| Tag | `t-tag` / `--light` / `--default` / `--round` / `--checked` / `--warning` / `--success` / `--danger` / `__text` | 筛选项 + 状态 | 4 + N |
| Cell | `t-cell` / `__title` / `__title-text` / `__description` / `__description-text` / `__note` / `__right` | 列表项 | 5 |
| Empty | `t-empty` / `__icon` / `__description` | 空态 | 1 |

## Token 使用

全部走 `var(--td-*)`，共 26 个变量，无硬编码色值。

## 自查结果

```
R1  无硬编码色值               ✅
R2  用 26 个变量全部已定义      ✅
R3  42 个 TDesign 类名，占比 88%  ✅
R4  组件变体均已声明            ✅
R5  UI-REQUEST.md 已交代        ✅
R6  未发现替代品/emoji          ✅
R7  未使用 scrollIntoView       ✅
R4b 未混用 Element Plus         ✅
R11 图标 path 全部来自官方包    ✅
```

## 说明

列表项用 `Cell` 的 `__title` + `__description` 承载左侧多行信息，`__note` 承载右侧金额和状态，`__right` 放箭头。

这个组合能覆盖大部分列表场景，但 `__note` 里塞两行（金额 + 标签）属于扩展用法，需要 UI 确认是否可接受。
