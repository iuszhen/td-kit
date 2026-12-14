/**
 * build.js —— 把 kit 同步进插件目录
 *
 * 为什么需要这一步：
 *   浏览器插件不能直接读扩展目录外的文件。
 *   所以要把 kit 的数据复制（或链接）到 extension/kit/。
 *
 * 用法：
 *   node build.js          # 复制（正式打包用）
 *   node build.js --link   # 建软链接（开发时改 kit 立即生效，仅 macOS/Linux）
 *   node build.js --watch  # 监听变化自动同步
 *
 * 改完 kit 记得重新跑一次，否则插件用的还是旧数据。
 */

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const EXT = path.join(ROOT, 'extension');
const KIT_DEST = path.join(EXT, 'kit');
const CONTRACT_DEST = path.join(EXT, 'contract');

// 需要同步给插件的 kit 文件
// 注意：这里要比插件运行时「必须」的多，
// 因为「下载 kit 包」功能要把完整规范打包给用户。
const KIT_FILES = [
  // 运行时必需
  '01-rules/RULES.md',
  '02-tokens/tokens.json',
  '03-components/classnames.json',
  '03-components/components.json',
  '03-components/icons/official-paths.json',
  '04-patterns/PATTERNS.md',
  '05-gaps/GAPS.md',
  '06-contract/PAGE-ANALYZER.md',

  // 下载包要用（用户拿到后需要）
  '02-tokens/tokens.css',
  '03-components/VUE-MAPPING.md',
  '03-components/ICONS.md',
  '06-contract/INTERFACE.md',
  'README.md',
  'PROMPT.md',
  '使用手册.md'
];

const CONTRACT_FILES = [
  '06-contract/prompt-builder.js'
];

// extension/contract/prompt-builder.mjs 是插件自带的 ESM 包装层，
// 不属于 kit 数据，不用同步（它 import 同目录的 prompt-builder.js）

const args = process.argv.slice(2);
const useLink = args.includes('--link');
const useWatch = args.includes('--watch');

/* ==========================================================================
   同步
   ========================================================================== */

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function copyFile(rel, destRoot, stripPrefix) {
  const src = path.join(ROOT, rel);
  const destRel = stripPrefix ? rel.replace(stripPrefix, '') : rel;
  const dest = path.join(destRoot, destRel);

  if (!fs.existsSync(src)) {
    console.warn('  ⚠️  跳过（不存在）:', rel);
    return false;
  }

  ensureDir(path.dirname(dest));

  if (useLink) {
    // 软链接：改 kit 立即生效
    try {
      if (fs.existsSync(dest) || fs.lstatSync(dest, { throwIfNoEntry: false })) {
        fs.unlinkSync(dest);
      }
    } catch (e) { /* 忽略 */ }
    try {
      fs.symlinkSync(path.relative(path.dirname(dest), src), dest);
      return true;
    } catch (e) {
      // Windows 无权限时降级为复制
      console.warn('  ⚠️  软链接失败，改为复制:', rel);
      fs.copyFileSync(src, dest);
      return true;
    }
  }

  fs.copyFileSync(src, dest);
  return true;
}

function sync() {
  console.log('');
  console.log('同步 kit 到 extension/');
  console.log('模式:', useLink ? '软链接（改 kit 立即生效）' : '复制（正式打包）');
  console.log('');

  ensureDir(KIT_DEST);
  ensureDir(CONTRACT_DEST);

  let kitCount = 0;
  console.log('kit 文件（保持原目录结构）:');
  KIT_FILES.forEach(function (rel) {
    if (copyFile(rel, KIT_DEST, null)) {
      kitCount++;
      console.log('  ✓', rel);
    }
  });

  let contractCount = 0;
  console.log('契约层（prompt-builder 放到 contract/ 根）:');
  CONTRACT_FILES.forEach(function (rel) {
    if (copyFile(rel, CONTRACT_DEST, /^06-contract\//)) {
      contractCount++;
      console.log('  ✓', rel.replace(/^06-contract\//, ''));
    }
  });

  console.log('');
  console.log('完成：' + kitCount + ' 个 kit 文件 + ' + contractCount + ' 个契约文件');
  console.log('');
}

/* ==========================================================================
   校验
   ========================================================================== */

function verify() {
  console.log('校验：');

  const checks = [
    { file: path.join(KIT_DEST, '02-tokens/tokens.json'), name: 'tokens.json' },
    { file: path.join(KIT_DEST, '03-components/classnames.json'), name: 'classnames.json' },
    { file: path.join(KIT_DEST, '01-rules/RULES.md'), name: 'RULES.md' },
    { file: path.join(KIT_DEST, '06-contract/PAGE-ANALYZER.md'), name: 'PAGE-ANALYZER.md' },
    { file: path.join(CONTRACT_DEST, 'prompt-builder.js'), name: 'prompt-builder.js' }
  ];

  let ok = true;
  checks.forEach(function (c) {
    const exists = fs.existsSync(c.file);
    console.log('  ' + (exists ? '✓' : '✗') + ' ' + c.name);
    if (!exists) ok = false;
  });

  // 校验 JSON 可解析
  try {
    const cn = JSON.parse(fs.readFileSync(path.join(KIT_DEST, '03-components/classnames.json'), 'utf8'));
    console.log('  ✓ classnames 有 ' + cn.allClasses.length + ' 个类名');
  } catch (e) {
    console.log('  ✗ classnames.json 解析失败: ' + e.message);
    ok = false;
  }

  try {
    const t = JSON.parse(fs.readFileSync(path.join(KIT_DEST, '02-tokens/tokens.json'), 'utf8'));
    const colorGroups = Object.keys(t.semantic || {}).filter(function (k) { return k.charAt(0) !== '$'; });
    console.log('  ✓ tokens 有 ' + colorGroups.length + ' 个颜色分组');
  } catch (e) {
    console.log('  ✗ tokens.json 解析失败: ' + e.message);
    ok = false;
  }

  console.log('');
  return ok;
}

/* ==========================================================================
   watch
   ========================================================================== */

function watch() {
  console.log('监听 kit 变化中… (Ctrl+C 退出)');
  console.log('');

  let timer = null;
  const watchDirs = [
    '01-rules', '02-tokens', '03-components', '04-patterns', '05-gaps', '06-contract'
  ];

  watchDirs.forEach(function (dir) {
    const full = path.join(ROOT, dir);
    if (!fs.existsSync(full)) return;

    fs.watch(full, { recursive: true }, function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        console.log('[' + new Date().toLocaleTimeString() + '] 检测到变化，重新同步…');
        sync();
        verify();
        console.log('👉 记得在 chrome://extensions 点刷新');
        console.log('');
      }, 500);
    });
  });
}

/* ==========================================================================
   主流程
   ========================================================================== */

sync();
const ok = verify();

if (useWatch) {
  watch();
} else if (ok) {
  console.log('下一步：');
  console.log('  1. 打开 chrome://extensions');
  console.log('  2. 开启「开发者模式」');
  console.log('  3. 点「加载已解压的扩展程序」，选 extension/ 目录');
  console.log('');
} else {
  console.log('⚠️  校验未通过，插件可能无法正常工作');
  process.exit(1);
}
