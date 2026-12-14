# 入口提示词

把下面这段话 + `tdesign-ai-kit` 文件夹一起交给 AI。

> 第一次用，先看 [使用手册.md](./使用手册.md)，里面有四种投喂方式和手把手步骤。

---

## 复制这段

```
请先读完 tdesign-ai-kit 文件夹，然后按里面的规范帮我做页面。

必读文件（顺序不能变）：
1. tdesign-ai-kit/README.md
2. tdesign-ai-kit/01-rules/RULES.md
3. tdesign-ai-kit/02-tokens/tokens.json
4. tdesign-ai-kit/03-components/components.json
5. tdesign-ai-kit/03-components/classnames.json
6. tdesign-ai-kit/05-gaps/GAPS.md

写 Vue 代码时额外必读：
- tdesign-ai-kit/03-components/VUE-MAPPING.md
  （Figma 变体名和 Vue prop 是两套，照着 Figma 写会错）

写 HTML 时必查：
- tdesign-ai-kit/03-components/classnames.json 的 allClasses
  （303 个官方 t-* 类名，组件必须用这些，不许自己起名）

用到图标时必查：
- tdesign-ai-kit/03-components/ICONS.md
  （业务场景速查表，图标名不能猜）
- tdesign-ai-kit/03-components/icons/ALL-ICONS.json
  （全量 2362 个图标名）
- tdesign-ai-kit/03-components/icons/official-paths.json
  （18 个官方 SVG path，图标必须用这些，不许自己画）

做完后按需查：
- tdesign-ai-kit/04-patterns/PATTERNS.md（拼页面时看组合方式）
- tdesign-ai-kit/examples/（三个合规样板，不确定详略程度时对照）

我的需求：
【在这里写页面需求】

产出位置：
- tdesign-ai-kit/output/<页面名>/index.html
- tdesign-ai-kit/output/<页面名>/vue/（如需要）
- tdesign-ai-kit/output/<页面名>/UI-REQUEST.md

四个硬要求：
1. 颜色、字号、圆角必须用 tokens.json 里的变量，不许自己编
2. 组件必须用 classnames.json 里的 t-* 类名，不许 div 手搓
3. 组件库里没有的，标 🚧 并写进 UI-REQUEST.md，不许用相近的东西糊弄
4. 交付时必须在回复里单独列出「需要 UI 协助」的项
```

---

## 网页版 AI 用这个（精简版）

网页版不能读文件夹，先传 6 个文件再发这段：

```
请先读完我上传的 6 个文件，然后按里面规范帮我做页面。

文件说明：
- RULES.md         10 条硬约束，最重要
- tokens.json      颜色字号圆角的唯一来源
- components.json  54 个组件、5973 个变体的清单
- classnames.json  303 个官方 CSS 类名
- GAPS.md          已知缺口和易错点
- README.md        总览

我的需求：
【在这里写页面需求】

产出：单文件 HTML，能直接双击打开。

四个硬要求：
1. 颜色字号必须用 tokens.json 的变量
2. 组件必须用 classnames.json 里的 t-* 类名
3. 没有的组件标 🚧 并单独列出
4. 最后告诉我「需要 UI 协助」的有哪些
```

---

## 需求怎么写

需求写得越具体，产出越准。至少包含：

| 项 | 例子 |
|---|---|
| 页面类型 | 详情页 / 列表页 / 表单页 |
| 主要区块 | 顶部金额、审批进度、信息卡片、附件、底部操作栏 |
| 关键字段 | 收款单位、收款账号、付款事由… |
| 交互 | 同意需要二次确认、转交打开人员选择 |
| 状态 | 待审批 / 已通过 / 已驳回 三种状态 |

### 好的需求示例

```
做一个付款申请详情页，375 宽。

结构从上到下：
1. 导航栏，标题「支付申请详情」，带返回
2. 金额区：¥20,582.52 大字，右上角「待审批」标签
3. 审批进度：三步（提交申请-已完成 / 财务审批-进行中 / 支付执行-待处理）
4. 信息卡片 1「所属挂账信息」：挂账单号、所属工程、所属合同、挂账合计
5. 信息卡片 2「收款信息」：收款单位、收款银行、收款账号、付款单位、付款银行、付款账号
6. 信息卡片 3「申请信息」：申请人、申请部门、申请时间、款项性质、结算方式、付款事由
7. 附件区：3 个文件，带图标、文件名、大小、预览
8. 底部操作栏：退回、转交、同意 三个按钮

交互：点「同意」弹二次确认，确认后状态变成「已同意」，进度条到 100%。
```

### 差的需求示例

```
做个付款页面，好看点。
```

问题：没有结构、没有字段、没有交互、没有状态。

---

## 如何判断 AI 是否真的遵守了规范

交付后检查这几项：

### ✅ 通过

- 打开 HTML，颜色都对得上 TDesign（品牌蓝 #0052D9、成功绿 #2BA471 等）
- 审查代码，没有 `#1890ff`、`13px`、`border-radius: 10px` 这类凭空出现的值
- 缺口块是橙色虚线 + 「🚧 待 UI 补设计」字样
- 回复末尾有「需要 UI 协助」章节，并且和 UI-REQUEST.md 一致

### ❌ 不合格

- 代码里有大量 `style="color: #xxx"` 硬编码
- 用 div 手写了一堆模仿 TDesign 的「假组件」
- 缺口处塞了个 `<input type="date">` 或 emoji 图标
- 回复里完全没提缺口
- 「为了简化，我把附件区去掉了」

发现不合格时，直接说：「按 RULES.md R5 重做，缺口不许糊弄。」

---

## 常用追问

| 目的 | 追问 |
|---|---|
| 让它重做缺口处理 | 「检查 R5，把所有缺口标 🚧 并补 UI-REQUEST.md」 |
| 让它别硬编码 | 「检查 R1/R2，把所有硬编码颜色改成 token 变量」 |
| 让它换组件 | 「这个信息行用 Cell 不对，查 GAPS 第二节」 |
| 数据过期 | 「组件 ID 失效了，按 EXPORT.md 重新导出」 |
| 增加状态 | 「补上加载中、空数据、错误三个状态，按 P10」 |
