/**
 * diag.js —— 提取诊断
 *
 * 目的：一次把所有中间结果摊开，看哪一步丢了东西。
 *
 * 检查链：
 *   1. 页面里实际有多少表单元素（DOM 真实情况）
 *   2. analyzePage 提取到多少字段
 *   3. simplifyHtml 产出的 HTML 里有多少 input
 *   4. 最终发给 AI 的 prompt 里有多少 input
 *   5. 快照 HTML 里有多少 input
 *
 * 哪个数字掉了，问题就在哪一步。
 */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var report = [];

  function log(section, content) {
    report.push({ section: section, content: content });
  }

  function render() {
    var out = $('out');
    out.innerHTML = '';

    report.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'card';

      var h = document.createElement('h2');
      h.textContent = item.section;
      card.appendChild(h);

      if (item.html) {
        var d = document.createElement('div');
        d.innerHTML = item.html;
        card.appendChild(d);
      }

      if (item.pre) {
        var pre = document.createElement('pre');
        pre.textContent = item.pre;
        card.appendChild(pre);
      }

      out.appendChild(card);
    });
  }

  async function run() {
    report = [];
    $('out').innerHTML = '<div class="card">诊断中…</div>';

    // —— 找源页面 ——
    var tabId = null;
    try {
      var r = await chrome.runtime.sendMessage({ action: 'getSourceTab' });
      if (r && r.ok) tabId = r.tabId;
    } catch (e) { /* 忽略 */ }

    if (!tabId) {
      report = [{ section: '❌ 找不到源页面', pre: '请先打开要诊断的网页，再运行诊断。' }];
      render();
      return;
    }

    // —— 1. DOM 真实情况 ——
    try {
      var realCount = await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: function () {
          function isVis(el) {
            if (!el || el.nodeType !== 1) return false;
            if (el.hasAttribute('hidden')) return false;
            var cs = getComputedStyle(el);
            return cs.display !== 'none' && cs.visibility !== 'hidden';
          }
          var all = document.querySelectorAll('input:not([type=hidden]), select, textarea');
          var vis = Array.from(all).filter(isVis);

          // 找弹窗里的字段
          var dialogs = document.querySelectorAll(
            '[role="dialog"], .el-dialog, .ant-modal, [class*="dialog"], [class*="modal"], [class*="drawer"]'
          );

          return {
            totalInputs: all.length,
            visibleInputs: vis.length,
            dialogCount: dialogs.length,
            dialogInputs: Array.from(dialogs).reduce(function (n, d) {
              return n + d.querySelectorAll('input:not([type=hidden]), select, textarea').length;
            }, 0),
            tables: document.querySelectorAll('table').length,
            bodyText: (document.body.innerText || '').slice(0, 200),
            hasDialogInView: Array.from(dialogs).some(isVis)
          };
        }
      });

      var d = realCount[0].result;
      report.push({
        section: '1️⃣ 页面 DOM 真实情况',
        html:
          '<div class="row">' +
          metric(d.totalInputs, '总输入框') +
          metric(d.visibleInputs, '可见输入框') +
          metric(d.dialogCount, '弹窗容器') +
          metric(d.dialogInputs, '弹窗内字段') +
          metric(d.tables, '表格') +
          '</div>' +
          '<div style="margin-top:8px;font-size:12px;color:' +
          (d.hasDialogInView ? '#2ba471' : '#e37318') + '">' +
          (d.hasDialogInView ? '✓ 检测到可见弹窗' : '⚠️ 没检测到可见弹窗 —— 可能弹窗已经关了') +
          '</div>',
        pre: '页面开头文字：' + d.bodyText
      });
    } catch (e) {
      report.push({ section: '1️⃣ 页面 DOM 真实情况', pre: '❌ 失败：' + e.message });
    }

    // —— 2. analyzePage 提取结果 ——
    var analysis = null;
    try {
      var res = await chrome.tabs.sendMessage(tabId, { action: 'analyzePage' });
      if (res && res.ok) {
        analysis = res.data;
        var visible = analysis.forms.filter(function (f) { return !f.hidden; });
        var hidden = analysis.forms.filter(function (f) { return f.hidden; });

        report.push({
          section: '2️⃣ analyzePage 提取结果',
          html:
            '<div class="row">' +
            metric(analysis.forms.length, '总字段') +
            metric(visible.length, '可见字段') +
            metric(hidden.length, '隐藏字段') +
            metric(analysis.tables.length, '表格') +
            metric(analysis.html.length, 'HTML字符') +
            '</div>' +
            '<div style="margin-top:8px">' +
            '主内容判定：<b>' + (analysis.primary && analysis.primary.primary) + '</b><br>' +
            '依据：' + (analysis.primary && analysis.primary.reason) +
            '</div>',
          pre: '提取的 HTML 含 input 数量：' +
            (analysis.html.match(/<input|<select|<textarea/gi) || []).length +
            '\n\n前 500 字符：\n' + analysis.html.slice(0, 500)
        });
      }
    } catch (e) {
      report.push({ section: '2️⃣ analyzePage 提取结果', pre: '❌ 失败：' + e.message });
    }

    // —— 3. 快照 ——
    try {
      var snapRes = await chrome.tabs.sendMessage(tabId, {
        action: 'captureSnapshot',
        maxLen: 1500000
      });
      if (snapRes && snapRes.ok) {
        var sh = snapRes.snapshot.html;
        report.push({
          section: '3️⃣ 快照 HTML',
          html:
            '<div class="row">' +
            metric(sh.length, '快照字符') +
            metric((sh.match(/<input/gi) || []).length, 'input 数量') +
            metric((sh.match(/<table/gi) || []).length, 'table 数量') +
            '</div>',
          pre: '快照前 400 字符：\n' + sh.slice(0, 400)
        });
      }
    } catch (e) {
      report.push({ section: '3️⃣ 快照 HTML', pre: '❌ 失败：' + e.message });
    }

    // —— 4. 最终 prompt ——
    try {
      var kit = await chrome.runtime.sendMessage({ action: 'getKitForDiag' });

      if (!analysis) throw new Error('没有提取结果，跳过');

      var prompt = KitPrompt.buildPrompt({
        kit: kit.kit,
        mode: 'pc-to-mobile',
        pageHtml: analysis.html,
        pageMeta: { title: analysis.title, url: analysis.url },
        requirement: '',
        output: ['html']
      });

      var inputInPrompt = (prompt.user.match(/<input|<select|<textarea/gi) || []).length;

      report.push({
        section: '4️⃣ 最终发给 AI 的 prompt',
        html:
          '<div class="row">' +
          metric(prompt.user.length, 'user 字符') +
          metric(prompt.system.length, 'system 字符') +
          metric(inputInPrompt, 'prompt 内 input') +
          '</div>' +
          '<div style="margin-top:8px;font-size:12px;color:' +
          (inputInPrompt > 0 ? '#2ba471' : '#d54941') + '">' +
          (inputInPrompt > 0 ? '✓ prompt 里有表单元素' : '❌ prompt 里没有表单元素 —— AI 看不到表单！') +
          '</div>',
        pre: 'prompt.user 前 800 字符：\n' + prompt.user.slice(0, 800)
      });
    } catch (e) {
      report.push({ section: '4️⃣ 最终发给 AI 的 prompt', pre: '❌ 失败：' + e.message });
    }

    // —— 5. 结论 ——
    var conclusion = judge();
    report.push({
      section: '5️⃣ 结论',
      html: '<div style="line-height:2">' + conclusion + '</div>'
    });

    render();
  }

  function metric(v, k) {
    return '<div class="metric"><div class="v">' + v + '</div><div class="k">' + k + '</div></div>';
  }

  /**
   * 自动判断问题在哪一步
   */
  function judge() {
    // 从 report 里抓关键数字不安全，改用重新算
    var lines = [];

    var domCard = report[0];
    var anaCard = report[1];
    var promptCard = report[3];

    // 用简单的方式：检查每个卡片里有没有 ❌
    report.forEach(function (r) {
      if (r.pre && r.pre.indexOf('❌') === 0) {
        lines.push('<div class="bad">❌ ' + r.section + ' 失败</div>');
      }
    });

    if (promptCard && promptCard.html && promptCard.html.indexOf('❌') >= 0) {
      lines.push('<div class="bad">问题在「最终 prompt」：AI 收到的内容里没有表单字段。</div>');
      lines.push('<div>可能是 simplifyHtml 把表单过滤掉了，或者 prompt-builder 截断时扔掉了中段。</div>');
    } else if (promptCard && promptCard.html && promptCard.html.indexOf('✓') >= 0) {
      lines.push('<div class="ok">✓ 发给 AI 的内容里有表单字段。</div>');
      lines.push('<div>如果生成结果还是列表页，说明问题在 AI 生成环节，需要看模型的返回。</div>');
    } else {
      lines.push('<div class="warn">无法自动判断，请把上面的报告复制给开发者。</div>');
    }

    return lines.join('');
  }

  /* ==========================================================================
     事件
     ========================================================================== */

  $('run').addEventListener('click', run);

  $('copy').addEventListener('click', async function () {
    var text = report.map(function (r) {
      var t = '=== ' + r.section + ' ===\n';
      if (r.pre) t += r.pre + '\n';
      return t;
    }).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      this.textContent = '已复制';
      var self = this;
      setTimeout(function () { self.textContent = '复制全部报告'; }, 1500);
    } catch (e) {
      alert('复制失败：' + e.message);
    }
  });

})();
