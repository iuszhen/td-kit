# ICONS — 图标定义与使用规范

图标是 AI 最容易做错的地方：库里有 2364 个，但 AI 经常自己画 SVG、用 emoji，或者猜错名字。

---

## 一、图标资产的事实

| 项 | 值 |
|---|---|
| Figma 位置 | `Icon 图标` 页 → `26142:14112` |
| 总数 | **2364 个**（去重后 2362 个唯一名） |
| 线条版（`Icons` frame） | 1334 个 |
| 填充版（`Icons-filled` frame） | 1030 个 |
| 尺寸 | **2357 个是 16×16**，只有 6 个是 24×24、1 个是 28×40 |

### 📋 全量清单在哪

**`icons/ALL-ICONS.json`** —— 2362 个图标名全在里面，50 KB。

```json
{
  "outline": ["ability-open", "abstract", "accessibility", ...],
  "filled":  ["arrow-up-circle-filled", "ai-image-filled", ...]
}
```

**什么时候查它**：
- 业务场景速查表（本文第四节）里没有的图标
- 想确认某个图标名是否真实存在
- 需要按字母找图标

**什么时候不用查它**：常见图标直接看第四节，比翻 JSON 快。

### ⚠️ 关于尺寸的重要纠正

**图标组件在 Figma 里基本都是 16×16。**

需要更大尺寸时，**不要去找 20/24 的组件**（几乎没有），而是：

- **Figma 里**：实例化 16×16 后 `resize()` 放大，或设 `scale`
- **代码里**：`<t-icon>` 的 `size` 支持任意值（`20`、`24px`、`1.5em`），**图标是矢量，放大不糊**

所以「图标只有 16px 太小」这个担心不成立，代码侧完全自由。

---

## 二、命名规则

```
<主体>[-<修饰>][-<状态>]
```

| 规则 | 例子 |
|---|---|
| 全小写 kebab-case | `file-pdf` 不是 `FilePDF` |
| 填充版加 `-filled` 后缀 | `file` → `file-filled` |
| 圆形变体加 `-circle` | `add-circle`（加号在圆里） |
| 矩形变体加 `-rectangle` | `close-rectangle` |
| 数字后缀表示不同画风 | `file`、`file-1`、`file-2` |

**`file` vs `file-1` vs `file-2` 不是版本号，是不同画风的同主题图标。** 选哪个看实际形状，不确定就截图对比。

---

## 三、26 个分类（全量）

| 分类 | 数量 | 典型图标 |
|---|---|---|
| 箭头 | 85 | `arrow-up` `chevron-down` `swap` `enter` |
| 行动 | 152 | `search` `add` `home` `setting` `refresh` |
| 智能 | 38 | `robot` `ai-image` `ai-video` `ai-terminal` |
| 警报 | 15 | `info-circle` `error-circle` `check-circle` `help-circle` |
| 沟通 | 19 | `chat` `chat-message` `questionnaire` |
| 开发 | 22 | `bug` `code` `terminal` `braces` |
| 图表 | 36 | `chart-line` `chart-area` `chart-3d` `activity` |
| 设备 | 71 | `mobile` `desktop` `laptop` `tv` |
| 文档 | 84 | `clear` `textformat-bold` `bulletpoint` |
| 食品 | 54 | `apple` `beer` `cake` `fish` |
| 天气 | 29 | `cloud` `cloudy-sunny` `rain-heavy` `thunder` |
| 建筑 | 103 | `city` `building` `hospital` `school` |
| 字母 | 26 | `letters-a` ~ `letters-z` |
| 文件 | 96 | `file` `file-pdf` `file-image` `file-excel` |
| 图片 | 36 | `image` `image-add` `image-edit` `portrait` |
| 地图 | 51 | `map-marked` `map-location` `location` |
| 表情符号 | 47 | `smile` `unhappy` `surprised` `happy` |
| 手势 | 33 | `thumb-up-1` `gesture-up` `gesture-typing` |
| 数学 | 33 | `sum` `greater-than` `delta` `centimeter` |
| 系统 | 48 | `app` `system-2` `hourglass` `view-module` |
| 用户 | 44 | `user` `user-add` `user-setting` `user-visible` |
| 媒体 | 66 | `music` `play-circle` `movie-clapper` `earphone` |
| 设计 | 43 | `edit` `pen` `brush` `crop` |
| 品牌 | 39 | `logo-wechat` `logo-apple` `logo-chrome` |
| 数字 | 24 | `numbers-0` ~ `numbers-9` |
| 组件 | 40 | `button` `icon` `calendar` `menu` |

