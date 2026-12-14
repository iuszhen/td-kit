# Vue 映射 — Figma 变体 → Vue prop

**这份文件解决一个高频错误：照着 Figma 变体名写 Vue 代码。**

Figma 的变体属性是**设计侧命名**，Vue 的 props 是**开发侧 API**，两套系统独立演进，字段名和可选项都可能不一致。

---

## ⚠️ 先纠正一个误解

**TDesign Vue 不是 Element Plus，也没有任何关系。**

| 项 | TDesign（腾讯） | Element Plus（饿了么） |
|---|---|---|
| Vue 包 | `tdesign-mobile-vue` / `tdesign-vue-next` | `element-plus` |
| 组件前缀 | `<t-*>` | `<el-*>` |
| 设计语言 | TDesign | Element Design |
| 文档 | tdesign.tencent.com | element-plus.org |

不存在"Element Plus 风格的 TDesign"。混用会同时得到两套视觉体系，是最典型的错误。

**本项目移动端只用 `tdesign-mobile-vue`。**

```bash
npm i tdesign-mobile-vue
```

```js
import { createApp } from 'vue';
import TDesign from 'tdesign-mobile-vue';
import 'tdesign-mobile-vue/es/style/index.css';

createApp(App).use(TDesign).mount('#app');
```

---

## 一、Button 按钮

### Figma 变体维度

```
variant: base | ghost | outline | dashed | text
theme:   primary | default | text | danger | light
size:    extraSmall | small | medium | large
shape:   rectangle | round | square | circle
prefixIcon: false | true
suffixIcon: false | true
singleIcon: false | true
press:  false | true
disabled: false | true
```

### Vue props

| prop | 类型 | 可选值 | 默认 |
|---|---|---|---|
| `theme` | String | `default` `primary` `danger` `light` | `default` |
| `variant` | String | `base` `outline` `dashed` `text` | `base` |
| `size` | String | `extra-small` `small` `medium` `large` | `medium` |
| `shape` | String | `rectangle` `square` `round` `circle` | `rectangle` |
| `ghost` | Boolean | — | `false` |
| `disabled` | Boolean | — | `undefined` |
| `loading` | Boolean | — | `false` |
| `block` | Boolean | — | `false` |

### 映射对照（★ 重点）

| Figma | Vue 写法 | 说明 |
|---|---|---|
| `variant=base` | `variant="base"` | 一致 |
| `variant=outline` | `variant="outline"` | 一致 |
| `variant=dashed` | `variant="dashed"` | 一致 |
| `variant=ghost` | **`:ghost="true"`** | ⚠️ ghost 是独立布尔 prop，不是 variant 的值 |
| `theme=text` | **`variant="text"`** | ⚠️ Figma 把"文字按钮"放在 theme，Vue 放在 variant |
| `theme=primary` | `theme="primary"` | 一致 |
| `theme=light` | `theme="light"` | 一致 |
| `size=extraSmall` | `size="extra-small"` | ⚠️ 驼峰 → 连字符 |
| `press=true` | **无对应** | 仅设计态预览，代码里由 `:active` 实现 |
| `prefixIcon=true` | 用 `icon` 插槽 | ⚠️ 布尔 → 插槽 |
| `suffixIcon=true` | 用 `suffix` 插槽 | ⚠️ 布尔 → 插槽 |

### 常用组合速查

```vue
<!-- 主按钮 -->
<t-button theme="primary" size="medium">提交</t-button>

<!-- 描边次要按钮 -->
<t-button variant="outline" theme="default">取消</t-button>

<!-- 危险按钮 -->
<t-button theme="danger">删除</t-button>

<!-- 浅色背景按钮（蓝底浅色） -->
<t-button theme="light">转交</t-button>

<!-- 文字按钮 -->
<t-button variant="text" theme="primary">查看详情</t-button>

<!-- 幽灵按钮（深色背景上） -->
<t-button :ghost="true" theme="primary">立即购买</t-button>

<!-- 块级按钮（撑满宽度） -->
<t-button theme="primary" block>确认支付</t-button>

<!-- 带图标 -->
<t-button theme="primary">
  <template #icon><t-icon name="add" /></template>
  新建
</t-button>

<!-- 加载中 -->
<t-button theme="primary" :loading="submitting">提交</t-button>
```

