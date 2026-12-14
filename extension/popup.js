/**
 * popup.js
 *
 * 界面逻辑。不含任何设计逻辑——所有规范来自 kit。
 */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    tabId: null,
    page: null,
    result: null,
    generating: false,
    manualScreenshot: null   // 用户自己上传的截图（dataURL）
  };

  /* ==========================================================================
     初始化
     ========================================================================== */

  async function init() {
    await loadSettings();
    await checkKit();
    await readCurrentPage();
    bindEvents();
  }

  async function loadSettings() {
    var cfg = await chrome.storage.local.get(['apiBase', 'apiKey', 'model']);
    $('apiBase').value = cfg.apiBase || 'https://api.openai.com/v1';
    $('apiKey').value = cfg.apiKey || '';
    $('model').value = cfg.model || 'gpt-4o';
  }

  async function checkKit() {
    try {
      var res = await chrome.runtime.sendMessage({ action: 'getKitInfo' });
      if (res && res.ok) {
        $('kitStatus').textContent =
          'kit 就绪 · ' + res.info.classCount + ' 类名 / ' +
          res.info.componentCount + ' 组件' +
          (res.info.hasPageAnalyzer ? ' · 转换规则已加载' : ' · ⚠️ 缺转换规则');
      } else {
        $('kitStatus').textContent = '⚠️ kit 加载失败：' + (res && res.error ? res.error : '未知');
        $('kitStatus').style.color = 'var(--td-error-color)';
      }
    } catch (e) {
      $('kitStatus').textContent = '⚠️ ' + e.message;
      $('kitStatus').style.color = 'var(--td-error-color)';
    }
  }

  async function readCurrentPage() {
    try {
      var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tabs.length) {
        $('pageTitle').textContent = '没有活动标签页';
        return;
      }
      var tab = tabs[0];
      state.tabId = tab.id;

      $('pageTitle').textContent = tab.title || '(无标题)';
      $('pageMeta').textContent = tab.url || '';

      // 尝试提取页面结构（只为显示类型，不传 AI）
      try {
        var res = await chrome.tabs.sendMessage(tab.id, { action: 'analyzePage' });
        if (res && res.ok) {
          state.page = res.data;
          var typeName = {
            'table-list': '数据表格页',
            'form': '表单页',
            'list': '列表页',
            'dashboard': '数据看板',
            'unknown': '未知类型'
          }[res.data.pageType] || res.data.pageType;

          var parts = [typeName];
          if (res.data.tables.length) parts.push(res.data.tables.length + ' 个表格');
          if (res.data.forms.length) parts.push(res.data.forms.length + ' 个字段');
          if (res.data.tabs.length) parts.push(res.data.tabs.length + ' 个 Tab');
          if (res.data.iframes.length) {
            var blocked = res.data.iframes.filter(function (f) { return !f.accessible; }).length;
            if (blocked) parts.push('⚠️ ' + blocked + ' 个 iframe 读不到');
          }
          $('pageMeta').textContent = parts.join(' · ');
        }
      } catch (e) {
        $('pageMeta').textContent = tab.url + ' （无法读取页面结构，请刷新页面后重试）';
      }
    } catch (e) {
      $('pageTitle').textContent = '读取失败：' + e.message;
    }
  }

  /* ==========================================================================
     事件绑定
     ========================================================================== */

  function bindEvents() {
    $('btnSettings').addEventListener('click', function () {
      var panel = $('settingsPanel');
      panel.hidden = !panel.hidden;
      $('mainPanel').hidden = !panel.hidden;
    });

    $('btnSave').addEventListener('click', saveSettings);
    $('btnTestApi').addEventListener('click', testApi);

    $('btnGenerate').addEventListener('click', generate);

    // 产出勾选联动提示
    ['outHtml', 'outVue', 'outUirequest'].forEach(function (id) {
      $(id).addEventListener('change', updateOutputHint);
    });

    // 截图相关
    $('useScreenshot').addEventListener('change', onScreenshotToggle);
    $('manualShot').addEventListener('change', onManualScreenshot);
    $('manualShotClear').addEventListener('click', clearManualScreenshot);

    // 结果 tab
    document.querySelectorAll('.result__tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var name = tab.getAttribute('data-tab');
        document.querySelectorAll('.result__tab').forEach(function (t) {
          t.classList.toggle('result__tab--active', t === tab);
        });
        $('panePreview').hidden = name !== 'preview';
        $('paneCode').hidden = name !== 'code';
        $('paneVue').hidden = name !== 'vue';
        $('paneUirequest').hidden = name !== 'uirequest';
      });
    });

    $('btnDownload').addEventListener('click', download);
    $('btnDownloadVue').addEventListener('click', downloadVue);
    $('btnCopy').addEventListener('click', copyCode);
    $('btnOpenTab').addEventListener('click', openInTab);

    // 进度监听
    chrome.runtime.onMessage.addListener(function (msg) {
      if (msg.type === 'progress' && state.generating) {
        var pct = Math.min(90, 15 + Math.floor(msg.chars / 200));
        $('progressFill').style.width = pct + '%';
        $('progressText').textContent = '生成中… 已输出 ' + msg.chars + ' 字符';
      }
    });
  }

  async function saveSettings() {
    var apiBase = $('apiBase').value.trim();
    var apiKey = $('apiKey').value.trim();
    var model = $('model').value.trim();

    if (!apiBase || !apiKey || !model) {
      setStatus('settingsStatus', '三项都要填', 'err');
      return;
    }

    await chrome.storage.local.set({ apiBase: apiBase, apiKey: apiKey, model: model });
    setStatus('settingsStatus', '已保存', 'ok');
  }

  async function testApi() {
    setStatus('settingsStatus', '测试中…', '');
    // 先存再测
    await chrome.storage.local.set({
      apiBase: $('apiBase').value.trim(),
      apiKey: $('apiKey').value.trim(),
      model: $('model').value.trim()
    });
    var res = await chrome.runtime.sendMessage({ action: 'testApi' });
    if (res && res.ok) {
      setStatus('settingsStatus', '✓ 连接成功', 'ok');
    } else {
      setStatus('settingsStatus', '✗ ' + (res && res.error ? res.error : '失败'), 'err');
    }
  }

  /* ==========================================================================
     产出勾选
     ========================================================================== */

  function updateOutputHint() {
    var html = $('outHtml').checked;
    var vue = $('outVue').checked;
    var hint = $('outputHint');

    var parts = [];
    if (html) parts.push('HTML');
    if (vue) parts.push('Vue');
    if ($('outUirequest').checked) parts.push('缺口清单');

    if (!parts.length) {
      hint.textContent = '⚠️ 至少选一项';
      hint.style.color = 'var(--td-error-color)';
    } else if (vue && !html) {
      hint.textContent = '只出 Vue 代码（含 ' + parts.join(' + ') + '）';
      hint.style.color = '';
    } else if (vue) {
      hint.textContent = '同时出 ' + parts.join(' + ') + '，Vue 会多花一些 token 和时间';
      hint.style.color = '';
    } else {
      hint.textContent = '产出 ' + parts.join(' + ');
      hint.style.color = '';
    }
  }

  /* ==========================================================================
     截图
     ========================================================================== */

  function onScreenshotToggle() {
    var on = $('useScreenshot').checked;
    $('manualShotRow').hidden = !on;
  }

  /**
   * 用户上传自己的截图
   * 用途：页面在 iframe 里读不到、或者 AI 看不到的部分（比如图表）
   */
  function onManualScreenshot(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;

    if (!/^image\//.test(file.type)) {
      showError('请选择图片文件');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showError('图片超过 8MB，请压缩后重试');
      return;
    }

    var reader = new FileReader();
    reader.onload = function () {
      state.manualScreenshot = reader.result;
      $('manualShotName').textContent = file.name;
      $('manualShotClear').hidden = false;
      $('errorBox').hidden = true;
    };
    reader.onerror = function () {
      showError('图片读取失败');
    };
    reader.readAsDataURL(file);
  }

  function clearManualScreenshot() {
    state.manualScreenshot = null;
    $('manualShot').value = '';
    $('manualShotName').textContent = '';
    $('manualShotClear').hidden = true;
  }

  /* ==========================================================================
     生成
     ========================================================================== */

  async function generate() {
    if (state.generating) return;
    if (!state.tabId) {
      showError('没有可用的标签页');
      return;
    }

    var output = [];
    if ($('outHtml').checked) output.push('html');
    if ($('outVue').checked) output.push('vue');
    if ($('outUirequest').checked) output.push('uirequest');
    if (!output.length) {
      showError('至少选一个产出');
      return;
    }

    state.generating = true;
    $('btnGenerate').disabled = true;
    $('btnGenerate').textContent = '生成中…';
    $('progress').hidden = false;
    $('progressFill').style.width = '10%';
    $('progressText').textContent = '正在提取页面结构…';
    $('errorBox').hidden = true;
    $('result').hidden = true;

    try {
      var res = await chrome.runtime.sendMessage({
        action: 'generate',
        tabId: state.tabId,
        options: {
          mode: $('mode').value,
          requirement: $('requirement').value.trim(),
          output: output,
          useScreenshot: $('useScreenshot').checked,
          manualScreenshot: state.manualScreenshot
        }
      });

      if (!res || !res.ok) {
        throw new Error(res && res.error ? res.error : '生成失败');
      }

      state.result = res;
      showResult(res);

      $('progressFill').style.width = '100%';
      $('progressText').textContent = '完成';
    } catch (e) {
      showError(e.message);
    } finally {
      state.generating = false;
      $('btnGenerate').disabled = false;
      $('btnGenerate').textContent = '生成移动端页面';
      setTimeout(function () { $('progress').hidden = true; }, 800);
    }
  }

  function showResult(res) {
    var r = res.result;

    // 只选了 Vue 时，html 可能为空，不算错误
    if (!r.html && !r.vue) {
      showError('AI 没有返回代码块。原始返回：\n' + r.raw.slice(0, 500));
      return;
    }

    // 预览（有 HTML 才预览）
    if (r.html) {
      $('previewFrame').srcdoc = r.html;
      $('codeView').value = r.html;
    } else {
      $('previewFrame').srcdoc =
        '<div style="padding:40px;font-family:sans-serif;color:#666;text-align:center;line-height:1.8">' +
        '这次只生成了 Vue 代码，没有 HTML 预览。<br>切到「Vue」标签查看代码。' +
        '</div>';
      $('codeView').value = '（本次未生成 HTML）';
    }

    // Vue
    if (r.vue) {
      $('vueView').value = r.vue;
      $('tabVue').hidden = false;
      $('btnDownloadVue').hidden = false;
    } else {
      $('tabVue').hidden = true;
      $('btnDownloadVue').hidden = true;
    }

    // 缺口
    $('uirequestView').textContent = r.uirequest || '（无缺口清单）';

    // 元信息
    var meta = [];
    meta.push('kit v' + res.meta.kitVersion);
    meta.push(res.meta.mode);
    meta.push('prompt 约 ' + res.meta.estimatedTokens + ' tokens');
    if (r.html) meta.push('HTML ' + Math.round(r.html.length / 1024) + 'KB');
    if (r.vue) meta.push('Vue ' + Math.round(r.vue.length / 1024) + 'KB');
    if (res.meta.htmlTruncated) meta.push('⚠️ 页面 HTML 已截断');
    if (res.page.iframes && res.page.iframes.some(function (f) { return !f.accessible; })) {
      meta.push('⚠️ 有 iframe 读不到');
    }
    $('resultMeta').textContent = meta.join(' · ');

    $('result').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ==========================================================================
     结果操作
     ========================================================================== */

  function safeFileName(title) {
    return (title || 'page').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
  }

  async function download() {
    if (!state.result || !state.result.result.html) return;

    var html = state.result.result.html;
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);

    await chrome.downloads.download({
      url: url,
      filename: safeFileName(state.result.page.title) + '-mobile.html',
      saveAs: true
    });

    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  async function downloadVue() {
    if (!state.result || !state.result.result.vue) return;

    var vue = state.result.result.vue;
    var blob = new Blob([vue], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);

    // 组件名用页面标题转 PascalCase
    var name = (state.result.page.title || 'Page')
      .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); })
      .join('') || 'Page';

    await chrome.downloads.download({
      url: url,
      filename: name + '.vue',
      saveAs: true
    });

    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  async function copyCode() {
    if (!state.result) return;
    var r = state.result.result;

    // 复制当前激活的 tab 的内容
    var activeTab = document.querySelector('.result__tab--active');
    var name = activeTab ? activeTab.getAttribute('data-tab') : 'code';

    var text = '';
    if (name === 'vue' && r.vue) text = r.vue;
    else if (name === 'uirequest' && r.uirequest) text = r.uirequest;
    else if (r.html) text = r.html;
    else text = r.vue || '';

    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      var btn = $('btnCopy');
      var old = btn.textContent;
      btn.textContent = '已复制';
      setTimeout(function () { btn.textContent = old; }, 1500);
    } catch (e) {
      showError('复制失败：' + e.message);
    }
  }

  function openInTab() {
    if (!state.result || !state.result.result.html) return;
    var blob = new Blob([state.result.result.html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    chrome.tabs.create({ url: url });
  }

  /* ==========================================================================
     工具
     ========================================================================== */

  function showError(msg) {
    $('errorBox').textContent = msg;
    $('errorBox').hidden = false;
  }

  function setStatus(id, text, type) {
    var el = $(id);
    el.textContent = text;
    el.className = 'status' + (type ? ' status--' + type : '');
  }

  /* 启动 */
  init();
})();