---

## 四、业务场景速查（★ 最常用）

**直接照抄下面的名字，不要自己猜。**

### 新增 / 删除 / 编辑

| 用途 | 图标名 | 备注 |
|---|---|---|
| 新增 | `add` | 最常用，加号 |
| 新增（圆形） | `add-circle` | 卡片式添加 |
| 新增（方形） | `add-rectangle` | 上传占位 |
| 关闭 / 取消 | `close` | 纯 × |
| 删除 | `delete` | 垃圾桶 |
| 移除 | `remove` | 减号 |
| 编辑 | `edit` | 铅笔 |
| 编辑（另一种） | `edit-1` `edit-2` | 画风不同 |

### 搜索 / 筛选 / 导航

| 用途 | 图标名 |
|---|---|
| 搜索 | `search` |
| 筛选 | `filter` |
| 排序 | `filter-sort` |
| 更多（横三） | `more` |
| 更多（竖三） | `ellipsis` |
| 返回 | `chevron-left` |
| 前进 | `chevron-right` |
| 展开 | `chevron-down` |
| 收起 | `chevron-up` |
| 首页 | `home` |

### 状态提示

| 用途 | 图标名 | 配色建议 |
|---|---|---|
| 成功 | `check-circle` | `--td-success-color` |
| 失败 | `error-circle` | `--td-error-color` |
| 警告 | `error-triangle` | `--td-warning-color` |
| 信息 | `info-circle` | `--td-brand-color` |
| 帮助 | `help-circle` | `--td-text-color-secondary` |
| 加载 | `loading` | 加 `rotate` 动画 |

### 文件类型（附件区必用）

| 文件类型 | 图标名 |
|---|---|
| 通用文件 | `file` |
| PDF | `file-pdf` |
| 图片 | `file-image` |
| Word | `file-word` |
| Excel | `file-excel` |
| PPT | `file-powerpoint` |
| 压缩包 | `file-zip` |
| 文本 | `file-txt` |
| CSV | `file-csv` |
| 附件（回形针） | `file-attachment` |

**扩展名 → 图标 映射逻辑**：

```
.png/.jpg/.jpeg/.gif/.webp  →  file-image
.pdf                         →  file-pdf
.doc/.docx                   →  file-word
.xls/.xlsx                   →  file-excel
.ppt/.pptx                   →  file-powerpoint
.zip/.rar/.7z                →  file-zip
.txt/.md                     →  file-txt
.csv                         →  file-csv
其余                          →  file
```

### 金额 / 支付

| 用途 | 图标名 |
|---|---|
| 钱包 | `wallet` |
| 银行卡 | `card` |
| 金额（圆） | `money-circle` |
| 汇率 | `currency-exchange` |

### 用户

| 用途 | 图标名 |
|---|---|
| 用户 | `user` |
| 添加用户 | `user-add` |
| 用户设置 | `user-setting` |
| 用户列表 | `user-list` |

### 其他高频

| 用途 | 图标名 |
|---|---|
| 时间 | `time` |
| 日历 | `calendar` |
| 位置 | `location` |
| 通讯录 | `address-book` |
| 上传 | `upload` |
| 下载 | `download` |
| 分享 | `share` |
| 复制 | `copy` |
| 刷新 | `refresh` |
| 扫码 | `scan` |
| 二维码 | `qrcode` |
| 眼睛（查看） | `view-module` 或 `browse` |
| 设置 | `setting` |
| 通知 | `notification` |

---

## 五、线条版 vs 填充版怎么选

| 场景 | 用哪个 | 例子 |
|---|---|---|
| 按钮内图标 | 线条 | `<t-button>` 里的 `add` |
| 列表项左侧图标 | 线条 | Cell 的 leftIcon |
| TabBar 未选中 | 线条 | `home` |
| TabBar 选中 | 填充 | `home-filled` |
| 状态强调 | 填充 | `check-circle-filled` |
| 图标按钮（无文字） | 线条 | 搜索按钮 |
| 装饰性大图标 | 填充 | 空状态插图旁 |

**规则**：同一页面内不要混用两种风格做同一类用途。

---

## 六、Figma 里怎么用

### 6.1 查找图标

