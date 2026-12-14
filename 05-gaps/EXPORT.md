# EXPORT — 重新导出数据

组件库更新后，`02-tokens/` 和 `03-components/` 需要重新生成。

---

## 前置条件

- Figma 桌面版打开 `(页面生成)TDesign for mobile (Community)`
- Desktop Bridge 插件已 Run（Plugins → Development → Figma Desktop Bridge）
- 已连接 figma-console-mcp

---

## 第 1 步：导出变量

在 Figma 插件上下文执行：

```js
const colls = await figma.variables.getLocalVariableCollectionsAsync();
const vars = await figma.variables.getLocalVariablesAsync();
const byId = {};
vars.forEach(v => byId[v.id] = v);

function resolve(val, d) {
  if (d > 6) return val;
  if (val && val.type === 'VARIABLE_ALIAS') {
    const t = byId[val.id];
    if (!t) return val;
    return resolve(t.valuesByMode[Object.keys(t.valuesByMode)[0]], d + 1);
  }
  return val;
}

function toHex(c) {
  if (!c || c.r === undefined) return null;
  let h = '#' + [c.r, c.g, c.b]
    .map(x => Math.round(x * 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  if (c.a !== undefined && c.a < 0.999) {
    h = `rgba(${Math.round(c.r*255)}, ${Math.round(c.g*255)}, ${Math.round(c.b*255)}, ${c.a.toFixed(2)})`;
  }
  return h;
}

const out = {};
for (const coll of colls) {
  const modeId = coll.modes[0].modeId;
  out[coll.name] = vars
    .filter(v => v.variableCollectionId === coll.id)
    .map(v => {
      const res = resolve(v.valuesByMode[modeId], 0);
      return {
        name: v.name,
        type: v.resolvedType,
        value: v.resolvedType === 'COLOR' ? toHex(res) : res
      };
    });
}
return out;
```

**重点**：`basic 基础` 集合里的语义变量是 alias，必须 `resolve` 到最终值，否则拿到的是 `{type:'VARIABLE_ALIAS'}`。

---

## 第 2 步：导出组件清单

```js
const skip = ['Icon 图标', 'AIChat', 'Token/color'];
const out = {};

for (const p of figma.root.children) {
  if (skip.some(s => p.name.indexOf(s) >= 0)) continue;
  const sets = p.findAll(n => n.type === 'COMPONENT_SET');

  for (const s of sets) {
    if (s.name.indexOf('item/') === 0 || s.name.indexOf('.master') === 0) continue;

    // 收集变体维度
    const dims = {};
    for (const v of s.children) {
      for (const pair of v.name.split(', ')) {
        const i = pair.indexOf('=');
        if (i < 0) continue;
        const k = pair.slice(0, i).trim();
        const val = pair.slice(i + 1).trim();
        if (!dims[k]) dims[k] = new Set();
        dims[k].add(val);
      }
    }

    // 探测文本属性
    let textProps = [];
    try {
      const inst = s.children[0].createInstance();
      textProps = Object.keys(inst.componentProperties)
        .filter(k => inst.componentProperties[k].type === 'TEXT');
      inst.remove();
    } catch (e) {}

    out[s.name] = {
      id: s.id,
      page: p.name.trim(),
      variants: s.children.length,
      dims: Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, [...v]])),
      textProps
    };
  }
}
return out;
```

---

## 第 3 步：导出文字样式

```js
const styles = await figma.getLocalTextStylesAsync();
return styles.map(s => ({
  id: s.id,
  name: s.name,
  fontFamily: s.fontName.family,
  fontStyle: s.fontName.style,
  fontSize: s.fontSize,
  lineHeight: s.lineHeight
}));
```

---

## 第 4 步：更新文件

| 导出结果 | 写入 |
|---|---|
| 变量 | `02-tokens/tokens.json` 的 `semantic` 和 `typography` |
| 组件 | `03-components/components.json` 的 `sets` |
| 文字样式 | `02-tokens/tokens.json` 的 `typography.figmaTextStyles` |

**手工补充**：`components.json` 里每个组件的人工字段（`fits` / `notFor` / `recommended` / `notes`）导出脚本不会生成，改完需要保留。

---

## 第 5 步：校验

```bash
node -e "
const t = require('./02-tokens/tokens.json');
const c = require('./03-components/components.json');
let n = 0;
for (const g of Object.keys(t.semantic)) {
  if (g.startsWith('\$')) continue;
  n += Object.keys(t.semantic[g]).length;
}
console.log('语义颜色变量:', n);
console.log('组件集:', Object.keys(c.sets).length);
let v = 0;
Object.keys(c.sets).forEach(k => v += c.sets[k].variants || 0);
console.log('变体总数:', v);
"
```

期望值（2026-12-14 基线）：语义颜色 57、组件集 54、变体 5973。

数字大幅变动时，检查 `05-gaps/GAPS.md` 里的缺口是否已被补上。

---

## 何时需要重新导出

- Figma 组件库新增了组件或变体
- 改了设计 token（颜色、字号、圆角）
- AI 报「组件 ID 失效」
- 换了新的设计文件（需要同时改 `README.md` 的 fileKey）
