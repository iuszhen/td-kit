# 图标全量清单

**全量 2362 个图标已经导出好了：`icons/ALL-ICONS.json`。**

日常使用**不需要**跑任何脚本，直接读这个文件。

---

## 文件说明

`icons/ALL-ICONS.json`（50 KB）

```json
{
  "$meta": {
    "total": 2362,
    "outlineCount": 1332,
    "filledCount": 1030,
    "note": "Figma 里实际 2364 个组件，其中 chevron-up-double-s 和 chevron-down-double-s 各重复一次，去重后 2362 个唯一名字。"
  },
  "outline": ["ability-open", "abstract", "accessibility", ...],
  "filled": ["arrow-up-circle-first", "ai-image-filled", ...],
  "categories": {
    "箭头": 85, "行动": 152, "智能": 38, ...
  }
}
```

### 怎么用它

```js
const icons = require('./03-components/icons/ALL-ICONS.json');

// 1. 确认某个图标是否存在
icons.outline.includes('lighthouse');  // true
icons.outline.includes('icon-plus');   // false ← 说明是瞎猜的

// 2. 按前缀搜
icons.outline.filter(n => n.startsWith('file-'));  // 所有文件类图标

// 3. 模糊搜索
icons.outline.filter(n => n.includes('arrow'));    // 所有箭头
```

---

## 已验证可用

`check.js` 的 R11 规则会自动读这个文件校验图标名（2362 个合法名）。

```bash
node check.js output/页面名/index.html
```

如果代码里写了不存在的图标名，会被抓出来：

```
[R11] 2 个图标名不在图标库内（共校验 2362 个合法名）
     · icon-plus
     · FilePdf
```

---

## 什么时候需要重新导出

只有这三种情况：

1. Figma 里新增了图标
2. 发现清单里的名字和图 实际不符
3. 换了新的设计文件

---

## 重新导出的脚本

在 Figma 打开 `(页面生成)TDesign for mobile (Community)`，打开 Desktop Bridge 插件，执行：

```js
const target = await figma.getNodeByIdAsync('26142:14112');
const result = { outline: [], filled: [] };

for (const frame of target.children) {
  if (frame.name === 'Icons Getting started') continue;
  const key = frame.name === 'Icons' ? 'outline' : 'filled';
  for (const child of frame.children) {
    if (child.type === 'COMPONENT') result[key].push(child.name);
  }
}
result.outline = [...new Set(result.outline)].sort();
result.filled = [...new Set(result.filled)].sort();
return {
  outline: result.outline,
  filled: result.filled,
  counts: { outline: result.outline.length, filled: result.filled.length }
};
```

拿到结果后替换 `icons/ALL-ICONS.json` 的 `outline` 和 `filled` 两个数组，保留 `$meta` 和 `categories`。

---

## 关于那两个重名

Figma 里存在两个重复的组件名：

- `chevron-up-double-s`（出现 2 次）
- `chevron-down-double-s`（出现 2 次）

这是设计文件本身的小瑕疵。导出时已去重，不影响使用（同名组件渲染结果一致）。

另外 `Icons-filled` 里有 7 个以 `Cursor/` 开头的名字（`Cursor/arrow`、`Cursor/pointer` 等），带斜杠，Vue 里用起来要特殊处理。这些是 Figma 内部用的光标，实际页面基本用不到。

---

## 图标名的可信度

**100% 可信**（全部从 Figma 实际导出）：

- `ICONS.md` 第四节的所有名字
- `icons/ALL-ICONS.json` 的 2362 个名字
- `components.json` 的 `icons.byTask` 和 `icons.fileIcons`

**不可信**：

- AI「推测」的名字（`icon-plus`、`icon-delete`）
- 从其他平台搬来的名字（Element Plus 的 `plus`、Ant Design 的 `PlusOutlined`）

拿不准就查 `ALL-ICONS.json`，或者跑 `check.js`。
