# 示例：付款单列表页

这是一个**合规样板**。AI 产出页面时，可以参照这个文件的写法和详略程度。

---

## 需求（模拟用户输入）

```
做一个付款单列表页，375 宽。

结构：
1. 顶部导航，标题「付款单」，右侧「新建」文字按钮
2. 状态筛选：全部 / 待审批 / 已通过 / 已驳回
3. 列表项：单号、收款单位、时间、金额、状态标签
4. 空态：没有数据时显示

交互：点筛选切换列表内容。
```

---

## 产出说明

### 用了哪些组件

| 部位 | 组件 | 变体 |
|---|---|---|
| 导航栏 | NavBar 导航栏 - H5 | title=true, leftArrow=false, size=default, type=middle |
| 筛选项 | CheckTag 可选标签 | variant=light, size=large, shape=square, checked 切换 |
| 列表项容器 | Cell 单元格 | arrow=false, bordered=false |
| 状态标签 | Tag 标签 | variant=light, size=large, shape=round（按状态换 theme） |
| 空态 | Empty 空状态 | description=true |

### 用了哪些 token

全部从 `02-tokens/tokens.css` 取，没有硬编码：

| 用途 | 变量 |
|---|---|
| 页面底 | `--td-bg-color-page` |
| 卡片底 | `--td-bg-color-container` |
| 分割线 | `--td-component-stroke` |
| 主文字 | `--td-text-color-primary` |
| 次文字 | `--td-text-color-secondary` |
| 品牌色 | `--td-brand-color` |
| 成功/警告/错误 | `--td-success-color` / `--td-warning-color` / `--td-error-color` |
| 字号 | `--td-font-size-body-medium` / `-body-small` / `-mark-large` / `-title-medium` |
| 圆角 | `--td-radius-medium` / `-round` |

### 覆盖了哪些状态

| 状态 | 是否实现 |
|---|---|
| 默认（有数据） | ✅ |
| 空数据 | ✅ 筛「已驳回」以外的空组合可看到 |
| 加载中 | ❌ 示例未做，实际页面必须补 Skeleton |
| 错误 | ❌ 示例未做，实际页面必须补 |
| 禁用 | ❌ 无禁用元素，不涉及 |

### 缺口

**无。** 所有元素都用现有组件实现。

---

## 这个示例示范了什么

1. **没有硬编码色值** —— 全部 `var(--td-*)`
2. **没有自造组件** —— 每个部位都对应到 components.json 里的真实组件
3. **没有 emoji 当图标** —— 空态用的是占位符 ▢，真实项目应换成 `Icons` 里的 `file-unknown`
4. **移动端规格达标** —— 触控区 ≥44px，底部安全区留白
5. **UI-REQUEST.md 明确写"无"** —— 没有缺口也要交代，不能让读者猜

---

## 已知不足（示例刻意保留，供对照）

- 空态图标用了 ▢ 占位，真实项目应该用 `05-gaps` 里说的图标组件
- 没做加载态和错误态，实际页面按 `04-patterns/PATTERNS.md` P10 必须补
- 筛选用了 `overflow-x: auto` 横滑，如果筛选项超过 5 个要考虑换 DropdownMenu
