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

/* ------- R3: 是否真的用了 TDesign 组件类名 ------- */
// 纯 HTML 原型里，TDesign 组件表现为 t-* 类名。
// 如果一个页面全是自造类名（row / card / item），说明是手搓的，不是调用组件。
const classnamesPath = path.join(root, '03-components/classnames.json');
if (fs.existsSync(classnamesPath)) {
  const cn = JSON.parse(fs.readFileSync(classnamesPath, 'utf8'));

  // 收集所有合法 t-* 类名（优先用 allClasses 扁平列表）
  const validClasses = new Set();
  if (Array.isArray(cn.allClasses) && cn.allClasses.length) {
    cn.allClasses.forEach(c => validClasses.add(c));
  } else {
    for (const comp of Object.values(cn.components || {})) {
      (comp.base || []).forEach(c => validClasses.add(c));
      (comp.modifiers || []).forEach(c => validClasses.add(c));
      (comp.elements || []).forEach(c => validClasses.add(c));
    }
  }

  // 从 HTML 里抓所有 class 属性
  const classAttrs = withoutTokenDefs.match(/class=["']([^"']+)["']/g) || [];
  const htmlClasses = [];
  for (const attr of classAttrs) {
    const m = attr.match(/class=["']([^"']+)["']/);
    if (m) m[1].split(/\s+/).forEach(c => { if (c) htmlClasses.push(c); });
  }

  // 统计
  const tClasses = htmlClasses.filter(c => c.startsWith('t-'));
  const validTClasses = tClasses.filter(c => validClasses.has(c));
  const invalidTClasses = tClasses.filter(c => !validClasses.has(c));
  const customClasses = htmlClasses.filter(c => !c.startsWith('t-'));

  // 判定：页面里的组件类名覆盖率
  const totalClassCount = htmlClasses.length;
  const tRatio = totalClassCount > 0 ? tClasses.length / totalClassCount : 0;

  if (tClasses.length === 0) {
    problems.push({
      rule: 'R3',
      msg: `完全没有使用 TDesign 组件类名（t-*）。页面共 ${totalClassCount} 个类名，全是自造命名，说明组件是手搓的不是调用的`,
      samples: [...new Set(customClasses)].slice(0, 8)
    });
  } else if (tRatio < 0.15) {
    problems.push({
      rule: 'R3',
      msg: `TDesign 组件类名占比过低（${(tRatio * 100).toFixed(1)}%，${tClasses.length}/${totalClassCount}），疑似大部分组件是手搓的`
    });
  } else if (invalidTClasses.length > 0) {
    problems.push({
      rule: 'R3',
      msg: `${invalidTClasses.length} 个 t-* 类名不在官方清单内（拼错或不存在）`,
      samples: [...new Set(invalidTClasses)].slice(0, 8)
    });
  } else {
    passes.push(`R3 用了 ${validTClasses.length} 个 TDesign 类名，占比 ${(tRatio * 100).toFixed(0)}%`);
  }
} else {
  passes.push('R3 跳过（未找到 classnames.json）');
}