---

## 二、Input 输入框

### Figma 变体

```
layout:  horizontal | vertical | n/a
label:   true | false
align:   left | center | right
suffix:  false | true
tips:    false | true
disable: false | true
filled:  false | true
```

### Vue props

| prop | 类型 | 可选值 | 说明 |
|---|---|---|---|
| `label` | String / Slot | — | 标签内容 |
| `align` | String | `left` `center` `right` | 输入内容对齐 |
| `disabled` | Boolean | — | ⚠️ 是 `disabled` 不是 `disable` |
| `status` | String | `default` `success` `warning` `error` | 校验状态 |
| `tips` | String / Slot | — | 下方提示文字 |
| `placeholder` | String | — | — |
| `modelValue` | String | — | v-model |

### 映射对照

| Figma | Vue 写法 | 说明 |
|---|---|---|
| `layout=horizontal` + `label=true` | `<t-input label="收款单位">` | 默认就是横向 |
| `align=right` | `align="right"` | 一致 |
| `suffix=true` | 用 `suffix` 插槽 | 布尔 → 插槽 |
| `tips=true` | 用 `tips` 插槽或 prop | 布尔 → 内容 |
| `disable=true` | `:disabled="true"` | ⚠️ 注意拼写 |
| `filled=true` | 无直接对应 | 用 `modelValue` 有值判断 |

### 信息展示行（最常用）

```vue
<!-- IFigma: layout=horizontal, label=true, align=right, suffix=false -->
<t-input
  label="收款单位"
  :model-value="data.payeeName"
  readonly
  align="right"
/>
```

> ⚠️ Vue 的 Input 没有"只读展示"的专用变体，用 `readonly` + `align="right"` 实现。

---

## 三、Textarea 多行文本框

### Figma 变体

```
layout:    horizontal | vertical
Indicator: true | false      ← 注意首字母大写
disabled:  false | true
lable:     true | false      ← Figma 里拼错了，是 lable 不是 label
fill:      false | true
```

### Vue props

| prop | 类型 | 说明 |
|---|---|---|
| `label` | String / Slot | ⚠️ 正确的拼写是 `label` |
| `indicator` | Boolean | 显示字数统计 |
| `maxlength` | Number | 最大字数 |
| `maxcharacter` | Number | 最大字符数 |
| `disabled` | Boolean | — |
| `placeholder` | String | — |

### 映射对照

| Figma | Vue 写法 | 说明 |
|---|---|---|
| `lable=true` | `label="付款事由"` | ⚠️ Figma 拼错，Vue 是对的 |
| `Indicator=true` | `:indicator="true"` | ⚠️ 首字母大小写 |
| `fill=true` | 无直接对应 | 用 `modelValue` 控制 |

```vue
<t-textarea
  v-model="reason"
  label="付款事由"
  placeholder="请填写付款事由"
  :indicator="true"
  :maxlength="100"
/>
```

---

## 四、Cell 单元格

### Figma 变体

```
arrow | description | leftIcon | note | required | bordered | image
```

### Vue props

| prop | 类型 | 说明 |
|---|---|---|
| `title` | String / Slot | 主标题（对应 Figma 的 headline） |
| `description` | String / Slot | 描述文字 |
| `arrow` | Boolean | 右侧箭头 |
| `bordered` | Boolean | 底部边框 |
| `required` | Boolean | 必填红星 |
| `note` | Slot | 右侧内容（**不是文本**） |
| `image` / `leftIcon` | Slot | 左侧图标/图片 |

```vue
<t-cell title="订单详情" description="共 3 件商品" arrow />
```

> ★ 再次强调：Cell 没有右侧 value 文本位，做信息行用 `Input`。

---

## 五、Tag 标签

### Figma 变体

```
variant: dark | light | outline | lightOutline
theme:   primary | default | warning | danger | success
size:    extraLarge | large | medium | small
shape:   square | round | mark
prefixIcon | closable | disabled
```

### Vue props

| prop | 类型 | 可选值 | 默认 |
|---|---|---|---|
| `theme` | String | `default` `primary` `warning` `danger` `success` | `default` |
| `variant` | String | `dark` `light` `outline` `light-outline` | `dark` |
| `size` | String | `small` `medium` `large` `extra-large` | `medium` |
| `shape` | String | `square` `round` `mark` | `square` |
| `closable` | Boolean | — | `false` |
| `disabled` | Boolean | — | `false` |

