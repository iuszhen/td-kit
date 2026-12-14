# 更新日志

本文件记录 tdesign-ai-kit 的所有重要变更。
格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

---

## [未发布]

### 计划中
- 桌面端版本（当前仅覆盖 375 宽移动端）
- 支持自定义主题色覆盖流程
- `check.js` 增加 R8 中文排版规则检查

---

## [0.1.0] - 2026-12-14

首个版本。从 Figma `(页面生成)TDesign for mobile (Community)` 导出全部设计资产，构建成给 AI 阅读的页面生成工具包。

### 新增

**约束层**
- `01-rules/RULES.md`：10 条硬约束
  - R1 禁止发明色值/字号/圆角
  - R2 颜色只准用语义层（不许引用底层色阶）
  - R3 组件必须用库里的，不许手搓
  - R4 组件变体必须显式声明
  - R4b TDesign 与 Element Plus 是两套独立体系，禁止混用
  - R5 缺组件时标记 🚧 + 写 UI-REQUEST.md + 阻塞提醒
  - R6 禁止糊弄行为（原生控件冒充、emoji 图标、自己画 SVG）
  - R7 移动端硬性规格（375 宽、触控区 ≥44px、安全区）
  - R8 中文排版（行高、中英文空格、不首行缩进）
  - R9 产出结构（index.html / vue / UI-REQUEST.md）
  - R10 交付前自检清单
- 缺口分级：🔴 阻塞 / 🟡 降级 / 🟢 建议

**事实层**
- `02-tokens/tokens.json` + `tokens.css`：337 个 Figma 变量
  - 57 个语义色（brand / warning / error / success / background / text / border / mask）
  - 19 个字阶段位（10px ~ 64px，含行高和字重）
  - 6 档圆角（2/3/6/9/12/999）
  - 8 档间距（4 的倍数）
  - 3 个投影样式
- `03-components/components.json`：54 个组件集、5973 个变体
  - 每个组件含 `fits`（什么时候用）、`notFor`（什么时候别用）、
    `recommended`（推荐变体）、`textProps`（可改文本的属性名）
- `03-components/ICONS.md`：2362 个图标的分类、命名规则、业务速查
  - 26 个分类
  - 24 组业务场景映射
  - 19 种文件扩展名 → 图标映射
  - 线条版 / 填充版选型规则
- `03-components/icons/ALL-ICONS.json`：全量 2362 个图标名
  - 线条版 1332 个 + 填充版 1030 个
  - Figma 里实际 2364 个组件，其中 `chevron-up-double-s` 和
    `chevron-down-double-s` 各重复一次，去重后 2362

**Vue 适配**
- `03-components/VUE-MAPPING.md`：Figma 变体名 → Vue prop 对照表
  - 核心结论：Figma 的变体属性是设计侧命名，Vue 的 props 是另一套
  - Button：`theme=text` 在 Vue 里不存在（是 `variant="text"`）、
    `variant=ghost` 是独立布尔 prop
  - `size=extraSmall` → `size="extra-small"`（驼峰转连字符）
  - Input：`disable` → `disabled`
  - Textarea：Figma 里拼错的 `lable` → Vue 的 `label`
  - 使用 `tdesign-mobile-vue`，不是桌面端的 `tdesign-vue-next`

**组合层**
- `04-patterns/PATTERNS.md`：11 种页面模式
  - P1 页面骨架、P2 底部操作栏（3 种布局）、P3 信息展示行
  - P4 区块标题、P5 表单字段、P6 列表页、P7 状态标签配色
  - P8 底部弹出面板、P9 可选项列表、P10 页面状态全覆盖、P11 必备交互

**边界层**
- `05-gaps/GAPS.md`
  - 6 个已确认缺口：大字号金额输入、上传入口、表单校验错误态、
    附件卡片、审批时间线、状态横条
  - 15 个易误判为缺口的替代方案（信息行用 Input 不用 Cell、
    日期区间用 Calendar type=range 等）
  - UI-REQUEST.md 模板
- `05-gaps/EXPORT.md`：变量和组件数据的重新导出方法
- `03-components/EXPORT-ICONS.md`：图标全量清单说明与重导脚本

**验证层**
- `check.js`：7 类规则检查器，可接 CI（退出码 1 表示不合格）
  - R1 硬编码色值
  - R2 使用了未定义的 CSS 变量
  - R4b 混入 Element Plus（`<el-*>` 标签、`element-plus` 引用、`el-*-__*` 类名）
  - R5 有缺口标记但没写 UI-REQUEST.md
  - R6 原生控件冒充组件、emoji 当图标
  - R7 使用 `scrollIntoView`
  - R11 自绘图标 SVG、图标名不在 2362 个合法名内

**示例与说明**
- `examples/list-page/`：合规样板（付款单列表页 + UI-REQUEST.md）
- `DEPENDENCIES.md`：依赖说明，含逐文件依赖表、3 种交付场景、常见疑问
- `PROMPT.md`：给 AI 的入口提示词 + 需求写法正反例 + 验收清单
- `README.md`：总览与阅读顺序

### 已知限制

- **仅覆盖移动端**（375 宽）。桌面端组件的尺寸和布局逻辑不同，需要另一套数据
- **组件库是 Community 版**。公司内部若有正式版 TDesign 组件库，数据需重新导出
- **图标分类统计基于 Figma 分组**，部分图标可能同时适合多个分类
- **`check.js` 无法检查视觉还原度**，只能检查规范符合性

---

## 版本号约定

| 位 | 什么时候递增 | 例子 |
|---|---|---|
| 主版本 | 数据来源变更（换 Figma 文件、换 TDesign 版本） | 2.0.0 |
| 次版本 | 新增约束规则、新增模式、新增组件覆盖 | 0.2.0 |
| 修订号 | 修正文案、补充示例、修复检查器 bug | 0.1.1 |

---

## 如何发布新版本

```bash
# 1. 更新本文件的 [未发布] 段落，改成新版本号 + 日期
# 2. 提交
git add CHANGELOG.md
git commit -m "发布 v0.2.0"

# 3. 打标签
git tag -a v0.2.0 -m "v0.2.0"

# 4. 推送（如有远程）
git push origin main --tags
```