/* ------- R4: 变体必须显式声明 ------- */
// 检查 t-button / t-tag 等是否有对应的 modifier 类名
// 注意：只检查 HTML 里静态写的 class，跳过 JS 模板字符串里拼接的（如 't-tag ' + s.cls）
const VARIANTS_REQUIRED = {
  't-button': ['--primary', '--default', '--light', '--danger'],
  't-tag': ['--primary', '--default', '--warning', '--danger', '--success'],
};
const missingVariants = [];
for (const [base, mods] of Object.entries(VARIANTS_REQUIRED)) {
  const re = new RegExp(`class=["'][^"']*\\b${base}\\b(?![-_])[^"']*["']`, 'g');
  const instances = withoutTokenDefs.match(re) || [];
  for (const inst of instances) {
    // 跳过被截断或含拼接的（JS 里 't-tag ' + s.cls 这类无法静态判断）
    if (/\+|\$\{/.test(inst)) continue;
    // class 属性里如果一个 modifier 都没有，且属性在字符串中被截断（没有闭合引号），也跳过
    const modCount = mods.filter(m => inst.includes(base + m)).length;
    const hasGhost = inst.includes(base + '--ghost');
    // 检查是否有任何 -- 修饰符（不限于白名单，比如 --round --checked）
    const hasAnyModifier = new RegExp(`${base}--[a-z]`).test(inst);
    if (modCount === 0 && !hasGhost && !hasAnyModifier) {
      missingVariants.push(inst.slice(0, 60));
    }
  }
}
if (missingVariants.length) {
  problems.push({
    rule: 'R4',
    msg: `${missingVariants.length} 处组件没写变体类名（如 t-button 缺 t-button--primary）`,
    samples: missingVariants.slice(0, 3)
  });
} else {
  passes.push('R4 组件变体均已声明');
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

// 加载官方图标 path 数据（用于判定 SVG 是否来自官方）
let officialPaths = new Set();
const officialPathFile = path.join(root, '03-components/icons/official-paths.json');
if (fs.existsSync(officialPathFile)) {
  try {
    const op = JSON.parse(fs.readFileSync(officialPathFile, 'utf8'));
    Object.values(op.icons || {}).forEach(d => {
      // 去掉空白后比对，避免格式差异导致误判
      officialPaths.add(d.replace(/\s+/g, ''));
    });
  } catch (e) { /* 忽略 */ }
}

// 11.1 自绘 SVG（排除官方图标、logo 类和装饰插画）
const svgBlocks = withoutTokenDefs.match(/<svg[\s\S]{0,1200}?<\/svg>/g) || [];

// JS 里用常量拼 path 的写法（var ICON = 'M...' 再 innerHTML 拼接），
// 这类无法静态解析，改为检查「JS 里定义的所有 path 数据是否都来自官方」
const jsPathConsts = [];
const jsPathRe = /(?:var|let|const)\s+\w*ICON\w*\s*=\s*['"]([MmlLhvHVzZ0-9.\-\s]+)['"]/gi;
let jm;
while ((jm = jsPathRe.exec(html)) !== null) {
  jsPathConsts.push(jm[1].replace(/\s+/g, ''));
}

const selfDrawn = svgBlocks.filter(s => {
  // 图标级 SVG 特征：viewBox 在 12~40 之间
  const vb = s.match(/viewBox=["']0\s+0\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)["']/);
  if (!vb) return false;
  const n = Math.max(parseFloat(vb[1]), parseFloat(vb[2]));
  if (n < 12 || n > 40) return false;

  // 如果 path 数据来自官方图标包，算合法
  const paths = [...s.matchAll(/\bd=["']([^"']+)["']/g)].map(m => m[1].replace(/\s+/g, ''));
  if (paths.length && paths.every(p => officialPaths.has(p))) return false;

  // 用 stroke 画的自定义线条图标，一定是自绘
  return true;
});

// JS 常量里的 path 也要校验
const badJsPaths = jsPathConsts.filter(p => !officialPaths.has(p));
if (badJsPaths.length) {
  problems.push({
    rule: 'R11',
    msg: `JS 里定义了 ${badJsPaths.length} 个非官方 path 常量`,
    samples: badJsPaths.slice(0, 3).map(p => p.slice(0, 40) + '…')
  });
}
if (selfDrawn.length > 0) {
  problems.push({
    rule: 'R11',
    msg: `发现 ${selfDrawn.length} 处自绘图标 SVG（官方 path 数据见 03-components/icons/official-paths.json）`,
    samples: selfDrawn.slice(0, 3).map(s => s.slice(0, 70).replace(/\s+/g, ' ') + '…')
  });
} else {
  passes.push(`R11 未发现自绘图标 SVG（官方 path 库 ${officialPaths.size} 个）`);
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