### 映射对照

| Figma | Vue 写法 |
|---|---|
| `variant=lightOutline` | `variant="light-outline"`（驼峰 → 连字符） |
| `size=extraLarge` | `size="extra-large"` |
| `closable=true` | `closable` |

```vue
<!-- 状态标签 -->
<t-tag theme="success" variant="light" size="large" shape="round">已完成</t-tag>
<t-tag theme="warning" variant="light" size="large" shape="round">待审批</t-tag>
<t-tag theme="danger" variant="light" size="large" shape="round">已驳回</t-tag>
```

---

## 六、NavBar 导航栏

```vue
<!-- H5 标准返回导航 -->
<t-navbar title="支付申请详情" left-arrow @go-back="onBack" />
```

| Figma 变体 | Vue prop |
|---|---|
| `title=true` | `title="页面标题"` |
| `leftArrow=true` | `left-arrow` |
| `homeIcon=true` | 用 `left` 插槽放 home 图标 |
| `size=large` | `:fixed` + 自定义高度 |

---

## 七、Steps 步骤条

```vue
<t-steps :current="1" layout="horizontal">
  <t-step-item title="提交申请" content="林土富" />
  <t-step-item title="财务审批" content="admin" />
  <t-step-item title="支付执行" content="待处理" />
</t-steps>
```

| Figma | Vue |
|---|---|
| `layout=horizontal/vertical` | `layout="horizontal"` / `"vertical"` |
| `theme=dot` | `theme="dot"` |
| `steps=3` | 写 3 个 `<t-step-item>` |
| `status` | 由 `:current` 自动推导 |

---

## 八、通用规则

### 1. 布尔 vs 插槽

Figma 里 `prefixIcon=true` 表示"有图标"，Vue 里需要具体内容：

```vue
<!-- ❌ 错：没有 prefixIcon prop -->
<t-button :prefix-icon="true">新建</t-button>

<!-- ✅ 对 -->
<t-button>
  <template #icon><t-icon name="add" /></template>
  新建
</t-button>
```

### 2. 驼峰 → 连字符

| Figma | Vue |
|---|---|
| `extraSmall` | `extra-small` |
| `extraLarge` | `extra-large` |
| `lightOutline` | `light-outline` |
| `leftIcon` | 用插槽 |

### 3. Figma 拼写错误清单

| Figma 里 | 正确拼写 |
|---|---|
| `lable`（Textarea） | `label` |
| `disable`（Input） | `disabled` |
| `Indicator`（Textarea） | `indicator` |

### 4. 样式变量

Vue 组件的样式变量和 Figma 的 token 是**同名**的，可以直接用：

```css
.my-card {
  background: var(--td-bg-color-container);
  border-radius: var(--td-radius-medium);
  padding: 16px;
}
```

---

## 九、查文档的正确姿势

拿不准某个 prop 时：

1. 打开 `https://tdesign.tencent.com/mobile-vue/components/<组件名>?tab=api`
2. 找 **Props** 表格
3. 看 `可选项` 那一列
4. **不要**从 Figma 变体名反推

常用链接：

| 组件 | URL |
|---|---|
| Button | `/mobile-vue/components/button?tab=api` |
| Input | `/mobile-vue/components/input?tab=api` |
| Textarea | `/mobile-vue/components/textarea?tab=api` |
| Cell | `/mobile-vue/components/cell?tab=api` |
| Tag | `/mobile-vue/components/tag?tab=api` |
| NavBar | `/mobile-vue/components/navbar?tab=api` |
| Steps | `/mobile-vue/components/steps?tab=api` |
| Dialog | `/mobile-vue/components/dialog?tab=api` |
| Toast | `/mobile-vue/components/toast?tab=api` |
| Popup | `/mobile-vue/components/popup?tab=api` |
| Picker | `/mobile-vue/components/picker?tab=api` |
| Upload | `/mobile-vue/components/upload?tab=api` |
| Skeleton | `/mobile-vue/components/skeleton?tab=api` |
| Empty | `/mobile-vue/components/empty?tab=api` |
| Result | `/mobile-vue/components/result?tab=api` |
