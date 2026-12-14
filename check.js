#!/usr/bin/env node
/**
 * 合规检查器
 *
 * 用法：
 *   node check.js examples/list-page/index.html
 *   node check.js output/我的页面/index.html
 *
 * 检查项：
 *   R1  硬编码色值（token 定义块之外的 #hex / rgb）
 *   R2  用了未经定义的 CSS 变量
 *   R5  缺口标记是否配套 UI-REQUEST.md
 *   R6  emoji 当图标、原生 input type=date
 *   R7  scrollIntoView、触控区过小
 */

const fs = require('fs');
const path = require('path');

const target = process.argv[2];
if (!target) {
  console.error('用法: node check.js <html 文件路径>');
  process.exit(1);
}
if (!fs.existsSync(target)) {
  console.error('文件不存在:', target);
  process.exit(1);
}

const html = fs.readFileSync(target, 'utf8');
const root = path.resolve(__dirname);
const tokens = JSON.parse(fs.readFileSync(path.join(root, '02-tokens/tokens.json'), 'utf8'));

/* ------- 收集所有合法变量名 ------- */
const defined = new Set();
for (const g of Object.keys(tokens.semantic)) {
  if (g.startsWith('$')) continue;
  Object.keys(tokens.semantic[g]).forEach(k => defined.add(k));
}
Object.keys(tokens.typography.fontFamily).forEach(k => defined.add(k));
Object.keys(tokens.typography.fontWeight).forEach(k => defined.add(k));
Object.keys(tokens.typography.scale).forEach(k => {
  defined.add('--td-font-size-' + k);
  defined.add('--td-line-height-' + k);
});
Object.keys(tokens.radius).forEach(k => { if (!k.startsWith('$')) defined.add(k); });
Object.keys(tokens.shadow).forEach(k => { if (!k.startsWith('$')) defined.add(k); });
Object.keys(tokens.spacing.cssVars).forEach(k => defined.add(k));

/* ------- 把 token 定义区挖掉，避免误报 ------- */
// 去掉 :root { ... } 里的变量定义（这是合法的 token 声明处）
let withoutTokenDefs = html.replace(/:root\s*\{[\s\S]*?\n\}/g, '');

/*
 * 白名单区域：这些区块里的色值不算违规
 *  - .td-gap 样式块（规范自带的缺口占位样式，色值固定）
 *  - 桌面预览壳（手机边框、阴影，不属于页面内容）
 *  - @media (min-width: 461px) 内的 body/.page 壳样式
 */
const ALLOW_BLOCKS = [
  // 缺口占位块样式
  /\.td-gap[\s\S]*?\.td-gap__placeholder\s*\{[\s\S]*?\}/g,
  // 桌面预览壳
  /@media\s*\(min-width:\s*461px\)\s*\{[\s\S]*?\n\}/g
];
for (const re of ALLOW_BLOCKS) {
  withoutTokenDefs = withoutTokenDefs.replace(re, '');
}

const problems = [];
const passes = [];

/* ------- R1: 硬编码色值 ------- */
const hexHits = withoutTokenDefs.match(/#[0-9A-Fa-f]{3,8}\b/g) || [];
const rgbHits = withoutTokenDefs.match(/rgba?\([^)]*\)/g) || [];
const colorCount = hexHits.length + rgbHits.length;
if (colorCount > 0) {
  problems.push({
    rule: 'R1',
    msg: `发现 ${colorCount} 处硬编码色值，必须换成 var(--td-*)`,
    samples: [...hexHits, ...rgbHits].slice(0, 6)
  });
} else {
  passes.push('R1 无硬编码色值');
}

/* ------- R2: 未定义变量 ------- */
const usedVars = [...new Set((html.match(/var\(--td-[a-z0-9-]+\)/g) || []).map(s => s.slice(4, -1)))];
const undefVars = usedVars.filter(v => !defined.has(v));
if (undefVars.length) {
  problems.push({
    rule: 'R2',
    msg: `${undefVars.length} 个变量未在 tokens.json 中定义`,
    samples: undefVars.slice(0, 8)
  });
} else {
  passes.push(`R2 用了 ${usedVars.length} 个变量，全部已定义`);
}

