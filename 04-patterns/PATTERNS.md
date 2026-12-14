# PATTERNS — 常见页面模式

每个模式都是「已验证可用的组件组合」。拼页面时先在这里找，找不到再自己组。

**注意**：这里只写组件组合方式，不写具体色值——色值一律回 `02-tokens/tokens.css`。

---

## P1 · 标准页面骨架

移动端页面基本都是这个结构。

```html
<div class="page">
  <header class="page__nav"><!-- NavBar 导航栏 --></header>
  <main class="page__scroll"><!-- 内容 --></main>
  <footer class="page__bar"><!-- Button 组合，可选 --></footer>
</div>
```

```css
.page {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  background: var(--td-bg-color-page);
}
.page__nav { flex-shrink: 0; }
.page__scroll {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  padding-bottom: calc(var(--td-space-l) + env(safe-area-inset-bottom, 0px));
}
.page__bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: var(--td-space-m);
  padding: var(--td-space-m) var(--td-space-l);
  padding-bottom: calc(var(--td-space-m) + env(safe-area-inset-bottom, 0px));
  background: var(--td-bg-color-container);
  border-top: 1px solid var(--td-component-stroke);
}
```

| 部位 | 组件 | 变体 |
|---|---|---|
| 导航 | NavBar 导航栏 - H5 | title=true, leftArrow=true, size=default, type=middle |
| 底部操作 | Button 按钮 | 见 P2 |

---

## P2 · 底部操作栏的三种布局

### 2.1 主次双按钮

```
[  取消  ]  [        确认        ]
  40%              60%
```

```html
<footer class="page__bar">
  <button class="btn btn--outline">取消</button>
  <button class="btn btn--primary">确认</button>
</footer>
```

```css
.btn {
  height: 44px;
  border-radius: var(--td-radius-medium);
  font-family: var(--td-font-family);
  font-size: var(--td-font-size-title-small);
  font-weight: var(--td-font-weight-regular);
  border: 1px solid transparent;
  cursor: pointer;
  transition: opacity .15s;
}
.btn:active { opacity: .8; }

.btn--outline {
  flex: 2;
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  border-color: var(--td-component-border);
}
.btn--primary {
  flex: 3;
  background: var(--td-brand-color);
  color: var(--td-text-color-anti);
}
.btn--danger {
  flex: 3;
  background: var(--td-error-color);
  color: var(--td-text-color-anti);
}
.btn--disabled {
  background: var(--td-brand-color-disabled);
  cursor: not-allowed;
}
```

### 2.2 三按钮（一致、一致、主操作）

```
[退回]  [转交]  [        同意        ]
 84px    84px          剩余
```

### 2.3 左侧信息 + 右侧按钮

```html
<footer class="page__bar">
  <div class="bar__info">
    <span class="bar__label">合计金额</span>
    <span class="bar__amount">¥ 20,582.52</span>
  </div>
  <button class="btn btn--primary">提交</button>
</footer>
```

---

## P3 · 信息展示行（★ 最常用，也最容易做错）

**只能用 `Input`，不能用 `Cell`。** Cell 没有右侧 value 位。

```html
<div class="card">
  <div class="row">
    <span class="row__label">收款单位</span>
    <span class="row__value">湛江市龙源电力科技有限公司</span>
  </div>
  <div class="row">
    <span class="row__label">收款银行</span>
    <span class="row__value">Test_芬兰银行</span>
  </div>
</div>
```

```css
.card {
  background: var(--td-bg-color-container);
}
.row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--td-space-l);
  min-height: 56px;
  padding: var(--td-space-m) var(--td-space-l);
  position: relative;
}
.row + .row::before {
  content: '';
  position: absolute;
  left: var(--td-space-l);
  right: var(--td-space-l);
  top: 0;
  height: 1px;
  background: var(--td-component-stroke);
  transform: scaleY(.5);
}
.row__label {
  flex-shrink: 0;
  font-size: var(--td-font-size-body-medium);
  line-height: var(--td-line-height-body-medium);
  color: var(--td-text-color-secondary);
}
.row__value {
  text-align: right;
  font-size: var(--td-font-size-body-medium);
  line-height: var(--td-line-height-body-medium);
  color: var(--td-text-color-primary);
  word-break: break-word;
}
```

