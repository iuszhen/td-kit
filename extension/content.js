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
  const MAX_HTML_LEN = 18000;    // 最终 HTML 上限

  /**
   * 判断元素是否可见
   *
   * 为什么不用 getBoundingClientRect 做主要判据：
   *   有些元素在加载初期、或在某些布局模式下宽高为 0，
   *   但内容其实是要抓的。只用样式判断更稳。
   *   真正的隐藏（display:none / visibility:hidden / hidden 属性）足够排除干扰。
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
      if (idx >= 3) return;
      if (!isVisible(table)) return;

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
          rowCount: trs.length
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
      if (idx >= 25) return;
      if (!isVisible(el)) return;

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
      if (!isVisible(el)) continue;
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
  function extractActions() {
    const actions = [];
    const els = document.querySelectorAll('button, .el-button, .ant-btn, a.btn');
    els.forEach(function (el, idx) {
      if (idx >= 20) return;
      if (!isVisible(el)) return;
      const t = shortText(el, 12);
      if (t && !/^(×|x|关闭|close)$/i.test(t)) actions.push(t);
    });
    return Array.from(new Set(actions)).slice(0, 12);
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

    function walk(node, depth) {
      if (depth > 14) return '';
      if (node.nodeType === 3) {
        const t = node.textContent.trim().replace(/\s+/g, ' ');
        return t ? escapeHtml(t.slice(0, 80)) : '';
      }
      if (node.nodeType !== 1) return '';

      const tag = node.tagName;
      if (SKIP_TAGS.has(tag)) return '';
      if (!isVisible(node)) return '';

      const attrs = [];
      for (const attr of Array.from(node.attributes || [])) {
        if (!KEEP_ATTRS.has(attr.name)) continue;
        let v = attr.value;
        if (attr.name === 'class') {
          // 只留有语义的类名，去掉 CSS-in-JS 生成的哈希类名
          v = v.split(/\s+/)
            .filter(function (c) { return c.length > 2 && !/^[a-z]?[0-9a-f]{5,}$/i.test(c) && !/^(css|sc)-/.test(c); })
            .slice(0, 4).join(' ');
          if (!v) continue;
        }
        if (attr.name === 'href') v = v.slice(0, 60);
        attrs.push(attr.name + '="' + escapeHtml(v.slice(0, 100)) + '"');
      }

      const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';
      const children = Array.from(node.childNodes).map(function (c) { return walk(c, depth + 1); }).join('');

      // 空容器跳过
      if (!children && !/^(IMG|INPUT|SELECT|TEXTAREA|BR|HR)$/.test(tag)) return '';

      return '<' + tag.toLowerCase() + attrStr + '>' + children + '</' + tag.toLowerCase() + '>';
    }

    function escapeHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    let html = walk(root || document.body, 0);

    // 超长截断
    if (html.length > MAX_HTML_LEN) {
      html = html.slice(0, MAX_HTML_LEN) + '\n<!-- 已截断 -->';
    }
    return html;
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

    // 结构化摘要（给 AI 看「这是什么页面」）
    const summary = buildSummary({
      pageType: pageType,
      tables: tables,
      forms: forms,
      listItems: listItems,
      nav: nav,
      tabs: tabs,
      actions: actions,
      iframes: iframes
    });

    return {
      url: location.href,
      title: document.title,
      pageType: pageType.type,
      signals: pageType.signals,
      tables: tables,
      forms: forms,
      listItems: listItems,
      nav: nav,
      tabs: tabs,
      actions: actions,
      iframes: iframes,
      summary: summary,
      html: simplifyHtml(document.body),
      extractedAt: new Date().toISOString()
    };
  }

  /**
   * 生成人/机器都能读的结构摘要
   */
  function buildSummary(d) {
    const lines = [];

    lines.push('页面类型：' + ({
      'table-list': '数据表格页（有表格，通常是有筛选的列表）',
      'form': '表单页',
      'list': '列表页',
      'dashboard': '数据看板',
      'unknown': '无法判断'
    }[d.pageType.type] || d.pageType.type));

    if (d.tables.length) {
      lines.push('');
      lines.push('## 表格');
      d.tables.forEach(function (t, i) {
        lines.push('表格 ' + (i + 1) + '：' + t.columnCount + ' 列，共 ' + t.rowCount + ' 行');
        if (t.headers.length) lines.push('  表头：' + t.headers.join(' | '));
        t.sampleRows.forEach(function (r, ri) {
          lines.push('  样本' + (ri + 1) + '：' + r.join(' | '));
        });
      });
    }

    if (d.forms.length) {
      lines.push('');
      lines.push('## 表单字段（' + d.forms.length + ' 个）');
      d.forms.forEach(function (f) {
        let line = '  - ' + f.label + ' [' + f.type + ']' + (f.required ? ' 必填' : '');
        if (f.placeholder) line += ' 占位「' + f.placeholder + '」';
        if (f.options && f.options.length) line += ' 选项：' + f.options.join('/');
        lines.push(line);
      });
    }

    if (d.tabs.length) {
      lines.push('');
      lines.push('## 顶部 Tab（' + d.tabs.length + ' 个）：' + d.tabs.join(' | '));
    }

    if (d.nav.length) {
      lines.push('');
      lines.push('## 导航（' + d.nav.length + ' 项）：' + d.nav.join(' / '));
    }

    if (d.actions.length) {
      lines.push('');
      lines.push('## 页面操作按钮：' + d.actions.join(' / '));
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

    return lines.join('\n');
  }

  /* ==========================================================================
     消息监听
     ========================================================================== */

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg.action === 'analyzePage') {
      try {
        const result = analyzePage();
        sendResponse({ ok: true, data: result });
      } catch (e) {
        sendResponse({ ok: false, error: e.message, stack: e.stack });
      }
      return true;
    }

    if (msg.action === 'ping') {
      sendResponse({ ok: true, injected: true });
      return true;
    }
  });

})();
