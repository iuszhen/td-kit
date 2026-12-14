/**
 * compare.js —— 左右对比视图
 *
 * 流程：
 *   1. 打开时抓当前页面，左边显示快照
 *   2. 用户确认提取齐全
 *   3. 点生成，右边出现移动端结果
 */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    tabId: null,
    page: null,
    snapshot: null,
    result: null,
    generating: false,
    taskId: null,
    outputs: ['html', 'uirequest'],
    device: { w: 375, h: 667 },
    snapshotMode: 'render',   // render | source
    splitRatio: 0.5,
    useScreenshot: false,     // 截图辅助
    manualScreenshot: null,   // 手动上传的截图（base64）
    warnedIssues: false
  };

  var PHASE_LABELS = {
    prepare: '准备中',
    extract: '提取页面结构',
    screenshot: '处理截图',
    prompt: '组装提示词',
    request: '连接 AI',
    generate: 'AI 生成中',
    parse: '解析结果',
    done: '完成'
  };

  /* ==========================================================================
     初始化
     ========================================================================== */

  async function init() {
    $('kitVersion').textContent = 'v' + chrome.runtime.getManifest().version;

    await KitIcons.ensureLoaded();
    KitIcons.hydrate();

    bindEvents();
    await loadSettings();

    // 找源页面：从 URL 参数拿，或问 background
    await resolveSourceTab();

    if (state.tabId) {
      await capturePage();
    } else {
      showEmpty();
    }
  }

  async function resolveSourceTab() {
    // URL 里带 tabId 就用它
    var params = new URLSearchParams(location.search);
    var tid = parseInt(params.get('tabId'), 10);

    if (tid && !isNaN(tid)) {
      state.tabId = tid;
      return;
    }

    // 没有就问 background 要当前活动页（排除自己）
    try {
      var r = await chrome.runtime.sendMessage({ action: 'getSourceTab' });
      if (r && r.ok && r.tabId) state.tabId = r.tabId;
    } catch (e) {
      console.warn(e.message);
    }
  }

  /* ==========================================================================
     抓取页面
     ========================================================================== */

  async function capturePage() {
    showSnapshotLoading();
    state.warnedIssues = false;   // 重新抓取后允许再次提醒

    try {
      // 确保 content script 在
      await ensureContentScript(state.tabId);

      var res = await chrome.tabs.sendMessage(state.tabId, {
        action: 'captureSnapshot',
        maxLen: 1500000
      });

      if (!res || !res.ok) {
        throw new Error(res && res.error ? res.error : '抓取失败');
      }

      state.snapshot = res.snapshot;
      state.page = res.page;

      renderSnapshot();
      renderPageInfo();
      renderDrawer();
      renderFootStats();
    } catch (e) {
      showEmpty(e.message);
    }
  }

  async function ensureContentScript(tabId) {
    try {
      var ping = await chrome.tabs.sendMessage(tabId, { action: 'ping' });
      if (ping && ping.ok) return;
    } catch (e) {
      // 没有 content script，注入
    }

    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ['content.js']
    });

    // 等它注册好
    await new Promise(function (r) { setTimeout(r, 150); });
  }

  function renderSnapshot() {
    var snap = state.snapshot;
    if (!snap) return;

    $('snapshotEmpty').hidden = true;

    // 用 blob URL 比 srcdoc 稳，大文档不容易卡
    if (state.snapshotBlobUrl) {
      URL.revokeObjectURL(state.snapshotBlobUrl);
    }
    var blob = new Blob([snap.html], { type: 'text/html;charset=utf-8' });
    state.snapshotBlobUrl = URL.createObjectURL(blob);

    var frame = $('snapshotFrame');
    frame.src = state.snapshotBlobUrl;
    frame.hidden = false;
    $('snapshotSrc').hidden = true;

    // 提示
    var hints = [];
    hints.push(Math.round(snap.size / 1024) + 'KB');
    if (snap.notes && snap.notes.length) hints.push(snap.notes.join('，'));
    $('snapshotHint').textContent = '快照 · ' + hints.join(' · ');

    // 缩放：1280 宽缩到容器宽度
    fitSnapshot();
  }

  /**
   * 让 1280 宽的 iframe 适配容器
   */
  function fitSnapshot() {
    var frame = $('snapshotFrame');
    var body = frame.parentElement;
    if (!body) return;

    var avail = body.clientWidth;
    var scale = Math.min(1, avail / 1280);
    frame.style.transform = 'scale(' + scale + ')';
    frame.style.width = '1280px';
    // 缩放后高度要补偿，否则底部留白
    frame.style.height = (body.clientHeight / scale) + 'px';

    state.snapshotScale = scale;
  }

  function renderPageInfo() {
    var p = state.page;
    if (!p) return;

    $('pageTitle').textContent = p.title || '(无标题)';

    var primaryLabel = {
      'dialog-form': '弹窗表单',
      'form': '表单页',
      'form-with-subtables': '表单页 + 子表',
      'table-list': '列表页',
      'empty-table': '空表格',
        'dashboard': '看板页'
    }[p.primary && p.primary.primary] || p.pageType;

    var parts = [primaryLabel];
    if (p.forms && p.forms.length) parts.push(p.forms.length + ' 个字段');
    if (p.tables && p.tables.length) parts.push(p.tables.length + ' 个表格');
    if (p.iframes && p.iframes.length) parts.push(p.iframes.length + ' 个 iframe');

    $('pageMeta').textContent = parts.join(' · ');
  }

  function renderFootStats() {
    var p = state.page;
    if (!p) {
      $('footStats').textContent = '';
      return;
    }

    var parts = [];
    parts.push('字段 ' + (p.forms ? p.forms.length : 0) + ' 个');
    parts.push('表格 ' + (p.tables ? p.tables.length : 0) + ' 个');

    // 提取质量问题优先显示
    if (p.issues && p.issues.length) {
      parts.push('⚠️ ' + p.issues[0]);
      $('footStats').style.color = 'var(--td-error-color)';
      $('footStats').title = p.issues.join('\n');
    } else {
      var emptyTables = (p.tables || []).filter(function (t) { return t.rowCount === 0; });
      if (emptyTables.length) {
        parts.push('⚠️ ' + emptyTables.length + ' 个空表格是子表');
      }

      var blocked = (p.iframes || []).filter(function (f) { return !f.accessible; }).length;
      if (blocked) parts.push('⚠️ ' + blocked + ' 个 iframe 读不到');

      $('footStats').style.color = (emptyTables.length || blocked) ? 'var(--td-warning-color)' : '';
    }

    $('footStats').textContent = parts.join(' · ');
  }

  function showSnapshotLoading() {
    $('snapshotEmpty').hidden = false;
    $('snapshotEmpty').querySelector('.cmp-empty__text').textContent = '正在抓取页面…';
    $('snapshotFrame').hidden = true;
    $('snapshotSrc').hidden = true;
  }

  function showEmpty(err) {
    $('snapshotEmpty').hidden = false;
    $('snapshotEmpty').querySelector('.cmp-empty__text').textContent =
      err ? ('抓取失败：' + err) : '没有可抓取的页面';
    $('snapshotFrame').hidden = true;
  }

  /* ==========================================================================
     提取明细抽屉
     ========================================================================== */

  function renderDrawer() {
    var p = state.page;
    if (!p) return;

    $('drawerSummaryText').textContent = p.summary || '（无摘要）';

    // 字段
    var fieldBox = $('drawerFields');
    if (!p.forms || !p.forms.length) {
      fieldBox.innerHTML = '<div class="table-empty">没有提取到表单字段</div>';
    } else {
      var visible = p.forms.filter(function (f) { return !f.hidden; });
      var hidden = p.forms.filter(function (f) { return f.hidden; });
      var html = '<div class="field-list">';
      visible.forEach(function (f) { html += fieldItemHtml(f, false); });
      if (hidden.length) {
        html += '<div class="inspect__divider">以下在隐藏区域（弹窗/抽屉）</div>';
        hidden.forEach(function (f) { html += fieldItemHtml(f, true); });
      }
      html += '</div>';
      fieldBox.innerHTML = html;
    }

    // 表格
    var tableBox = $('drawerTables');
    if (!p.tables || !p.tables.length) {
      tableBox.innerHTML = '<div class="table-empty">没有提取到表格</div>';
    } else {
      var thtml = '';
      p.tables.forEach(function (t, i) {
        thtml += '<div style="font-size:11px;color:var(--td-text-color-secondary);margin:8px 0 4px">' +
          '表格 ' + (i + 1) + '：' + t.headers.length + ' 列 / ' + t.rowCount + ' 行' +
          (t.hidden ? ' <span class="field-item__badge">隐藏</span>' : '') + '</div>';

        if (!t.headers.length && !t.sampleRows.length) {
          thtml += '<div class="table-empty">空表格</div>';
          return;
        }

        thtml += '<div class="table-preview"><table><thead><tr>';
        t.headers.forEach(function (h) { thtml += '<th>' + esc(h) + '</th>'; });
        thtml += '</tr></thead><tbody>';
        t.sampleRows.forEach(function (r) {
          thtml += '<tr>';
          r.forEach(function (c) { thtml += '<td>' + esc(c || '') + '</td>'; });
          thtml += '</tr>';
        });
        if (!t.sampleRows.length) {
          thtml += '<tr><td colspan="' + (t.headers.length || 1) +
            '" style="text-align:center;color:#bbb">没有数据行</td></tr>';
        }
        thtml += '</tbody></table></div>';
      });
      tableBox.innerHTML = thtml;
    }

    // 「发给 AI」预览 —— 生成前就能核对
    if (!state.result) {
      var inputCount = ((p.html || '').match(/<input|<select|<textarea/gi) || []).length;
      $('drawerPayloadText').textContent =
        '【生成前，这是将要传给 AI 的页面 HTML】\n' +
        '共 ' + (p.html || '').length.toLocaleString() + ' 字符\n' +
        '其中 input/select/textarea：' + inputCount + ' 个\n' +
        (inputCount === 0 ? '\n⚠️ 一个表单元素都没有 —— AI 看不到表单！\n' : '\n') +
        '\n' + (p.html || '').slice(0, 8000);
    }
  }

  function fieldItemHtml(f, hidden) {
    var html = '<div class="field-item' + (hidden ? ' field-item--hidden' : '') + '">';
    html += '<span class="field-item__name">' + esc(f.label) + '</span>';
    if (f.required) html += '<span class="field-item__badge">必填</span>';
    html += '<span class="field-item__type">' + esc(f.type) + '</span></div>';
    return html;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function openDrawer() {
    $('drawer').hidden = false;
    $('drawerMask').hidden = false;
  }
  function closeDrawer() {
    $('drawer').hidden = true;
    $('drawerMask').hidden = true;
  }

  /* ==========================================================================
     生成
     ========================================================================== */

  async function generate() {
    if (state.generating) return;
    if (!state.tabId) {
      toast('没有可生成的页面', 'error');
      return;
    }

    // 有提取质量问题：只提示，不阻断生成。
    // 之前是「第一次点击只弹警告、要点两次」—— 用户根本不知道，
    // 以为按钮坏了。现在改成照常生成，警告显示在底栏和抽屉里。
    if (state.page && state.page.issues && state.page.issues.length) {
      toast('提示：' + state.page.issues[0] + '\n（已继续生成）', 'error');
    }

    state.generating = true;
    state.taskId = null;
    state.result = null;

    // 截图辅助有生效的话，先告诉用户（截图要回源页面抓，会有短暂切换）
    var useShot = state.useScreenshot;
    if (useShot) {
      toast('先抓取页面截图，可能会短暂切到源页面…', 'ok');
    }
    state.renderedHtml = '';
    if (state.resultBlobUrl) {
      URL.revokeObjectURL(state.resultBlobUrl);
      state.resultBlobUrl = null;
    }

    $('btnGenerate').disabled = true;
    $('btnGenerateText').textContent = '生成中…';
    $('btnStop').hidden = false;
    $('btnStop').disabled = false;
    $('cmpProgress').hidden = false;
    $('resultError').hidden = true;      // 清掉上次的错误
    $('resultEmpty').hidden = true;
    $('cmpProgress').classList.remove('cmp-progress--done');
    $('progressFill').style.width = '0%';
    $('progressPercent').textContent = '0%';
    $('progressStage').textContent = '准备中';
    $('progressDetail').textContent = '';

    try {
      var res = await chrome.runtime.sendMessage({
        action: 'generate',
        tabId: state.tabId,
        options: {
          mode: 'pc-to-mobile',
          requirement: $('requirement').value.trim(),
          output: state.outputs.slice(),
          useScreenshot: useShot,
          manualScreenshot: state.manualScreenshot || null
        }
      });

      if (res && res.cancelled) {
        $('progressStage').textContent = '已停止';
        $('progressDetail').textContent = '任务已停止';
        toast('已停止', 'error');
        return;
      }

      if (!res || !res.ok) {
        throw new Error(res && res.error ? res.error : '生成失败');
      }

      state.result = res;
      state.taskId = res.taskId;
      renderResult(res);

      $('cmpProgress').classList.add('cmp-progress--done');
      $('progressStage').textContent = '完成';
      $('progressPercent').textContent = '100%';
      $('progressFill').style.width = '100%';
      $('progressDetail').textContent = '约 ' + res.meta.estimatedTokens.toLocaleString() + ' tokens';

      setTimeout(function () {
        if (!state.generating) $('cmpProgress').hidden = true;
      }, 1500);
    } catch (e) {
      showResultError(e.message);
      $('cmpProgress').hidden = true;
    } finally {
      state.generating = false;
      $('btnGenerate').disabled = false;
      $('btnGenerateText').textContent = '重新生成';
      $('btnStop').hidden = true;
    }
  }

  /**
   * 在右栏显示持久错误（不会自动消失）
   *
   * 为什么不用 toast：
   *   生成失败时错误信息往往很长（HTTP 状态、API 返回、网络问题），
   *   toast 5 秒就没了，用户来不及看，也不知道发生了什么。
   */
  function showResultError(msg) {
    $('resultEmpty').hidden = true;
    $('resultError').hidden = false;

    // 根据错误内容给个更明确的标题
    var title = '生成失败';
    if (/API Key|未配置/i.test(msg)) title = '还没配置 API Key';
    else if (/HTTP 401|401/.test(msg)) title = 'API Key 无效或已过期';
    else if (/HTTP 429|429/.test(msg)) title = '请求太频繁，或被限流了';
    else if (/HTTP 5\d\d/.test(msg)) title = 'AI 服务端出错，稍后重试';
    else if (/timeout|超时/i.test(msg)) title = '请求超时';
    else if (/Failed to fetch|network/i.test(msg)) title = '网络连不上';
    else if (/不支持图片|vision/i.test(msg)) title = '模型不支持图片输入';

    $('resultErrorTitle').textContent = title;
    $('resultErrorMsg').textContent = msg;

    // 配置类错误，给个直达设置的按钮
    if (/API Key|未配置|401/i.test(msg)) {
      $('btnRetry').querySelector('span:last-child').textContent = '去设置';
      $('btnRetry').onclick = function () {
        $('resultError').hidden = true;
        openSettings();
      };
    } else {
      $('btnRetry').querySelector('span:last-child').textContent = '重试';
      $('btnRetry').onclick = function () {
        $('resultError').hidden = true;
        generate();
      };
    }
  }

  function renderResult(res) {
    var r = res.result;

    $('resultEmpty').hidden = true;

    // 用 blob URL，不用 srcdoc。
    // srcdoc 在内容较长（>512KB）或含特殊字符时会静默失败，
    // 表现就是「预览和下载的不一样」。
    if (state.resultBlobUrl) {
      URL.revokeObjectURL(state.resultBlobUrl);
      state.resultBlobUrl = null;
    }

    var htmlToShow = r.html;
    if (!htmlToShow && r.vue) {
      htmlToShow =
        '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' +
        '<div style="padding:40px 20px;font-family:-apple-system,sans-serif;color:#999;text-align:center;line-height:1.8;font-size:13px">' +
        '本次只生成了 Vue 代码，没有可预览的 HTML<br><br>点右上角「.vue」下载代码</div></body></html>';
    }

    if (htmlToShow) {
      var blob = new Blob([htmlToShow], { type: 'text/html;charset=utf-8' });
      state.resultBlobUrl = URL.createObjectURL(blob);
      $('resultFrame').src = state.resultBlobUrl;
      $('resultFrame').hidden = false;
    }

    // 按钮
    $('btnDownloadHtml').hidden = !r.html;
    $('btnDownloadVue').hidden = !r.vue;
    $('btnCopy').hidden = false;
    $('btnNewTab').hidden = !r.html;

    // 记录实际渲染的内容，下载时用同一份，保证一致
    state.renderedHtml = r.html || '';

    // 填充「发给 AI」Tab
    if (r.sentUserPrefix) {
      var head = '【共 ' + (r.sentUserLength || 0).toLocaleString() + ' 字符，这里显示前 ' +
        r.sentUserPrefix.length.toLocaleString() + '】\n\n';
      $('drawerPayloadText').textContent = head + r.sentUserPrefix;
    } else {
      $('drawerPayloadText').textContent = '（本次没有记录发送内容）\n\n点下面按钮可以直接和提取数据对照。';
    }

    toast('生成完成', 'ok');
  }

  async function stopGenerate() {
    if (!state.generating) return;

    var btn = $('btnStop');
    btn.disabled = true;
    $('btnStopText').textContent = '停止中';

    if (!state.taskId) {
      for (var i = 0; i < 10 && !state.taskId; i++) {
        await new Promise(function (r) { setTimeout(r, 100); });
      }
    }

    if (state.taskId) {
      try {
        await chrome.runtime.sendMessage({ action: 'cancelGenerate', taskId: state.taskId });
      } catch (e) { /* 忽略 */ }
    }

    $('btnStopText').textContent = '停止';
  }

  /* ==========================================================================
     下载 / 复制
     ========================================================================== */

  async function downloadHtml() {
    var html = state.renderedHtml || (state.result && state.result.result.html);
    if (!html) return;
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    await chrome.downloads.download({
      url: url,
      filename: safeName() + '-mobile.html',
      saveAs: true
    });
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  async function downloadVue() {
    if (!state.result || !state.result.result.vue) return;
    var blob = new Blob([state.result.result.vue], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);

    var name = (state.page && state.page.title || 'Page')
      .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .split(' ').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); })
      .join('') || 'Page';

    await chrome.downloads.download({
      url: url,
      filename: name + '.vue',
      saveAs: true
    });
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  async function copyResult() {
    if (!state.result) return;
    var r = state.result.result;
    // 优先复制的就是预览里显示的那份
    var text = state.renderedHtml || r.html || r.vue || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板', 'ok');
    } catch (e) {
      toast('复制失败：' + e.message, 'error');
    }
  }

  function openResultInTab() {
    var html = state.renderedHtml || (state.result && state.result.result.html);
    if (!html) return;
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    window.open(URL.createObjectURL(blob), '_blank');
  }

  function safeName() {
    return ((state.page && state.page.title) || 'page')
      .replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
  }

  /* ==========================================================================
     设置
     ========================================================================== */

  async function loadSettings() {
    var cfg = await chrome.storage.local.get(['apiBase', 'apiKey', 'model', 'requirement', 'outputs', 'useScreenshot']);
    $('apiBase').value = cfg.apiBase || 'https://api.deepseek.com/v1';
    $('apiKey').value = cfg.apiKey || '';
    $('model').value = cfg.model || 'deepseek-flash';
    if (cfg.requirement) $('requirement').value = cfg.requirement;

    // 截图辅助状态
    if (cfg.useScreenshot) {
      state.useScreenshot = true;
      $('btnScreenshot').classList.add('cmp-mini-btn--active');
      $('btnScreenshotText').textContent = '截图已开';
    }

    // 从弹窗带过来的手动截图
    try {
      var ss = await chrome.storage.session.get('pendingManualShot');
      if (ss && ss.pendingManualShot) {
        state.manualScreenshot = ss.pendingManualShot;
        state.useScreenshot = true;
        $('btnScreenshot').classList.add('cmp-mini-btn--active');
        $('btnScreenshotText').textContent = '用上传截图';
        // 用完就清，避免下次误用旧图
        await chrome.storage.session.remove('pendingManualShot');
      }
    } catch (e) { /* 忽略 */ }

    if (Array.isArray(cfg.outputs) && cfg.outputs.length) {
      state.outputs = cfg.outputs;
      document.querySelectorAll('[data-out]').forEach(function (tag) {
        tag.classList.toggle('t-tag--checked',
          state.outputs.indexOf(tag.getAttribute('data-out')) >= 0);
      });
    }
  }

  /**
   * 打开设置
   */
  function openSettings() {
    $('settingsModal').hidden = false;
    $('settingsMask').hidden = false;
    $('settingsStatus').textContent = '';
    // 焦点给第一个输入框，方便直接改
    setTimeout(function () { $('apiBase').focus(); }, 60);
  }

  /**
   * 关闭设置
   */
  function closeSettings() {
    $('settingsModal').hidden = true;
    $('settingsMask').hidden = true;
  }

  async function saveSettings() {
    await chrome.storage.local.set({
      apiBase: $('apiBase').value.trim(),
      apiKey: $('apiKey').value.trim(),
      model: $('model').value.trim(),
      requirement: $('requirement').value.trim(),
      outputs: state.outputs.slice()
    });
    $('settingsStatus').textContent = '✓ 已保存';
    $('settingsStatus').className = 'status status--ok';
    toast('设置已保存', 'ok');
  }

  async function testApi() {
    $('settingsStatus').textContent = '测试中…';
    $('settingsStatus').className = 'status';
    await chrome.storage.local.set({
      apiBase: $('apiBase').value.trim(),
      apiKey: $('apiKey').value.trim(),
      model: $('model').value.trim()
    });
    var res = await chrome.runtime.sendMessage({ action: 'testApi' });
    if (res && res.ok) {
      $('settingsStatus').textContent = '✓ 连接成功';
      $('settingsStatus').className = 'status status--ok';
    } else {
      $('settingsStatus').textContent = '✗ ' + (res && res.error || '失败');
      $('settingsStatus').className = 'status status--err';
    }
  }

  /* ==========================================================================
     事件绑定
     ========================================================================== */

  function bindEvents() {
    $('btnGenerate').addEventListener('click', generate);
    $('btnStop').addEventListener('click', stopGenerate);
    $('btnRefresh').addEventListener('click', capturePage);
    $('btnRefresh2').addEventListener('click', capturePage);

    // 快照 / 源码切换
    $('btnSnapshotMode').addEventListener('click', function () {
      var toSource = state.snapshotMode === 'render';
      state.snapshotMode = toSource ? 'source' : 'render';
      this.classList.toggle('cmp-mini-btn--active', toSource);

      if (toSource) {
        $('snapshotFrame').hidden = true;
        $('snapshotSrc').hidden = false;
        $('snapshotSrc').textContent = (state.snapshot && state.snapshot.html) || '（无内容）';
      } else {
        $('snapshotFrame').hidden = false;
        $('snapshotSrc').hidden = true;
        fitSnapshot();
      }
    });

    // 设备切换
    $('deviceSwitch').addEventListener('click', function (e) {
      var btn = e.target.closest('.cmp-device');
      if (!btn) return;

      document.querySelectorAll('.cmp-device').forEach(function (b) {
        b.removeAttribute('data-active');
      });
      btn.setAttribute('data-active', '1');

      var w = parseInt(btn.getAttribute('data-w'), 10);
      var h = parseInt(btn.getAttribute('data-h'), 10);
      state.device = { w: w, h: h };

      var phone = $('phoneFrame');
      phone.style.width = w + 'px';
      phone.style.height = h + 'px';
    });

    // 截图辅助开关
    $('btnScreenshot').addEventListener('click', async function () {
      state.useScreenshot = !state.useScreenshot;
      this.classList.toggle('cmp-mini-btn--active', state.useScreenshot);
      $('btnScreenshotText').textContent = state.useScreenshot ? '截图已开' : '截图辅助';

      chrome.storage.local.set({ useScreenshot: state.useScreenshot });

      if (!state.useScreenshot) return;

      // 开的时候先提醒模型要求
      var model = ($('model').value || '').toLowerCase();
      var visionOk = /gpt-4o|gpt-4-vision|claude-3|gemini|qwen-vl|glm-4v|deepseek-vl|vision|4o/.test(model);

      if (visionOk) {
        toast('已开启：生成时会把页面截图一起发给 AI', 'ok');
      } else {
        toast(
          '已开启截图，但当前模型「' + model + '」可能不支持图片输入。\n' +
          'DeepSeek 官方模型不支持视觉，建议换成 gpt-4o 或 qwen-vl-max。\n' +
          '如果模型不支持，生成会失败并提示。',
          'error'
        );
      }
    });

    // 结果操作
    $('btnDownloadHtml').addEventListener('click', downloadHtml);
    $('btnDownloadVue').addEventListener('click', downloadVue);
    $('btnCopy').addEventListener('click', copyResult);
    $('btnNewTab').addEventListener('click', openResultInTab);

    // 抽屉
    $('btnInspect').addEventListener('click', openDrawer);
    $('btnInspect2').addEventListener('click', openDrawer);
    $('drawerClose').addEventListener('click', closeDrawer);
    $('drawerMask').addEventListener('click', closeDrawer);

    document.querySelectorAll('.cmp-drawer__tabs .inspect__tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var name = this.getAttribute('data-inspect');
      document.querySelectorAll('.cmp-drawer__tabs .inspect__tab').forEach(function (t) {
        t.classList.toggle('inspect__tab--active', t === this);
      }, this);
      $('drawerSummary').hidden = name !== 'summary';
      $('drawerFields').hidden = name !== 'fields';
      $('drawerTables').hidden = name !== 'tables';
      $('drawerPayload').hidden = name !== 'payload';
    });
  });

    // 设置
    $('btnSettings').addEventListener('click', openSettings);
    $('settingsClose').addEventListener('click', closeSettings);
    $('settingsMask').addEventListener('click', closeSettings);
    $('btnSaveSettings').addEventListener('click', async function () {
      await saveSettings();
      closeSettings();
    });
    $('btnTestApi').addEventListener('click', testApi);

    // 产出多选
    document.querySelectorAll('[data-out]').forEach(function (tag) {
      tag.addEventListener('click', function () {
        var key = this.getAttribute('data-out');
        var idx = state.outputs.indexOf(key);
        if (idx >= 0) {
          if (state.outputs.length === 1) return;
          state.outputs.splice(idx, 1);
          this.classList.remove('t-tag--checked');
        } else {
          state.outputs.push(key);
          this.classList.add('t-tag--checked');
        }
      });
    });

    // 拖拽分栏
    setupSplitter();

    // 窗口尺寸变化，重算快照缩放
    window.addEventListener('resize', fitSnapshot);

    // 进度消息
    chrome.runtime.onMessage.addListener(function (msg) {
      if (msg.type === 'progress' && state.generating) {
        if (msg.taskId) state.taskId = msg.taskId;

        $('cmpProgress').hidden = false;
        $('progressStage').textContent = PHASE_LABELS[msg.phase] || '处理中';
        $('progressPercent').textContent = (msg.percent || 0) + '%';
        $('progressFill').style.width = (msg.percent || 0) + '%';
        $('progressDetail').textContent = msg.detail || '';
      }
    });

    // 快捷键：Esc 关抽屉/对话框
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      closeDrawer();
      closeSettings();
    });
  }

  /**
   * 拖拽调整左右比例
   */
  function setupSplitter() {
    var splitter = $('splitter');
    var left = document.querySelector('.cmp-pane--left');
    var dragging = false;

    splitter.addEventListener('mousedown', function (e) {
      e.preventDefault();
      dragging = true;
      splitter.classList.add('cmp-splitter--dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });

    document.addEventListener('mousemove', function (e) {
      if (!dragging) return;

      var body = document.querySelector('.cmp-body');
      var rect = body.getBoundingClientRect();
      var pct = (e.clientX - rect.left) / rect.width;
      pct = Math.max(0.2, Math.min(0.8, pct));

      left.style.width = (pct * 100) + '%';
      state.splitRatio = pct;
      fitSnapshot();
    });

    document.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('cmp-splitter--dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      fitSnapshot();
    });
  }

  /* ==========================================================================
     Toast
     ========================================================================== */

  var toastTimer = null;

  function toast(text, type) {
    var el = $('toast');
    el.textContent = text;
    el.className = 'cmp-toast cmp-toast--' + (type || 'ok');
    el.hidden = false;

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, type === 'error' ? 5000 : 2200);
  }

  init();
})();