| 对应组件 | 变体 |
|---|---|
| Input 输入框 | layout=horizontal, label=true, align=right, suffix=false |
| 带跳转 | 同上，suffix=true |

---

## P4 · 区块标题

组件库没有，用布局实现（不算缺口）。

```html
<h2 class="section-title">收款信息</h2>
```

```css
.section-title {
  display: flex;
  align-items: center;
  gap: var(--td-space-s);
  margin: 0;
  padding: var(--td-space-xl) var(--td-space-l) var(--td-space-s);
  font-size: var(--td-font-size-title-small);
  line-height: var(--td-line-height-title-small);
  font-weight: var(--td-font-weight-semibold);
  color: var(--td-text-color-primary);
}
.section-title::before {
  content: '';
  width: 3px;
  height: 14px;
  border-radius: var(--td-radius-small);
  background: var(--td-brand-color);
  flex-shrink: 0;
}
```

---

## P5 · 表单字段

```html
<label class="field">
  <span class="field__label">
    <span class="field__required">*</span>付款事由
  </span>
  <input class="field__input" placeholder="请填写付款事由" maxlength="100">
  <span class="field__count">0 / 100</span>
</label>
```

```css
.field {
  display: flex;
  flex-direction: column;
  gap: var(--td-space-xs);
  padding: var(--td-space-m) var(--td-space-l);
  position: relative;
}
.field__label {
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: var(--td-font-size-body-small);
  line-height: var(--td-line-height-body-small);
  color: var(--td-text-color-secondary);
}
.field__required { color: var(--td-error-color); }
.field__input {
  width: 100%;
  min-height: 44px;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  font-family: var(--td-font-family);
  font-size: var(--td-font-size-body-large);
  line-height: var(--td-line-height-body-large);
  color: var(--td-text-color-primary);
}
.field__input::placeholder {
  color: var(--td-text-color-placeholder);
}
.field__count {
  align-self: flex-end;
  font-size: var(--td-font-size-body-small);
  color: var(--td-text-color-placeholder);
}

/* 错误态 */
.field--error .field__label { color: var(--td-error-color); }
.field--error .field__input { color: var(--td-error-color); }
.field__error {
  font-size: var(--td-font-size-body-small);
  color: var(--td-error-color);
}
```

| 场景 | 组件 |
|---|---|
| 单行输入 | Input 输入框 label=true, align=left |
| 多行输入 | Textarea 多行文本框 lable=true, Indicator=true |
| 选择项 | Picker / Cascader / DateTimePicker |
| 多选筛选项 | CheckTag |
| 开关 | Switch |

---

## P6 · 列表页

```html
<ul class="list">
  <li class="list-item">
    <div class="list-item__main">
      <span class="list-item__title">订单号 20261214001</span>
      <span class="list-item__desc">2026-12-14 15:17 · 服务款项</span>
    </div>
    <span class="list-item__aside">
      <span class="tag tag--success">已完成</span>
    </span>
  </li>
</ul>
```

| 部分 | 组件 |
|---|---|
| 列表项 | Cell 单元格 arrow=true, description=true |
| 状态 | Tag 标签 variant=light, size=large, shape=round |
| 空态 | Empty 空状态 |
| 加载 | Skeleton theme=cell ×3 |

---

## P7 · 状态标签配色

| 状态 | Tag 变体 |
|---|---|
| 进行中 / 已通过 | variant=light, theme=success |
| 待处理 / 待审批 | variant=light, theme=warning |
| 已驳回 / 已失败 | variant=light, theme=danger |
| 信息 / 中性 | variant=light, theme=default |
| 需强调 | variant=dark, theme=对应色 |

尺寸一律 `size=large, shape=round`（small 只有 16px 高，太小）。

---

## P8 · 底部弹出面板（Sheet）