/* ------- R5: 缺口标记 ------- */
const gapCount = (html.match(/class="td-gap"/g) || []).length;
const dir = path.dirname(target);
const reqFile = path.join(dir, 'UI-REQUEST.md');
const hasReq = fs.existsSync(reqFile);
if (gapCount > 0 && !hasReq) {
  problems.push({
    rule: 'R5',
    msg: `有 ${gapCount} 个 🚧 缺口块，但同级目录没有 UI-REQUEST.md`
  });
} else if (gapCount > 0) {
  passes.push(`R5 ${gapCount} 个缺口块，UI-REQUEST.md 存在`);
} else if (hasReq) {
  passes.push('R5 无缺口，UI-REQUEST.md 已交代');
} else {
  problems.push({
    rule: 'R5',
    msg: '既没有缺口标记，也没有 UI-REQUEST.md（没有缺口也要写"无"）'
  });
}

/* ------- R6: 禁止的糊弄行为 ------- */
const fakePatterns = [
  { re: /<input[^>]*type=["']date["']/gi, name: '原生日期选择器' },
  { re: /<input[^>]*type=["']time["']/gi, name: '原生时间选择器' },
  { re: /<input[^>]*type=["']color["']/gi, name: '原生取色器' },
  { re: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, name: 'emoji' }
];
const fakes = [];
for (const p of fakePatterns) {
  const m = withoutTokenDefs.match(p.re);
  if (m) fakes.push(`${p.name} ×${m.length}`);
}
if (fakes.length) {
  problems.push({ rule: 'R6', msg: '疑似用替代品冒充组件', samples: fakes });
} else {
  passes.push('R6 未发现替代品/emoji 图标');
}

/* ------- R7: 移动端规格 ------- */
if (/scrollIntoView/.test(html)) {
  problems.push({ rule: 'R7', msg: '使用了 scrollIntoView，会破坏父级滚动' });
} else {
  passes.push('R7 未使用 scrollIntoView');
}

/* ------- R4b: 禁止混用 Element Plus ------ */
const elHits = [];
const elPatterns = [
  { re: /<el-[a-z-]+/g, name: '<el-*> 标签' },
  { re: /element-plus/g, name: 'element-plus 引用' },
  { re: /\bel-[a-z]+__[a-z]/g, name: 'el-* BEM 类名' }
];
for (const p of elPatterns) {
  const m = withoutTokenDefs.match(p.re);
  if (m) elHits.push(`${p.name} ×${m.length}`);
}
if (elHits.length) {
  problems.push({
    rule: 'R4b',
    msg: '混入了 Element Plus（TDesign 与 Element Plus 是两套独立体系）',
    samples: elHits
  });
} else {
  passes.push('R4b 未混用 Element Plus');
}

/* ------- R4b2: Vue 包名检查（仅 .vue 文件） ------- */
if (/\.vue$/.test(target)) {
  const src = fs.readFileSync(target, 'utf8');
  const pkgProblems = [];
  if (/from\s+['"]tdesign-vue-next['"]/.test(src)) {
    pkgProblems.push('引入了 tdesign-vue-next（桌面端），移动端应用 tdesign-mobile-vue');
  }
  if (/from\s+['"]element-plus['"]/.test(src)) {
    pkgProblems.push('引入了 element-plus，本项目只用 TDesign');
  }
  if (pkgProblems.length) {
    problems.push({ rule: 'R4b', msg: 'Vue 依赖包选择错误', samples: pkgProblems });
  } else {
    passes.push('R4b Vue 依赖包正确');
  }
}

/* ------- R11: 图标规范 ------- */
const iconData = require(path.join(root, '03-components/components.json')).icons;

// 11.1 自绘 SVG（排除 logo 类和刻意的装饰插画）
const svgBlocks = withoutTokenDefs.match(/<svg[\s\S]{0,400}?<\/svg>/g) || [];
const selfDrawn = svgBlocks.filter(s => {
  // 图标级 SVG 特征：viewBox 在 16~32 之间，路径简单
  const vb = s.match(/viewBox=["']0\s+0\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)["']/);
  if (!vb) return false;
  const [_, w, h] = vb;
  const n = Math.max(parseFloat(w), parseFloat(h));
  return n >= 12 && n <= 40; // 图标尺寸区间
});
if (selfDrawn.length > 0) {
  problems.push({
    rule: 'R11',
    msg: `发现 ${selfDrawn.length} 处疑似自绘图标 SVG（库里有 ${iconData.total} 个图标，没有就标缺口）`,
    samples: selfDrawn.slice(0, 3).map(s => s.slice(0, 70) + '…')
  });
} else {
  passes.push('R11 未发现自绘图标 SVG');
}

// 11.2 emoji 作图标（R6 已查，这里补位图 emoji 常见区段）
const emojiIconHits = withoutTokenDefs.match(/[\u{1F300}-\u{1FAFF}]/gu) || [];
if (emojiIconHits.length === 0) {
  passes.push('R11 未发现 emoji 图标');
}

// 11.3 图标名是否在库内（仅检查 t-icon name="xxx" 形式）
const iconNames = [...withoutTokenDefs.matchAll(/<t-icon[^>]*\bname=["']([a-zA-Z0-9/-]+)["']/g)].map(m => m[1]);
if (iconNames.length) {
  // 优先用全量清单 ALL-ICONS.json（2362 个）
  const allIconsPath = path.join(root, '03-components/icons/ALL-ICONS.json');
  let validSet = null;
  if (fs.existsSync(allIconsPath)) {
    try {
      const allIcons = JSON.parse(fs.readFileSync(allIconsPath, 'utf8'));
      validSet = new Set([...(allIcons.outline || []), ...(allIcons.filled || [])]);
    } catch (e) { /* 回退到高频清单 */ }
  }
  // 回退：用 components.json 的高频清单
  if (!validSet) {
    validSet = new Set();
    Object.values(iconData.byTask || {}).flat().forEach(n => validSet.add(n));
    (iconData.fileIcons || []).forEach(n => validSet.add(n));
    [...validSet].forEach(n => validSet.add(n + '-filled'));
  }

  const unknown = iconNames.filter(n => !validSet.has(n));
  if (unknown.length) {
    problems.push({
      rule: 'R11',
      msg: `${unknown.length} 个图标名不在图标库内（共校验 ${validSet.size} 个合法名）`,
      samples: [...new Set(unknown)].slice(0, 8)
    });
  } else {
    passes.push(`R11 ${iconNames.length} 个图标名全部命中（库容 ${validSet.size}）`);
  }
}

// 11.4 文件类型图标映射
const fileExtIcons = withoutTokenDefs.match(/file-(image|pdf|word|excel|powerpoint|zip|txt|csv)/g) || [];
if (fileExtIcons.length) {
  passes.push(`R11 使用 ${fileExtIcons.length} 个文件类型图标`);
}

/* ------- 输出 ------- */
console.log('\n检查文件:', target);
console.log('='.repeat(56));

if (passes.length) {
  console.log('\n✅ 通过');
  passes.forEach(p => console.log('   ' + p));
}

if (problems.length) {
  console.log('\n❌ 不合格 (' + problems.length + ' 项)');
  problems.forEach(p => {
    console.log(`\n   [${p.rule}] ${p.msg}`);
    if (p.samples) p.samples.forEach(s => console.log('        · ' + s));
  });
  console.log('\n修复依据: 01-rules/RULES.md');
  process.exit(1);
} else {
  console.log('\n全部通过。');
  process.exit(0);
}
