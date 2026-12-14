# UI 协助需求 · 新建付款申请页

> 生成时间：2026-12-14
> 设计稿：`output/form-page/index.html`
> 依据：tdesign-ai-kit `05-gaps/GAPS.md`

## 缺口清单

### 🔴 GAP-001 · 大字号金额输入（阻塞）

- **位置**：页面顶部「本次申请金额」
- **需求描述**：需要输入金额的大号输入框，32px Semibold，带 ¥ 前缀，下方实时显示中文大写
- **当前临时实现**：`amount-field` 自建容器 + 原生 `<input>`，字号 32px
- **为什么没做**：TDesign `Input` 最高 16px（`body-large`），没有大字号金额组件
- **建议交付物**：`Amount` 组件，含默认/聚焦/错误/禁用四态，支持小数点后两位限制
- **优先级**：🔴 阻塞（金额是核心输入，视觉和交互都需要规范）

### 🔴 GAP-002 · 上传入口（阻塞）

- **位置**：页面底部「附件」区
- **需求描述**：点击选择文件、支持多选、显示已上传缩略图
- **当前临时实现**：`t-upload__item` + `t-upload__item--add` 自建上传按钮
- **为什么没做**：`Upload` 组件只有 List / Grid 两种结果的展示样式，没有「上传入口」的点击态和拖拽态
- **建议交付物**：Upload 的「添加」态设计（86×86 或 76×76 方形虚线框 + 加号 + 文案）
- **优先级**：🔴 阻塞

### 🟡 GAP-003 · 表单校验错误态（降级）

- **位置**：收款单位、收款账号、金额、付款事由
- **需求描述**：必填未填时红色边框 + 下方红字提示
- **当前临时实现**：`t-input--error` 改文字颜色，`t-input__tips` 显示错误文案
- **为什么没做**：官方 `Input` 的 `t-input--error` 只改边框，没有配套的 tips 样式规范
- **建议**：确认「错误态」的完整视觉（边框色、图标、间距、tips 位置）
- **优先级**：🟡 降级

## 已用拼装方案处理的地方

| 位置 | 库里没有 | 我的处理 | 需确认 |
|---|---|---|---|
| 页面骨架 | 无「页面容器」组件 | `page` / `page__scroll` flex 布局 | — |
| 区块标题 | 无「▍标题」组件 | 3×14 竖线 + `title-small`，右侧 hint | 竖线规格 |
| 选择器面板 | `Picker` 是滚轮式，这里要的是列表选择 | `t-popup` + 自建 `popup-option` | 是否要专门的 Select/ListPicker |
| 款项性质 | `CheckTag` 有 checked 变体 | 用 `t-tag` + `t-tag--checked` 类名 | 是否必须用 CheckTag |
| 附件名/大小 | `Upload` 没有文件名的类名 | `upload-name` / `upload-size` 自建 | — |
| 底部合计栏 | 无「合计+按钮」容器 | `bottom-bar` 自建 | — |

## 需要 UI 确认的三件事

### 1. 选择器用哪种形态

当前用 Popup + 列表（微信/支付宝风格）。

TDesign 的 `Picker` 是**滚轮式**（底部三列滚动），适合选项少且固定。但收款单位这种「需要搜索 + 显示副信息」的场景，滚轮不合适。

**请确认**：
- 收款单位/银行这种，是否走「搜索 + 列表」弹层（当前方案）？
- 结算方式（只有 3 个选项），是否改用滚轮 Picker 更标准？

### 2. 金额上限和小数位

当前允许任意位数。

**请确认**：是否需要限制单笔上限？小数是否固定两位？

### 3. 附件区尺寸

当前 76×76，一行 4 个（3 个文件 + 1 个上传按钮）。

**请确认**：这个尺寸和间距是否符合预期？

## 组件使用清单

| 组件 | 官方类名 | 用途 | 数量 |
|---|---|---|---|
| NavBar | `t-navbar__content` / `__left` / `__center` / `__right` / `__left-arrow` | 顶部导航 | 1 |
| Cell | `t-cell` / `__title` / `__title-text` / `__note` / `__right` | 选择器行 | 5 |
| Input | `t-input` / `__wrap` / `__label` / `__content` / `__control` | 文本输入行 | 6 |
| Tag | `t-tag` / `--light` / `--default` / `--round` / `--checked` / `__text` | 款项性质 | 5 |
| Textarea | `t-textarea` / `__label` / `__wrapper` / `__indicator` | 付款事由 | 1 |
| Upload | `t-upload__item` / `--add` / `__add-icon` | 附件缩略图 | 4 |
| Popup | `t-popup` / `__content` / `__close` | 选择器面板 | 1 |
| Button | `t-button` / `--primary` / `--size-medium` / `--disabled` / `__content` | 提交 | 1 |
| Toast | `t-toast` / `__text` | 操作反馈 | 1 |

## Token 使用

全部走 `var(--td-*)`。

## 自查结果

```
R1  无硬编码色值                    ✅
R2  变量全部已定义                  ✅
R3  TDesign 类名占比达标            ✅
R4  组件变体均已声明                ✅
R5  UI-REQUEST.md 已交代            ✅
R6  未发现替代品/emoji              ✅
R7  未使用 scrollIntoView           ✅
R4b 未混用 Element Plus             ✅
R11 图标 path 全部来自官方包        ✅
```

## 补充说明

`t-popup__mask` 和 `popup-mask` 是自建类名，因为官方 Popup 的遮罩层没有独立类名（用 `t-popup` 自身做遮罩）。