1. 打开 `Icon 图标` 页
2. `Icons` frame 是线条版，`Icons-filled` 是填充版
3. 按分类标题（箭头 / 行动 / 文件…）往下滚
4. 或直接 Cmd+F 搜组件名

### 6.2 实例化

```js
const iconPage = figma.root.children.find(p => p.name.includes('Icon 图标'));
const frame = iconPage.findOne(n => n.name === 'Icons');
const comp = frame.children.find(c => c.type === 'COMPONENT' && c.name === 'add');
const inst = comp.createInstance();
parent.appendChild(inst);
```

### 6.3 改尺寸和颜色

```js
// 放大到 24
inst.rescale(24 / inst.width);

// 改颜色（图标是矢量，finds 所有 VECTOR 层）
inst.findAll(n => n.type === 'VECTOR' || n.type === 'BOOLEAN_OPERATION')
  .forEach(n => {
    n.fills = [{ type: 'SOLID', color: { r: 0, g: 0.32, b: 0.85 } }];
  });
```

> 更稳的做法：图标外层包一个 frame，用「图层颜色继承」或直接改 `inst.fills`（部分图标支持）。

---

## 七、Vue 里怎么用

### 7.1 全量引入（简单，体积大）

```js
import TDesign from 'tdesign-mobile-vue';
import 'tdesign-mobile-vue/es/style/index.css';
app.use(TDesign);
```

```vue
<t-icon name="add" />
<t-icon name="check-circle" size="24px" color="var(--td-success-color)" />
```

### 7.2 按需引入（推荐，体积小）

```bash
npm i tdesign-icons-vue-next
```

```vue
<script setup>
import { AddIcon, CheckCircleIcon, FilePdfIcon } from 'tdesign-icons-vue-next';
</script>

<template>
  <AddIcon />
  <CheckCircleIcon size="24px" />
  <FilePdfIcon style="color: var(--td-text-color-secondary)" />
</template>
```

> 按需引入的组件名是 **PascalCase + Icon 后缀**：`add` → `AddIcon`，`file-pdf` → `FilePdfIcon`，`check-circle` → `CheckCircleIcon`。

### 7.3 props

| prop | 类型 | 说明 |
|---|---|---|
| `name` | String | 图标名（仅全量引入时用） |
| `size` | String / Number | `16`、`'24px'`、`'1.5em'`、`'small'` |
| `color` | String | 颜色，也可用 CSS `style="color: ..."` |
| `spin` | Boolean | 旋转动画（loading 用） |

### 7.4 在组件里当图标用

```vue
<!-- Button 的图标走插槽 -->
<t-button theme="primary">
  <template #icon><t-icon name="add" /></template>
  新建
</t-button>

<!-- 也可以直接传 name（部分组件支持） -->
<t-button theme="primary" icon="add">新建</t-button>
```

---

## 八、❌ 禁止行为

| 行为 | 为什么不行 |
|---|---|
| 自己画 SVG（`<svg><path d="..."/></svg>`） | 库里有 2364 个，没有的说明这个需求本身要问 UI |
| 用 emoji（🚀 ⚡ ✨ 📄） | 跨平台渲染不一致，视觉完全失控 |
| 用 Unicode 符号（▢ ◎ ▤ ✕） | 同上，且字重和库内图标对不齐 |
| 猜图标名（`icon-plus` / `icon_delete`） | 名字没有统一前缀，猜必错 |
| 用 16px 直接放大到 32px 不改色 | 线条会变粗，颜色可能不对 |
| 混用线条版和填充版 | 同一页面风格要统一 |

**找不到想要的图标怎么办？**

1. 换同义词再搜一遍（`delete` → `remove` / `trash` / `clear`）
2. 看分类对不对（文件类型在「文件」分类，不在「文档」分类）
3. **搜全量清单** `icons/ALL-ICONS.json`，按字母找
4. 还是没有 → **标 🚧，写进 UI-REQUEST.md**，按 `01-rules/RULES.md` R5 流程走

---

## 九、交付前自检

- [ ] 所有图标都是库里的名字，没有自绘 SVG
- [ ] 没有 emoji 当图标
- [ ] 同一页面风格统一（线条 / 填充不混）
- [ ] 图标尺寸在代码里用 `size` 控制，不是缩放图片
- [ ] 图标颜色用 token 变量，不是硬编码
- [ ] 文件类型图标按扩展名正确映射
- [ ] `loading` 类图标带旋转动画
