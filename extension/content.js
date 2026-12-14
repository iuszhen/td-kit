/**
 * content.js —— 页面结构提取
 *
 * 跑在目标页面上，把 DOM 转成 AI 能理解的结构化描述。
 *
 * 关键设计：
 *   不是把原始 HTML 丢给 AI（那样 AI 只会「缩小」），
 *   而是先做一层语义提取：
 *     - 识别页面类型（表格/表单/列表/框架）
 *     - 提取表头和数据
 *     - 标记交互元素
 *   然后 AI 拿到的是「这是一个 9 列表格，表头是…，数据是…」，
 *   而不是一堆无语义的 div。
 */

(function () {
  'use strict';

  if (window.__tdkitInjected) return;
  window.__tdkitInjected = true;

  /* ==========================================================================
     工具
     ========================================================================== */

  const MAX_TABLE_ROWS = 5;      // 表格最多取几行样本
  const MAX_LIST_ITEMS = 3;      // 列表最多取几项
  // 最终 HTML 上限。
  // 原来 18000，但复杂表单页（30+ 字段、多层 Tab）会撞到，
  // 一截断 AI 就只能看到前半截表单。放到 40000，
  // 约合 1 万 tokens，现代模型都吃得下。
  const MAX_HTML_LEN = 40000;

  /**
   * 判断元素是否可见
   *
   * 为什么不用 getBoundingClientRect 做主要判据：
   *   有些元素在加载初期、或在某些布局模式下宽高为 0，
   *   但内容其实是要抓的。只用样式判断更稳。
   */
  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;

    // 显式 hidden
    if (el.hasAttribute && el.hasAttribute('hidden')) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;

    // 内联 style 里的 display:none / visibility:hidden
    const inlineStyle = el.getAttribute && el.getAttribute('style');
    if (inlineStyle && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(inlineStyle)) {
      return false;
    }

    // 计算样式
    let cs;
    try {
      cs = getComputedStyle(el);
    } catch (e) {
      return true; // 拿不到样式就假定可见
    }
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') {
      return false;
    }
    if (cs.opacity === '0' && cs.position !== 'fixed') return false;

    return true;
  }

  /**
   * 是否被隐藏（只判断自己，不递归查父级）
   *
   * 用途：隐藏的弹窗/表单也要提取，但要标出来「这个是隐藏的」。
   */
  function isHidden(el) {
    return !isVisible(el);
  }

  /**
   * 是否在隐藏的祖先里
   *
   * 弹窗常见结构：外层 .modal 有 display:none，里面全是好的。
   * 只看子元素自身是「可见」的，但实际整个被藏着。
   */
  function hasHiddenAncestor(el) {
    var node = el.parentElement;
    var depth = 0;
    while (node && node !== document.body && depth < 12) {
      if (!isVisible(node)) return true;
      node = node.parentElement;
      depth++;
    }
    return false;
  }

  /**
   * 元素是否「算进来」
   *
   * 规则：可见的要，隐藏的也要 —— 但隐藏的会在结果里标注。
   * 唯一排除：脚本、样式这类没意义的标签（在 simplifyHtml 里处理）。
   */
  function includeElement(el) {
    if (!el || el.nodeType !== 1) return false;
    return true;
  }

  /**
   * 判断元素是否有实际内容（用于跳过空壳容器）
   */
  function hasContent(el) {
    const t = textOf(el);
    if (t.length > 0) return true;
    // 有这些标签也算有内容
    return !!el.querySelector('img, input, select, textarea, svg, canvas, button, table');
  }

  function textOf(el) {
    if (!el) return '';
    return (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  }

  function shortText(el, max) {
    const t = textOf(el);
    return t.length > (max || 60) ? t.slice(0, max || 60) + '…' : t;
  }

  /* ==========================================================================
     结构识别
     ========================================================================== */

  /**
   * 判断页面主要类型
   */
  function detectPageType() {
    const signals = {
      tables: document.querySelectorAll('table, .el-table, .ant-table, [role="table"]').length,
      forms: document.querySelectorAll('form, .el-form, .ant-form, [role="form"]').length,
      inputs: document.querySelectorAll('input:not([type=hidden]), select, textarea').length,
      lists: document.querySelectorAll('ul, ol, .el-card, .ant-card').length,
      navs: document.querySelectorAll('nav, .el-menu, .ant-menu, aside').length,
      dialogs: document.querySelectorAll('.el-dialog, .ant-modal, [role="dialog"]').length,
      iframes: document.querySelectorAll('iframe').length,
      charts: document.querySelectorAll('canvas, svg[class*="chart"]').length
    };

    let type = 'unknown';
    if (signals.tables > 0) type = 'table-list';
    else if (signals.forms > 0 || signals.inputs >= 3) type = 'form';
    else if (signals.charts > 0) type = 'dashboard';
    else if (signals.lists > 0) type = 'list';

    return { type, signals };
  }

  /**
   * 提取表格：表头 + 样本行
   */
  function extractTables() {
    const results = [];
    const tables = document.querySelectorAll('table, .el-table, .ant-table');

    // 这些列是「操作列」，对移动端转换没有信息价值，但要记住位置以便对齐
    const SKIP_HEADERS = ['操作', '操作栏', ''];

    tables.forEach(function (table, idx) {
      if (idx >= 6) return;
      // 隐藏的表格也要提取（弹窗里的明细表可能是藏着的）
      var hiddenTbl = isHidden(table) || hasHiddenAncestor(table);

      // 表头（保留原始顺序，记录哪些列要跳过）
      const ths = table.querySelectorAll('thead th, .el-table__header th');
      const headerRaw = Array.from(ths).map(function (th) { return shortText(th, 20); });

      const headers = [];
      const skipIndexes = [];
      headerRaw.forEach(function (h, i) {
        if (SKIP_HEADERS.indexOf(h) >= 0) {
          skipIndexes.push(i);
        } else {
          headers.push(h);
        }
      });

      // 数据行：按表头的位置过滤，保证行列对齐
      const rows = [];
      const trs = table.querySelectorAll('tbody tr, .el-table__body tr');
      for (let i = 0; i < Math.min(trs.length, MAX_TABLE_ROWS); i++) {
        const tds = trs[i].querySelectorAll('td, .el-table__cell');
        const cells = [];
        Array.from(tds).forEach(function (td, ci) {
          if (skipIndexes.indexOf(ci) >= 0) return;
          cells.push(shortText(td, 40));
        });
        if (cells.some(function (c) { return c; })) {
          rows.push(cells);
        }
      }

      if (headers.length || rows.length) {
        results.push({
          index: idx,
          columnCount: headers.length,
          skippedColumns: skipIndexes.length,
          headers: headers,
          sampleRows: rows,
          rowCount: trs.length,
          hidden: !!hiddenTbl
        });
      }
    });

    return results;
  }

  /**
   * 提取表单字段
   */
  function extractForms() {
    const fields = [];
    const inputs = document.querySelectorAll('input:not([type=hidden]), select, textarea');

    inputs.forEach(function (el, idx) {
      if (idx >= 60) return;
      // 隐藏的表单也要（新增弹窗、抽屉里的字段）
      var hidden = isHidden(el) || hasHiddenAncestor(el);

      // 找 label
      let label = '';
      if (el.id) {
        const lbl = document.querySelector('label[for="' + el.id + '"]');
        if (lbl) label = shortText(lbl, 20);
      }
      if (!label) {
        const parent = el.closest('.el-form-item, .ant-form-item, .form-item, .field, td');
        if (parent) {
          const lblEl = parent.querySelector('label, .el-form-item__label, .ant-form-item__label');
          if (lblEl) label = shortText(lblEl, 20);
        }
      }
      if (!label) {
        const sibling = el.previousElementSibling;
        if (sibling && /^(LABEL|SPAN|DIV)$/.test(sibling.tagName)) {
          label = shortText(sibling, 20);
        }
      }

      const type = el.tagName === 'SELECT' ? 'select'
        : el.tagName === 'TEXTAREA' ? 'textarea'
        : (el.type || 'text');

      const required = el.hasAttribute('required')
        || (el.closest('.el-form-item') && el.closest('.el-form-item').classList.contains('is-required'));

      const placeholder = el.getAttribute('placeholder') || '';

      // label 兜底顺序：关联 label > 容器内 label > 前一个兄弟 > placeholder > 选项文本
      if (!label && placeholder) {
        // 地址栏类输入框没有 label，用 placeholder 当语义（去掉「请选择」「请输入」前缀）
        label = placeholder.replace(/^(请输入|请选择|搜索)\s*/g, '') || placeholder;
      }
      if (!label && el.tagName === 'SELECT' && el.options.length) {
        label = (el.options[0].text || '').replace(/^(全部|请选择)\s*/g, '') || '选择项';
      }

      fields.push({
        label: label || ('字段' + (idx + 1)),
        type: type,
        required: !!required,
        placeholder: placeholder,
        hasRealLabel: !!(el.id && document.querySelector('label[for="' + el.id + '"]')),
        hidden: !!hidden,
        options: el.tagName === 'SELECT'
          ? Array.from(el.options).slice(0, 8).map(function (o) { return o.text.trim(); })
          : undefined
      });
    });

    return fields;
  }

  /**
   * 提取列表项（非表格的重复结构）
   */
  function extractListItems() {
    const candidates = document.querySelectorAll('.el-card, .ant-card, .list-item, li');
    const items = [];

    for (let i = 0; i < candidates.length && items.length < MAX_LIST_ITEMS; i++) {
      const el = candidates[i];
      if (!isVisible(el) && !hasHiddenAncestor(el) && !el.querySelector("input,select,textarea,table")) continue;
      const t = shortText(el, 120);
      if (t && t.length > 5) items.push(t);
    }

    return items;
  }

  /**
   * 提取导航结构
   */
  function extractNav() {
    const navs = [];
    const items = document.querySelectorAll('nav a, .el-menu-item, .ant-menu-item, aside a, .sidebar a');

    items.forEach(function (el, idx) {
      if (idx >= 15) return;
      const t = shortText(el, 20);
      if (t) navs.push(t);
    });

    return Array.from(new Set(navs));
  }

  /**
   * 提取顶部 Tab
   */
  function extractTabs() {
    const tabs = [];
    const els = document.querySelectorAll('.el-tabs__item, .ant-tabs-tab, [role="tab"]');
    els.forEach(function (el, idx) {
      if (idx >= 10) return;
      const t = shortText(el, 20);
      if (t) tabs.push(t);
    });
    return tabs;
  }

  /**
   * 提取操作按钮（用于判断有哪些动作）
   */
  /**
   * 判断按钮所处的位置类别
   *
   * 为什么需要：
   *   后台页面有一堆「全局按钮」——顶栏的下载/消息/待办/AI助手、
   *   侧栏折叠、页面右上角的通知。
   *   这些和当前业务页面无关。
   *
   *   之前不分类，AI 看到「页面操作按钮：下载 / 消息 / 待办 / AI助手 / 保存」，
   *   很容易把「下载」当成主要内容，直接设计出一个「下载记录」页面。
   *
   * @returns {'global-top'|'global-side'|'main'|'batch'}
   */
  function classifyButton(el) {
    var node = el;
    var depth = 0;

    while (node && node !== document.body && depth < 12) {
      var cls = (node.className && node.className.baseVal !== undefined)
        ? node.className.baseVal : (node.className || '');
      var id = node.id || '';
      var tag = (node.tagName || '').toLowerCase();
      var role = node.getAttribute ? (node.getAttribute('role') || '') : '';

      var joined = (cls + ' ' + id).toLowerCase();

      // 顶栏：header / navbar / topbar / app-header
      if (/navbar|topbar|app-header|page-header|global-header|layout-header/.test(joined) ||
          (tag === 'header') ||
          role === 'banner') {
        return 'global-top';
      }

      // 侧栏：sidebar / aside / menu / drawer-nav
      if (/sidebar|sider|aside|left-menu|nav-menu|menu-container/.test(joined) ||
          (tag === 'aside') ||
          role === 'navigation') {
        return 'global-side';
      }

      node = node.parentElement;
      depth++;
    }

    // 再按位置判断：页面顶部 80px 内的，多半是顶栏
    try {
      var rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.top < 80) return 'global-top';
      // 左侧 200px 内的竖排
      if (rect.width > 0 && rect.left < 200 && rect.height < 60) return 'global-side';
    } catch (e) { /* 忽略 */ }

    return 'main';
  }

  function extractActions() {
    const main = [];      // 页面自己的操作：保存、提交、新增、查询
    const globalTop = []; // 顶栏：下载、消息、待办、AI助手、头像
    const globalSide = [];// 侧栏：折叠、菜单

    const els = document.querySelectorAll('button, .el-button, .ant-btn, a.btn, [role="button"]');
    Array.from(els).slice(0, 60).forEach(function (el) {
      var hiddenBtn = isHidden(el) || hasHiddenAncestor(el);
      if (hiddenBtn) return;

      const t = shortText(el, 12);
      if (!t || /^(×|x|关闭|close|⋯|\.\.\.)$/i.test(t)) return;

      var where = classifyButton(el);
      if (where === 'global-top') globalTop.push(t);
      else if (where === 'global-side') globalSide.push(t);
      else main.push(t);
    });

    function uniq(arr, n) {
      return Array.from(new Set(arr)).slice(0, n);
    }

    return {
      main: uniq(main, 12),
      globalTop: uniq(globalTop, 10),
      globalSide: uniq(globalSide, 6)
    };
  }

  /**
   * 识别 iframe 情况（企业系统常见）
   */
  function detectIframes() {
    const iframes = document.querySelectorAll('iframe');
    const info = [];
    iframes.forEach(function (f, idx) {
      if (idx >= 5) return;
      let accessible = false;
      let childDoc = null;
      try {
        childDoc = f.contentDocument;
        accessible = !!childDoc;
      } catch (e) {
        accessible = false;
      }
      info.push({
        src: f.src ? f.src.slice(0, 100) : '(无 src)',
        accessible: accessible,
        childTitle: accessible && childDoc.title ? childDoc.title.slice(0, 40) : ''
      });
    });
    return info;
  }

  /**
   * 生成简化 HTML（保留语义结构，去掉样式和脚本）
   */
  function simplifyHtml(root) {
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'LINK', 'META', 'SVG', 'PATH', 'HEAD']);
    const KEEP_ATTRS = new Set(['class', 'role', 'type', 'placeholder', 'colspan', 'rowspan', 'href', 'value']);

    // 深度上限放宽到 30。
    // 之前是 14，但真实后台（Element UI / Ant Design）表单字段
    // 常在 16-20 层 —— 超过就被丢弃，AI 只能看到外层布局，
    // 结果把表单页当列表页设计。这是实打实的坑。
    const MAX_DEPTH = 30;

    // 纯布局容器：如果本身没语义，可以压平（子元素直接上提）
    const LAYOUT_ONLY = /^(div|section|main|article|aside|span|form|header|footer)$/i;
    // 有语义的容器：必须保留标签
    const SEMANTIC = /^(table|thead|tbody|tr|td|th|ul|ol|li|nav|h1|h2|h3|h4|h5|h6|label|button|a|select|input|textarea|option|fieldset|legend|dialog|p|dl|dt|dd|figure|figcaption|img|br|hr)$/i;

    // 类名里有这些词的，说明是语义容器，不能压平
    const SEMANTIC_CLASS = /form-item|form__item|field|input-group|cell|row|col-|card|panel|tab|dialog|modal|drawer|table|list|menu|nav|header|footer|title|label|item|active|selected|current|checked|disabled|required|btn|button|link|tag|badge|status/i;

    /**
     * 判断一个 div/span 能不能压平
     *
     * 能压平的条件：
     *   1. 没有有意义的 class（纯布局壳）
     *   2. 或者 class 里没有语义关键词
     */
    function canFlatten(node, tag, attrStr) {
      if (!LAYOUT_ONLY.test(tag)) return false;
      if (!attrStr) return true;   // 没属性，肯定是纯壳

      // 有语义类名就保留
      const clsMatch = attrStr.match(/class="([^"]*)"/);
      if (clsMatch && SEMANTIC_CLASS.test(clsMatch[1])) return false;

      return true;
    }

    function walk(node, depth) {
      if (node.nodeType === 3) {
        const t = node.textContent.trim().replace(/\s+/g, ' ');
        return t ? escapeHtml(t.slice(0, 120)) : '';
      }
      if (node.nodeType !== 1) return '';

      const tag = node.tagName;
      if (SKIP_TAGS.has(tag)) return '';

      const attrs = [];
      for (const attr of Array.from(node.attributes || [])) {
        if (!KEEP_ATTRS.has(attr.name)) continue;
        let v = attr.value;
        if (attr.name === 'class') {
          v = v.split(/\s+/)
            .filter(function (c) { return c.length > 2 && !/^[a-z]?[0-9a-f]{5,}$/i.test(c) && !/^(css|sc)-/.test(c); })
            .slice(0, 5).join(' ');
          if (!v) continue;
        }
        if (attr.name === 'href') v = v.slice(0, 60);
        attrs.push(attr.name + '="' + escapeHtml(v.slice(0, 120)) + '"');
      }

      const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';

      // 超深时：不再丢弃，而是把子内容直接上提（不套壳）
      const tooDeep = depth >= MAX_DEPTH;

      const children = Array.from(node.childNodes).map(function (c) {
        return walk(c, depth + 1);
      }).join('');

      // 叶子元素（input 等）即使没子内容也要保留
      const isVoid = /^(IMG|INPUT|SELECT|TEXTAREA|BR|HR)$/i.test(tag);

      if (!children && !isVoid) return '';

      // 超深 或 纯布局壳 → 压平，直接返回子内容
      if (tooDeep || canFlatten(node, tag, attrStr)) {
        return children;
      }

      const t = tag.toLowerCase();

      // input/select 这类补上结束标签，方便 AI 读懂
      if (isVoid && !children) {
        return '<' + t + attrStr + '></' + t + '>';
      }

      return '<' + t + attrStr + '>' + children + '</' + t + '>';
    }

    function escapeHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    let html = walk(root || document.body, 0);

    // 超长截断 —— 但按标签边界切，避免切坏
    if (html.length > MAX_HTML_LEN) {
      const cut = html.lastIndexOf('>', MAX_HTML_LEN);
      html = html.slice(0, cut > 0 ? cut + 1 : MAX_HTML_LEN) + '\n<!-- 已截断 -->';
    }
    return html;
  }

  /* ==========================================================================
     iframe 穿透
     ========================================================================== */

  /**
   * 从同域 iframe 里提取内容
   *
   * 企业后台常见「框架页 + iframe 内容区」。
   * 同域的直接读，跨域的读不到（浏览器限制，无解）。
   */
  function extractIframeContents() {
    var results = [];
    var frames = document.querySelectorAll('iframe');

    Array.from(frames).slice(0, 5).forEach(function (frame) {
      var doc = null;
      try {
        doc = frame.contentDocument;
      } catch (e) {
        doc = null;
      }

      if (!doc || !doc.body || !doc.body.innerHTML) {
        results.push({
          src: (frame.src || '').slice(0, 120),
          accessible: false,
          reason: '跨域，浏览器不允许读取'
        });
        return;
      }

      try {
        var tables = [];
        var thEls = doc.querySelectorAll('thead th');
        var trs = doc.querySelectorAll('tbody tr');
        if (thEls.length || trs.length) {
          var headers = Array.from(thEls).map(function (t) { return shortText(t, 20); })
            .filter(function (t) { return t && SKIP_HEADERS.indexOf(t) < 0; });
          var rows = [];
          for (var i = 0; i < Math.min(trs.length, MAX_TABLE_ROWS); i++) {
            var cells = Array.from(trs[i].querySelectorAll('td')).map(function (td) {
              return shortText(td, 40);
            });
            if (cells.some(function (c) { return c; })) rows.push(cells);
          }
          if (headers.length || rows.length) {
            tables.push({ headers: headers, sampleRows: rows, rowCount: trs.length, hidden: false });
          }
        }

        var fields = [];
        Array.from(doc.querySelectorAll('input:not([type=hidden]), select, textarea'))
          .slice(0, 50)
          .forEach(function (el, i) {
            var type = el.tagName === 'SELECT' ? 'select'
              : el.tagName === 'TEXTAREA' ? 'textarea' : (el.type || 'text');
            fields.push({
              label: el.getAttribute('placeholder') || el.getAttribute('name') || ('字段' + (i + 1)),
              type: type,
              required: el.hasAttribute('required'),
              placeholder: el.getAttribute('placeholder') || '',
              hidden: isHidden(el),
              options: el.tagName === 'SELECT'
                ? Array.from(el.options).slice(0, 8).map(function (o) { return o.text.trim(); })
                : undefined
            });
          });

        results.push({
          src: (frame.src || (doc.location && doc.location.href) || '').slice(0, 120),
          accessible: true,
          title: doc.title || '',
          tables: tables,
          forms: fields
        });
      } catch (e) {
        results.push({
          src: (frame.src || '').slice(0, 120),
          accessible: false,
          reason: '读取异常：' + e.message
        });
      }
    });

    return results;
  }

  /* ==========================================================================
     主内容识别
     ========================================================================== */

  /**
   * 判断页面「主体」是什么
   *
   * 为什么要这个：
   *   后台系统一个页面常混着多种东西：
   *   上面是新增表单，下面是联系人/银行信息两个空表格。
   *   不判断的话，AI 会拿空表格去设计，完全跑偏。
   *
   * 判断依据（按优先级）：
   *   1. 表单字段数 ≥ 5 且有标题含「新增/编辑/申请/登记」→ 表单页为主
   *   2. 有数据行的表格（rowCount > 0）→ 列表页为主
   *   3. 都没有 → 表单/列表各算
   */
  /**
   * 找当前打开的弹窗/抽屉
   *
   * 为什么关键：
   *   后台常见「列表页 + 点新增弹出表单」。
   *   这时页面上既有 30 行列表数据，也有 20 个表单字段。
   *   如果不看弹窗，会按「有数据表格」判成列表页，
   *   AI 就把列表又设计一遍 —— 但用户明明是在填新增表单。
   *
   * @returns {{found, el, title, fieldCount, tableCount, kind}}
   */
  function detectActiveDialog() {
    var selectors = [
      '[role="dialog"]',
      '[role="alertdialog"]',
      '.el-dialog', '.el-drawer', '.el-message-box',
      '.ant-modal', '.ant-drawer',
      '.ivu-modal', '.ivu-drawer',
      '.layui-layer',
      '[class*="modal"][class*="dialog"]',
      '[class*="dialog__"]',
      '[class*="drawer__"]'
    ];

    var candidates = [];
    try {
      document.querySelectorAll(selectors.join(',')).forEach(function (el) {
        if (!isVisible(el)) return;

        // 宽高检查只作参考，不作硬门槛。
        // 原因：弹窗淡入动画刚开始时宽高可能是 0，
        // 这时候排除会漏掉真正打开的弹窗。
        // 真正的判据是「里面有没有字段」。
        var rect = el.getBoundingClientRect();
        var tooSmall = rect.width > 0 && rect.width < 120;

        var fields = el.querySelectorAll('input:not([type=hidden]), select, textarea').length;
        var tables = el.querySelectorAll('table').length;

        if (fields === 0 && tables === 0) return;
        if (tooSmall && fields < 3) return;   // 确实太小又没有字段，肯定是 tooltip

        candidates.push({
          el: el,
          fields: fields,
          tables: tables,
          area: rect.width * rect.height,
          title: (function () {
            // 1. 先找带 title 类的
            var titleSel = [
              '[class*="header"] [class*="title"]',
              '[class*="dialog__title"]',
              '[class*="modal__title"]',
              '[class*="drawer__title"]',
              '[class*="title"]'
            ];
            for (var i = 0; i < titleSel.length; i++) {
              var t = el.querySelector(titleSel[i]);
              if (t) {
                var txt = textOf(t).trim().slice(0, 40);
                if (txt) return txt;
              }
            }

            // 2. 退一步：header 里直接取文字（header 里常常就是标题 + 关闭按钮）
            var header = el.querySelector(
              '[class*="header"], [class*="head"], header'
            );
            if (header) {
              var ht = textOf(header).trim()
                .replace(/[×✕✖]\s*$/, '')   // 去掉结尾的关闭符
                .slice(0, 40);
              if (ht) return ht;
            }

            // 3. 再退：aria-label
            return el.getAttribute('aria-label') || '';
          })()
        });
      });
    } catch (e) {
      return { found: false };
    }

    if (!candidates.length) return { found: false };

    // 选「字段最多」的那个（弹窗一般比 tooltip 内容多）
    candidates.sort(function (a, b) { return b.fields - a.fields || b.area - a.area; });
    var best = candidates[0];

    var kind = 'modal';
    var cls = (best.el.className || '') + '';
    if (/drawer/i.test(cls)) kind = 'drawer';

    return {
      found: true,
      el: best.el,
      title: best.title,
      fieldCount: best.fields,
      tableCount: best.tables,
      kind: kind
    };
  }

  /**
   * 判断页面是否有「看板 / 首页」特征
   *
   * 特征：图表容器、大号统计数字、卡片式指标
   * 这类页面既没表单也没数据表格，靠这些信号识别
   */
  function hasDashboardSignals() {
    // 图表容器
    var chartSel = 'canvas, svg.chart, [class*="chart"], [class*="echarts"], ' +
      '[class*="g2-"], [class*="highcharts"], [id*="chart"]';
    var charts = document.querySelectorAll(chartSel);
    if (charts.length >= 1) return true;

    // 大号数字（统计卡片）
    try {
      var bigNumbers = 0;
      document.querySelectorAll('span, div, p, h2, h3, h4').forEach(function (el) {
        if (el.children.length > 0) return;   // 只看叶子
        var t = (el.textContent || '').trim();
        // 纯数字或带千分位/百分号，且长度够
        if (/^[\d,.]{3,}(%|万|亿|元)?$/.test(t)) {
          var fs = parseFloat(getComputedStyle(el).fontSize) || 0;
          if (fs >= 18) bigNumbers++;
        }
      });
      if (bigNumbers >= 3) return true;
    } catch (e) { /* 忽略 */ }

    // 卡片式指标容器
    var cards = document.querySelectorAll(
      '[class*="stat"], [class*="metric"], [class*="kpi"], [class*="overview"], [class*="summary-card"]'
    );
    if (cards.length >= 3) return true;

    return false;
  }

  function detectPrimaryContent(tables, forms) {
    var visibleForms = forms.filter(function (f) { return !f.hidden; });
    var filledTables = tables.filter(function (t) { return t.rowCount > 0; });
    var emptyTables = tables.filter(function (t) { return t.rowCount === 0; });

    // ★ 最高优先级：有打开的弹窗/抽屉，且里面有表单
    //   这时用户就是要看那个表单，后面的列表是背景
    var dialog = detectActiveDialog();

    var titleText = (document.title || '') + ' ' + (
      document.querySelector('h1, h2, h3, .page-title, .title') ?
      textOf(document.querySelector('h1, h2, h3, .page-title, .title')) : ''
    );

    var looksLikeForm = visibleForms.length >= 5 &&
      /新增|编辑|申请|登记|填写|创建|修改/.test(titleText);

    var result = {
      primary: 'unknown',
      reason: '',
      formFieldCount: visibleForms.length,
      filledTableCount: filledTables.length,
      emptyTableCount: emptyTables.length,
      dialog: dialog.found ? {
        title: dialog.title,
        kind: dialog.kind,
        fieldCount: dialog.fieldCount
      } : null
    };

    // 弹窗优先判定
    if (dialog.found && dialog.fieldCount >= 3) {
      result.primary = 'dialog-form';
      result.reason = '页面上有打开的' + (dialog.kind === 'drawer' ? '抽屉' : '弹窗') +
        (dialog.title ? '「' + dialog.title + '」' : '') +
        '，里面有 ' + dialog.fieldCount + ' 个表单字段';

      if (filledTables.length > 0) {
        result.note = '背景页有 ' + filledTables.length +
          ' 个带数据的表格，但那是列表页的内容，不是当前要设计的对象';
      }
      return result;
    }

    if (looksLikeForm && filledTables.length === 0) {
      result.primary = 'form';
      result.reason = '页面有 ' + visibleForms.length + ' 个表单字段，标题像「新增/编辑」，且没有带数据的表格';
    } else if (looksLikeForm && filledTables.length > 0) {
      result.primary = 'form-with-subtables';
      result.reason = '主体是表单（' + visibleForms.length + ' 个字段），下方带 ' +
        filledTables.length + ' 个子表（明细/联系人/附件之类）';
    } else if (filledTables.length > 0) {
      result.primary = 'table-list';
      result.reason = '有 ' + filledTables.length + ' 个带数据的表格';
    } else if (visibleForms.length > 0) {
      result.primary = 'form';
      result.reason = '有 ' + visibleForms.length + ' 个表单字段';
    } else if (emptyTables.length > 0) {
      result.primary = 'empty-table';
      result.reason = '只有 ' + emptyTables.length + ' 个空表格，没有数据';
    } else if (hasDashboardSignals()) {
      // 没有表单也没有数据表格，但有图表/统计数字 → 看板页
      result.primary = 'dashboard';
      result.reason = '没有表单和数据表格，但有图表或统计数字区域';
    }

    if (emptyTables.length && result.primary !== 'empty-table') {
      result.note = '页面还有 ' + emptyTables.length +
        ' 个空表格（如联系人/银行信息），它们是子表，不要当成主列表设计';
    }

    return result;
  }

  /* ==========================================================================
     页面快照
     ==========================================================================
     目的：把当前页面「另存为」一个能独立展示的 HTML。
     在对比视图左边显示，让用户核对提取是否齐全。

     和 simplifyHtml 的区别：
       simplifyHtml 是给 AI 读的（丢样式、精简标签）
       captureSnapshot 是给人看的（保留样式、能滚动）

     做法：
       1. 克隆 documentElement
       2. 移除所有 script / iframe（安全和体积）
       3. 把 <link rel=stylesheet> 换成内联 <style>
       4. 图片 src 保持原样（同站能加载，跨站可能裂）
       5. 补一段基础样式，修正 fixed 定位
     ========================================================================== */

  /**
   * 收集所有 CSS 规则，内联成一段 style 文本
   */
  function collectStyles() {
    var chunks = [];

    // 1. 先把 <style> 标签里的直接搬过来
    document.querySelectorAll('style').forEach(function (s) {
      if (s.textContent && s.textContent.trim()) {
        chunks.push(s.textContent);
      }
    });

    // 2. 再尝试读外部样式表
    var sheets = Array.from(document.styleSheets);
    sheets.forEach(function (sheet) {
      // 由 <style> 产生的已经在上面收过了
      if (sheet.ownerNode && sheet.ownerNode.tagName === 'STYLE') return;

      try {
        var rules = sheet.cssRules;   // 跨域这里会抛
        if (!rules) return;
        var text = '';
        for (var i = 0; i < rules.length; i++) {
          text += rules[i].cssText + '\n';
        }
        if (text) chunks.push(text);
      } catch (e) {
        // 跨域样式表读不到 cssRules
        // 退回：用 <link> 指向原地址（同站能加载，跨站可能失败）
        if (sheet.href) {
          chunks.push('/* 跨域样式表，退回 link */');
        }
      }
    });

    return chunks.join('\n');
  }

  /**
   * 收集跨域样式表的 href（读不到规则的，只能靠 link 引用）
   */
  function collectRemoteStyles() {
    var hrefs = [];
    Array.from(document.styleSheets).forEach(function (sheet) {
      if (sheet.ownerNode && sheet.ownerNode.tagName === 'STYLE') return;
      try {
        if (sheet.cssRules) return;   // 能读到，已经内联了
      } catch (e) {
        if (sheet.href) hrefs.push(sheet.href);
      }
    });
    return hrefs;
  }

  /**
   * 生成页面快照
   *
   * @param {number} maxLen 最大字符数，防止太大
   * @returns {{html: string, size: number, truncated: boolean, notes: string[]}}
   */
  function captureSnapshot(maxLen) {
    maxLen = maxLen || 1200000;   // 约 1.2MB
    var notes = [];

    var clone = document.documentElement.cloneNode(true);

    // 1. 移除 script（不执行，避免干扰）
    clone.querySelectorAll('script').forEach(function (n) { n.remove(); });

    // 2. 移除原始 style / link，稍后统一注入
    clone.querySelectorAll('style, link[rel="stylesheet"]').forEach(function (n) { n.remove(); });

    // 3. 移除 iframe（内容可能拿不到，留着是空白框）
    var iframeCount = clone.querySelectorAll('iframe').length;
    clone.querySelectorAll('iframe').forEach(function (n) {
      var ph = document.createElement('div');
      ph.setAttribute('style',
        'padding:12px;border:1px dashed #ccc;color:#999;font-size:12px;text-align:center;background:#fafafa');
      ph.textContent = '（iframe 未包含在快照里）';
      n.parentNode.replaceChild(ph, n);
    });
    if (iframeCount) notes.push('移除了 ' + iframeCount + ' 个 iframe');

    // 4. 移除可能遮挡的浮层（弹窗遮罩、loading）
    var maskCount = 0;
    clone.querySelectorAll(
      '[class*="mask"], [class*="overlay"], [class*="loading"], [class*="spinner"]'
    ).forEach(function (n) {
      var cls = (n.className || '') + '';
      // 只移除全屏遮罩，避免误伤正常内容
      if (/mask|overlay|backdrop/i.test(cls)) {
        n.remove();
        maskCount++;
      }
    });
    if (maskCount) notes.push('移除了 ' + maskCount + ' 个遮罩层');

    // 5. 处理 canvas（快照里是空的，转成图片）
    var canvases = document.querySelectorAll('canvas');
    var cloneCanvases = clone.querySelectorAll('canvas');
    var canvasCount = 0;
    Array.from(canvases).forEach(function (srcCanvas, i) {
      try {
        var dataUrl = srcCanvas.toDataURL('image/png');
        var target = cloneCanvases[i];
        if (target && dataUrl && dataUrl.length > 100) {
          var img = document.createElement('img');
          img.src = dataUrl;
          img.setAttribute('style', 'max-width:100%');
          target.parentNode.replaceChild(img, target);
          canvasCount++;
        }
      } catch (e) {
        // 污染的画布读不出
      }
    });
    if (canvasCount) notes.push('导出了 ' + canvasCount + ' 个 canvas');

    // 6. 注入样式
    var inlineCss = collectStyles();
    var remoteHrefs = collectRemoteStyles();

    var headParts = [];
    headParts.push('<meta charset="UTF-8">');
    headParts.push('<meta name="viewport" content="width=1280">');

    remoteHrefs.forEach(function (href) {
      headParts.push('<link rel="stylesheet" href="' + href + '">');
    });

    // 快照专用修正样式
    var fixCss = [
      'html,body{margin:0;padding:0;}',
      // 把 fixed 改成 static，避免快照里浮在奇怪的位置
      'body *{max-width:100% !important;}',
      '*[style*="position: fixed"],*[style*="position:fixed"]{position:static !important;}',
      // 动画全部停掉
      '*{animation:none !important;transition:none !important;}'
    ].join('\n');

    headParts.push('<style>' + fixCss + '</style>');
    if (inlineCss) {
      headParts.push('<style>' + inlineCss + '</style>');
    }

    // 7. 组装
    var bodyHtml = clone.querySelector('body') ? clone.querySelector('body').innerHTML : clone.innerHTML;
    var html =
      '<!DOCTYPE html>\n<html>\n<head>\n' +
      headParts.join('\n') +
      '\n</head>\n<body>\n' +
      bodyHtml +
      '\n</body>\n</html>';

    // 8. 超长截断
    var truncated = false;
    if (html.length > maxLen) {
      html = html.slice(0, maxLen) + '\n<!-- 快照已截断 -->';
      truncated = true;
      notes.push('快照超过 ' + Math.round(maxLen / 1024) + 'KB，已截断');
    }

    return {
      html: html,
      size: html.length,
      truncated: truncated,
      notes: notes,
      title: document.title,
      url: location.href
    };
  }

  /**
   * 校验提取结果和 HTML 是否一致
   *
   * 用途：如果判定是「表单页」但简化 HTML 里连一个 input 都没有，
   * 说明 HTML 丢了内容，得提醒 —— 否则 AI 会按列表去设计。
   */
  function validateExtraction(analysis, html) {
    var issues = [];

    var inputCount = (html.match(/<input|<select|<textarea/gi) || []).length;

    // 表格要看三种形态：
    //   1. 原生 <table>
    //   2. Element UI 虚拟表格 .el-table（div 拼的）
    //   3. Ant Design .ant-table
    var hasNativeTable = /<table[\s>]/i.test(html);
    var hasDivTable = /class="[^"]*(el-table|ant-table|van-table|t-table)/i.test(html);
    var hasRoleTable = /role="table"/i.test(html);
    var tableInHtml = hasNativeTable || hasDivTable || hasRoleTable;

    var visibleForms = (analysis.forms || []).filter(function (f) { return !f.hidden; });

    // 判定是表单页，但 HTML 里没表单元素
    if ((analysis.primary.primary === 'form' ||
         analysis.primary.primary === 'form-with-subtables' ||
         analysis.primary.primary === 'dialog-form') &&
        inputCount === 0 && visibleForms.length > 0) {
      issues.push(
        '判定为表单页（' + visibleForms.length + ' 个字段），' +
        '但简化后的 HTML 里没有任何 input/select —— ' +
        'HTML 可能在深层嵌套中被截断了'
      );
    }

    // 提取到表格但 HTML 里也没有（任一形态都算）
    if ((analysis.tables || []).length > 0 && !tableInHtml) {
      issues.push(
        '提取到 ' + analysis.tables.length + ' 个表格，但 HTML 里找不到表格结构'
      );
    }

    // HTML 被截断
    if (html.indexOf('已截断') >= 0) {
      issues.push('简化 HTML 达到长度上限被截断，页面后半部分的字段 AI 看不到');
    }

    return issues;
  }

  /* ==========================================================================
     主提取函数
     ========================================================================== */

  function analyzePage() {
    const pageType = detectPageType();
    const tables = extractTables();
    const forms = extractForms();
    const listItems = extractListItems();
    const nav = extractNav();
    const tabs = extractTabs();
    const actions = extractActions();
    const iframes = detectIframes();
    const frameContents = extractIframeContents();
    const primary = detectPrimaryContent(tables, forms);

    // 简化 HTML
    const html = simplifyHtml(document.body);

    // 校验：判定结果和 HTML 是否对得上
    const issues = validateExtraction({ primary: primary, forms: forms, tables: tables }, html);

    // 快照用的也是同一份 html —— 保证「看到的」和「AI 收到的」一致
    // 之前是两条路径各算一遍，可能出现不一致

    // 结构化摘要（给 AI 看「这是什么页面」）
    const summary = buildSummary({
      pageType: pageType,
      tables: tables,
      forms: forms,
      listItems: listItems,
      nav: nav,
      tabs: tabs,
      actions: actions,
      iframes: iframes,
      frameContents: frameContents,
      primary: primary,
      issues: issues
    });

    return {
      url: location.href,
      title: document.title,
      pageType: pageType.type,
      signals: pageType.signals,
      tables: tables,
      forms: forms,
      issues: issues,
      listItems: listItems,
      nav: nav,
      tabs: tabs,
      actions: actions,
      iframes: iframes,
      frameContents: frameContents,
      primary: primary,
      summary: summary,
      html: html,
      extractedAt: new Date().toISOString()
    };
  }

  /**
   * 单个表单字段的描述行
   */
  function formFieldLine(f) {
    var line = f.label + ' [' + f.type + ']' + (f.required ? ' 必填' : '');
    if (f.placeholder) line += ' 占位「' + f.placeholder + '」';
    if (f.options && f.options.length) line += ' 选项：' + f.options.join('/');
    return line;
  }

  /**
   * 生成人/机器都能读的结构摘要
   */
  function buildSummary(d) {
    const lines = [];

    // 页面类型 —— 有主内容判定时以它为准，避免和下面的判定自相矛盾
    var primaryType = d.primary && d.primary.primary;
    var typeLabel;

    if (primaryType === 'dialog-form') {
      typeLabel = '弹窗表单（' +
        (d.primary.dialog && d.primary.dialog.title
          ? '「' + d.primary.dialog.title + '」'
          : '新增/编辑弹窗') + '）';
    } else if (primaryType === 'form' || primaryType === 'form-with-subtables') {
      typeLabel = primaryType === 'form-with-subtables'
        ? '表单页 + 子表'
        : '表单页（主体是填写表单）';
    } else if (primaryType === 'table-list') {
      typeLabel = '列表页（有表格，通常是有筛选的列表）';
    } else if (primaryType === 'empty-table') {
      typeLabel = '空表格页（没有数据）';
    } else if (primaryType === 'dashboard') {
      typeLabel = '看板页（图表 + 统计指标）';
    } else {
      typeLabel = {
        'table-list': '数据表格页（有表格，通常是有筛选的列表）',
        'form': '表单页',
        'list': '列表页',
        'dashboard': '数据看板',
        'unknown': '无法判断'
      }[d.pageType.type] || d.pageType.type;
    }

    lines.push('页面类型：' + typeLabel);

    // 主内容判定放在最前面 —— 这是最关键的信号，AI 必须先知道该设计什么
    if (d.primary && d.primary.primary !== 'unknown') {
      var labelMap = {
        'dialog-form': '🪟 弹窗/抽屉里的表单（当前正在填写，这才是要设计的对象）',
        'form': '📋 表单页（主体是填写表单）',
        'form-with-subtables': '📋 表单页 + 子表（主体是表单，下方列表是明细/附属信息）',
        'table-list': '📊 列表页（主体是数据表格）',
        'empty-table': '⚠️ 只有空表格，没有数据可参考',
        'dashboard': '📈 看板/首页（图表 + 统计指标）'
      };
      lines.push('');
      lines.push('## 主内容判定');
      lines.push(labelMap[d.primary.primary] || d.primary.primary);
      lines.push('依据：' + d.primary.reason);
      if (d.primary.note) lines.push('注意：' + d.primary.note);
      lines.push('');

      if (d.primary.primary === 'dialog-form') {
        lines.push('👉 **重点：用户现在打开的是弹窗表单，请把这个表单转成移动端页面。**');
        lines.push('   页面背景里的列表是上一层的列表页，**不要**把它当成主界面来设计。');
        lines.push('   移动端合理的做法是：整屏表单 + 底部固定操作栏（取消/提交）。');
      } else if (d.primary.primary === 'dashboard') {
        lines.push('👉 **这是看板/首页，请把图表和统计指标转成移动端展示。**');
        lines.push('   移动端合理做法：顶部关键指标卡片（2列）+ 下方图表纵向排列。');
        lines.push('   **不要**把顶栏的下载/消息/待办等全局功能做成页面主体。');
      } else {
        lines.push('👉 **设计时以主内容为准。** 如果是表单页，就按表单设计；下方的空表格是子表，');
        lines.push('   不要把它当成主列表。');
      }
    }

    // 提取质量问题 —— 明确告诉 AI 哪些信息可能不可靠
    if (d.issues && d.issues.length) {
      lines.push('');
      lines.push('## ⚠️ 提取质量提示');
      d.issues.forEach(function (issue) {
        lines.push('  - ' + issue);
      });
      lines.push('');
      lines.push('如果下面的 HTML 和上面的字段清单不一致，**以字段清单为准**，');
      lines.push('HTML 只作为结构参考。');
    }

    if (d.tables.length) {
      lines.push('');
      lines.push('## 表格');
      d.tables.forEach(function (t, i) {
        var flag = t.hidden ? ' [隐藏·可能是弹窗/抽屉里的]' : '';
        lines.push('表格 ' + (i + 1) + '：' + t.columnCount + ' 列，共 ' + t.rowCount + ' 行' + flag);
        if (t.headers.length) lines.push('  表头：' + t.headers.join(' | '));
        t.sampleRows.forEach(function (r, ri) {
          lines.push('  样本' + (ri + 1) + '：' + r.join(' | '));
        });
      });
    }

    if (d.forms.length) {
      var shownForms = d.forms.filter(function (f) { return !f.hidden; });
      var hiddenForms = d.forms.filter(function (f) { return f.hidden; });

      lines.push('');
      lines.push('## 表单字段（共 ' + d.forms.length + ' 个' +
        (hiddenForms.length ? '，其中 ' + hiddenForms.length + ' 个在隐藏区域' : '') + '）');

      if (shownForms.length) {
        lines.push('### 可见');
        shownForms.forEach(function (f) {
          lines.push('  - ' + formFieldLine(f));
        });
      }

      if (hiddenForms.length) {
        lines.push('');
        lines.push('### 隐藏（弹窗 / 抽屉 / 未展开区域）');
        lines.push('这些字段用户点击某个按钮后才会出现，通常是「新增」「编辑」表单。');
        hiddenForms.forEach(function (f) {
          lines.push('  - ' + formFieldLine(f));
        });
      }
    }

    if (d.tabs.length) {
      lines.push('');
      lines.push('## 顶部 Tab（' + d.tabs.length + ' 个）：' + d.tabs.join(' | '));
    }

    if (d.nav.length) {
      lines.push('');
      lines.push('## 导航（' + d.nav.length + ' 项）：' + d.nav.join(' / '));
    }

    // 操作按钮 —— 必须分类，否则 AI 会把顶栏的「下载」当主要内容
    var acts = d.actions || {};
    var hasAnyAction = (acts.main && acts.main.length) ||
      (acts.globalTop && acts.globalTop.length) ||
      (acts.globalSide && acts.globalSide.length);

    if (hasAnyAction) {
      lines.push('');

      if (acts.main && acts.main.length) {
        lines.push('## 页面操作按钮（当前业务页的）：' + acts.main.join(' / '));
      }

      if (acts.globalTop && acts.globalTop.length) {
        lines.push('');
        lines.push('## 顶栏全局按钮：' + acts.globalTop.join(' / '));
        lines.push('⛔ 以上是系统级功能（下载中心、消息、待办、AI 助手等），');
        lines.push('   **不属于当前页面内容，绝对不要以它们为主题设计页面。**');
      }

      if (acts.globalSide && acts.globalSide.length) {
        lines.push('');
        lines.push('## 侧栏/导航按钮：' + acts.globalSide.join(' / '));
        lines.push('⛔ 同样属于全局框架，不要当作页面主体。');
      }
    }

    if (d.iframes.length) {
      lines.push('');
      lines.push('## iframe（' + d.iframes.length + ' 个）');
      d.iframes.forEach(function (f) {
        lines.push('  - ' + f.src + (f.accessible ? ' [可访问]' : ' [⚠️ 跨域，读不到内容]'));
      });
      const blocked = d.iframes.filter(function (f) { return !f.accessible; }).length;
      if (blocked === d.iframes.length) {
        lines.push('  ⚠️ 所有 iframe 都读不到。如果页面主体在 iframe 里，提取的内容可能不完整。');
      }
    }

    // iframe 里的实际内容
    if (d.frameContents && d.frameContents.length) {
      var readable = d.frameContents.filter(function (f) { return f.accessible; });
      if (readable.length) {
        lines.push('');
        lines.push('## iframe 里的内容（' + readable.length + ' 个可读）');
        readable.forEach(function (f, i) {
          lines.push('iframe ' + (i + 1) + '：' + (f.title || f.src || '(无标题)'));
          if (f.tables && f.tables.length) {
            f.tables.forEach(function (t) {
              lines.push('  表格：' + t.headers.join(' | ') + '（' + t.rowCount + ' 行）');
              t.sampleRows.forEach(function (r, ri) {
                lines.push('  样本' + (ri + 1) + '：' + r.join(' | '));
              });
            });
          }
          if (f.forms && f.forms.length) {
            var vf = f.forms.filter(function (x) { return !x.hidden; });
            lines.push('  表单字段（' + vf.length + ' 个可见 / 共 ' + f.forms.length + '）：');
            vf.slice(0, 30).forEach(function (x) {
              lines.push('    - ' + formFieldLine(x));
            });
          }
        });
      }
    }

    return lines.join('\n');
  }

  /* ==========================================================================
     消息监听
     ========================================================================== */

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    // 探活：对比视图用它判断 content script 注入没
    if (msg.action === 'ping') {
      // 统一返回格式：ok + injected 都要有，
      // background 用 injected 判断，compare 用 ok 判断
      sendResponse({ ok: true, injected: true, v: 2 });
      return true;
    }

    if (msg.action === 'analyzePage') {
      try {
        const result = analyzePage();
        sendResponse({ ok: true, data: result });
      } catch (e) {
        sendResponse({ ok: false, error: e.message, stack: e.stack });
      }
      return true;
    }

    if (msg.action === 'captureSnapshot') {
      try {
        const snap = captureSnapshot(msg.maxLen);
        const analysis = analyzePage();
        sendResponse({
          ok: true,
          snapshot: snap,
          page: {
            title: analysis.title,
            url: analysis.url,
            pageType: analysis.pageType,
            primary: analysis.primary,
            tables: analysis.tables,
            forms: analysis.forms,
            nav: analysis.nav,
            actions: analysis.actions,
            tabs: analysis.tabs,
            iframes: analysis.iframes,
            summary: analysis.summary,
            issues: analysis.issues,
            // 关键：把「发给 AI 的那份 HTML」一起带出来，
            // 这样界面上可以直接核对，不用等生成完
            html: analysis.html
          }
        });
      } catch (e) {
        sendResponse({ ok: false, error: e.message, stack: e.stack });
      }
      return true;
    }
  });

})();