组件库没有完整的 BottomSheet，用 Popup 或自绘容器。

```html
<div class="sheet-mask" hidden></div>
<div class="sheet" hidden>
  <div class="sheet__grab"></div>
  <div class="sheet__head">
    <h3 class="sheet__title">选择收款单位</h3>
    <button class="sheet__close" aria-label="关闭">✕</button>
  </div>
  <div class="sheet__body"><!-- 内容 --></div>
</div>
```

```css
.sheet-mask {
  position: fixed;
  inset: 0;
  background: var(--td-mask-active);
  z-index: 100;
}
.sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  max-height: 80dvh;
  display: flex;
  flex-direction: column;
  background: var(--td-bg-color-container);
  border-radius: var(--td-radius-extralarge) var(--td-radius-extralarge) 0 0;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  z-index: 101;
  transform: translateY(100%);
  transition: transform .3s cubic-bezier(.22, .61, .36, 1);
}
.sheet[data-open="true"] { transform: translateY(0); }
.sheet__grab {
  width: 36px;
  height: 4px;
  margin: var(--td-space-s) auto 0;
  border-radius: var(--td-radius-round);
  background: var(--td-text-color-watermark);
  flex-shrink: 0;
}
.sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--td-space-m) var(--td-space-xl);
  flex-shrink: 0;
}
.sheet__title {
  margin: 0;
  font-size: var(--td-font-size-title-medium);
  font-weight: var(--td-font-weight-semibold);
}
.sheet__body {
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-bottom: var(--td-space-l);
}
```

**注意**：这是布局容器，不算缺口；但要在 `UI-REQUEST.md` 里注明「用了自绘 Sheet 容器」。

---

## P9 · 可选项列表（Sheet 内）

```html
<button class="opt" data-selected="true">
  <span class="opt__main">
    <span class="opt__name">湛江市龙源电力科技有限公司</span>
    <span class="opt__sub">Test_芬兰银行 · 123456789</span>
  </span>
  <span class="opt__check"><!-- 勾选图标 --></span>
</button>
```

```css
.opt {
  display: flex;
  align-items: center;
  gap: var(--td-space-m);
  width: 100%;
  padding: var(--td-space-m) var(--td-space-xl);
  border: none;
  background: none;
  font-family: var(--td-font-family);
  text-align: left;
  cursor: pointer;
  position: relative;
}
.opt::after {
  content: '';
  position: absolute;
  left: var(--td-space-xl);
  right: var(--td-space-xl);
  bottom: 0;
  height: 1px;
  background: var(--td-component-stroke);
  transform: scaleY(.5);
}
.opt:last-child::after { display: none; }
.opt:active { background: var(--td-bg-color-container-hover); }
.opt__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.opt__name {
  font-size: var(--td-font-size-body-medium);
  color: var(--td-text-color-primary);
}
.opt__sub {
  font-size: var(--td-font-size-body-small);
  color: var(--td-text-color-secondary);
}
.opt[data-selected="true"] .opt__name { color: var(--td-brand-color); }
```

---

## P10 · 页面状态全覆盖

任何页面必须实现这五个状态，缺一不可：

| 状态 | 实现 |
|---|---|
| 默认 | 正常内容 |
| 加载中 | `Skeleton` 或 `Loading` |
| 空数据 | `Empty` |
| 错误 | `Result theme=error` 或 `Message` |
| 禁用 | 组件 `disabled=true` 变体 |

---

## P11 · 可交互原型的必备交互

HTML 原型不是静态图，以下交互必须能点：

- [ ] 底部按钮有点击反馈（`transform: scale(.96)` 或 `opacity: .8`）
- [ ] 弹层能打开 / 关闭（点遮罩关、点关闭按钮关）
- [ ] 表单能输入，错误态能触发
- [ ] 选择器能选中，选中后值回填到页面上
- [ ] Toast 能弹出并自动消失（1.5-2s）
- [ ] Esc 键能关闭弹层
- [ ] 弹层打开时 body 不滚动
