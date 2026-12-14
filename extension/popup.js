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
    taskId: null,
    manualScreenshot: null,
    useScreenshot: false,
    outputs: ['html', 'uirequest']
  };

  /**
   * 阶段文案（和 background 的 PHASES.label 保持一致）
   */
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

  var CURRENT_VERSION = chrome.runtime.getManifest().version;

  /* ==========================================================================
     初始化
     ========================================================================== */

  async function init() {
    $('kitVersion').textContent = 'v' + CURRENT_VERSION;

    // 图标先加载，避免界面先出现再跳变
    await KitIcons.ensureLoaded();
    KitIcons.hydrate();

    await loadSettings();
    await checkKit();
    await readCurrentPage();
    bindEvents();
    updateOutputHint();

    // 恢复上次的进度/结果（popup 关过再开）
    await restoreState();

    // 版本检测：异步，不阻塞
    checkUpdate(false);
  }

  /**
   * 后台刚跑完，把结果拉回来显示
   */
  async function restoreFinishedResult() {
    try {
      var r = await chrome.runtime.sendMessage({ action: 'getPanelState' });
      if (!r || !r.ok || !r.state || !r.state.result) return;

      state.generating = false;
      state.result = r.state.result;
      $('btnGenerate').disabled = false;
      $('btnGenerateText').textContent = '生成移动端页面';
      $('btnStop').disabled = true;

      renderProgress({ phase: 'done', stageLabel: '完成', percent: 100, detail: '完成' });
      showResult(r.state.result);
      setTimeout(function () { $('progress').hidden = true; }, 1200);
    } catch (e) {
      console.warn(e.message);
    }
  }

  /**
   * 恢复面板状态
   *
   * popup 一关内存就清空，但 background 把状态存进了 storage.session。
   * 重开时读回来，把进度条或结果还原。
   */
  async function restoreState() {
    try {
      var r = await chrome.runtime.sendMessage({ action: 'getPanelState' });
      if (!r || !r.ok || !r.state) return;

      var st = r.state;

      if (st.status === 'running') {
        // 任务还在跑：恢复进度显示
        state.generating = true;
        state.taskId = st.taskId;
        $('btnGenerate').disabled = true;
        $('btnGenerateText').textContent = '生成中…';
        $('btnStop').disabled = false;

        if (st.progress) {
          renderProgress({
            phase: st.progress.phase,
            stageLabel: PHASE_LABELS[st.progress.phase] || '处理中',
            percent: st.progress.percent || 0,
            detail: st.progress.detail || ''
          });
        }
        return;
      }

      if (st.status === 'done' && st.result) {
        // 有结果：直接渲染出来
        state.result = st.result;
        state.taskId = st.taskId;
        renderProgress({
          phase: 'done',
          stageLabel: '完成',
          percent: 100,
          detail: '上次生成的结果'
        });
        showResult(st.result, true);
        $('progress').hidden = true;
        return;
      }

      if (st.status === 'cancelled') {
        $('progress').hidden = false;
        $('progressStage').textContent = '已停止';
        $('progressDetail').textContent = '上次任务已停止';
        $('progressPercent').textContent = (st.progress && st.progress.percent || 0) + '%';
        $('progressFill').style.width = (st.progress && st.progress.percent || 0) + '%';
        return;
      }

      if (st.status === 'error') {
        showError(st.error || '上次任务失败');
        if (st.progress) {
          $('progress').hidden = false;
          $('progressStage').textContent = '失败';
          $('progressPercent').textContent = st.progress.percent + '%';
          $('progressFill').style.width = st.progress.percent + '%';
          $('progressDetail').textContent = st.progress.detail || '';
        }
      }
    } catch (e) {
      console.warn('状态恢复失败:', e.message);
    }
  }

  async function loadSettings() {
    var cfg = await chrome.storage.local.get(['apiBase', 'apiKey', 'model']);
    $('apiBase').value = cfg.apiBase || 'https://api.deepseek.com/v1';
    $('apiKey').value = cfg.apiKey || '';
    $('model').value = cfg.model || 'deepseek-flash';
  }

  async function checkKit() {
    var el = $('kitStatus');
    try {
      var res = await chrome.runtime.sendMessage({ action: 'getKitInfo' });
      if (res && res.ok) {
        el.textContent =
          'kit 就绪 · ' + res.info.classCount + ' 类名 / ' + res.info.componentCount + ' 组件';
      } else {
        el.textContent = '⚠️ kit 加载失败';
        el.style.color = 'var(--td-error-color)';
      }
    } catch (e) {
      el.textContent = '⚠️ ' + e.message;
      el.style.color = 'var(--td-error-color)';
    }
  }

  async function readCurrentPage() {
    var card = $('pageInfo');
    card.classList.add('page-card--loading');

    try {
      var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tabs.length) {
        $('pageTitle').textContent = '没有活动标签页';
        card.classList.remove('page-card--loading');
        return;
      }
      var tab = tabs[0];
      state.tabId = tab.id;

      $('pageTitle').textContent = tab.title || '(无标题)';
      $('pageMeta').textContent = tab.url || '';

      try {
        var res = await chrome.tabs.sendMessage(tab.id, { action: 'analyzePage' });
        if (res && res.ok) {
          // 渲染明细面板（用户可点开验证提取结果）
          renderInspect(res.data);
          $('pageInfo').hidden = false;
        }
      } catch (e) {
        $('pageMeta').textContent = tab.url + '（无法读取结构，刷新页面后重试）';
      }
    } catch (e) {
      $('pageTitle').textContent = '读取失败：' + e.message;
    } finally {
      card.classList.remove('page-card--loading');
    }
  }

  /* ==========================================================================
     版本检测
     ========================================================================== */

  async function checkUpdate(manual) {
    var btn = $('btnCheckUpdate');
    var btnText = $('btnCheckUpdateText');

    if (manual) {
      btn.disabled = true;
      btn.classList.add('app-footer__check--loading');
      btnText.textContent = '检查中…';
    }

    try {
      var r = manual
        ? await KitUpdate.forceCheck(CURRENT_VERSION)
        : await KitUpdate.checkUpdate(CURRENT_VERSION);

      if (!r.ok) {
        if (manual) {
          showUpdateBar('无法检查更新：' + (r.error || '未知错误'), r.url, true);
        }
        return;
      }

      if (r.hasUpdate) {
        showUpdateBar('新版本 v' + r.latest + ' 可用（当前 v' + CURRENT_VERSION + '）', r.url, false);
      } else if (manual) {
        showUpdateBar('已是最新版本 v' + CURRENT_VERSION, r.url, true);
        // 3 秒后自动收起提示
        setTimeout(function () {
          var bar = $('updateBar');
          if (bar && !bar.hidden && bar.querySelector('.t-tag__text').textContent === '提示') {
            bar.hidden = true;
          }
        }, 3000);
      }
    } catch (e) {
      if (manual) {
        showUpdateBar('检查失败：' + e.message, null, true);
      }
    } finally {
      if (manual) {
        btn.disabled = false;
        btn.classList.remove('app-footer__check--loading');
        btnText.textContent = '检查更新';
      }
    }
  }

  function showUpdateBar(text, url, isInfo) {
    var bar = $('updateBar');
    $('updateText').textContent = text;

    var tag = bar.querySelector('.t-tag');
    var tagText = bar.querySelector('.t-tag__text');
    if (isInfo) {
      tag.className = 't-tag t-tag--light t-tag--default t-tag--round';
      tagText.textContent = '提示';
    } else {
      tag.className = 't-tag t-tag--light t-tag--warning t-tag--round';
      tagText.textContent = '有新版本';
    }

    if (url) {
      $('updateLink').href = url;
      $('updateLink').hidden = false;
      $('updateLinkText').textContent = isInfo ? '查看仓库' : '去下载';
    } else {
      $('updateLink').hidden = true;
    }

    bar.hidden = false;
    // 重播入场动画
    bar.style.animation = 'none';
    void bar.offsetWidth;
    bar.style.animation = '';
  }

  /* ==========================================================================
     进度显示
     ========================================================================== */

  /**
   * 阶段 → 步骤条索引（哪些步骤已经走完/正在走）
   */
  var STEP_ORDER = ['extract', 'prompt', 'request', 'generate', 'parse'];

  function renderProgress(p) {
    var box = $('progress');
    box.hidden = false;

    // 阶段名
    var stageName = p.stageLabel || '处理中';
    $('progressStage').textContent = stageName;

    // 百分比
    $('progressPercent').textContent = p.percent + '%';

    // 进度条
    $('progressFill').style.width = p.percent + '%';

    // 细节
    if (p.detail) {
      $('progressDetail').textContent = p.detail;
    }

    // 完成态
    box.classList.toggle('progress--done', p.phase === 'done');

    // 步骤条
    var currentIdx = STEP_ORDER.indexOf(p.phase);
    document.querySelectorAll('.progress__step').forEach(function (el) {
      var phase = el.getAttribute('data-phase');
      var idx = STEP_ORDER.indexOf(phase);
      el.classList.remove('progress__step--active', 'progress__step--done');

      if (p.phase === 'done') {
        el.classList.add('progress__step--done');
      } else if (idx === currentIdx) {
        el.classList.add('progress__step--active');
      } else if (idx >= 0 && currentIdx >= 0 && idx < currentIdx) {
        el.classList.add('progress__step--done');
      }
    });
  }

  function resetProgress() {
    var box = $('progress');
    box.hidden = false;
    box.classList.remove('progress--done');
    $('progressFill').style.width = '0%';
    $('progressPercent').textContent = '0%';
    $('progressStage').textContent = '准备中';
    $('progressDetail').textContent = '正在检查配置…';
    document.querySelectorAll('.progress__step').forEach(function (el) {
      el.classList.remove('progress__step--active', 'progress__step--done');
    });
  }

  /* ==========================================================================
     识别结果明细
     ========================================================================== */

  /**
   * 渲染「它到底抓到了什么」
   *
   * 这是让用户能验证的核心：点开卡片就能看到提取的所有东西，
   * 和自己眼睛看到的页面对照，不一致就知道是提取漏了。
   */
  function renderInspect(page) {
    state.page = page;

    // —— 结构：完整摘要 ——
    $('inspectSummaryText').textContent = page.summary || '（无摘要）';

    // —— 字段清单 ——
    var fieldBox = $('inspectFields');
    if (!page.forms || !page.forms.length) {
      fieldBox.innerHTML = '<div class="table-empty">没有提取到表单字段</div>';
    } else {
      var visible = page.forms.filter(function (f) { return !f.hidden; });
      var hidden = page.forms.filter(function (f) { return f.hidden; });

      var html = '<div class="field-list">';
      if (visible.length) {
        visible.forEach(function (f) {
          html += fieldItemHtml(f, false);
        });
      }
      if (hidden.length) {
        html += '<div class="inspect__divider">以下在隐藏区域（弹窗/抽屉）</div>';
        hidden.forEach(function (f) {
          html += fieldItemHtml(f, true);
        });
      }
      html += '</div>';
      fieldBox.innerHTML = html;
    }

    // —— 表格 ——
    var tableBox = $('inspectTables');
    if (!page.tables || !page.tables.length) {
      tableBox.innerHTML = '<div class="table-empty">没有提取到表格</div>';
    } else {
      var thtml = '';
      page.tables.forEach(function (t, i) {
        var title = '表格 ' + (i + 1) + '：' + t.headers.length + ' 列 / ' + t.rowCount + ' 行' +
          (t.hidden ? ' <span class="field-item__badge">隐藏</span>' : '');
        thtml += '<div style="font-size:10.5px;color:var(--td-text-color-secondary);margin:6px 0 4px">' + title + '</div>';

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

    // —— HTML ——
    $('inspectHtmlText').textContent = page.html || '（无 HTML）';

    // —— 统计 ——
    var stats = [];
    stats.push('字段 ' + (page.forms ? page.forms.length : 0) + ' 个');
    stats.push('表格 ' + (page.tables ? page.tables.length : 0) + ' 个');
    if (page.nav && page.nav.length) stats.push('导航 ' + page.nav.length + ' 项');
    if (page.actions) {
      var btnCount = (page.actions.main ? page.actions.main.length : 0) +
        (page.actions.globalTop ? page.actions.globalTop.length : 0) +
        (page.actions.globalSide ? page.actions.globalSide.length : 0);
      if (btnCount) stats.push('按钮 ' + btnCount + ' 个');
    }
    if (page.iframes && page.iframes.length) {
      var blocked = page.iframes.filter(function (f) { return !f.accessible; }).length;
      stats.push('iframe ' + page.iframes.length + ' 个' + (blocked ? '（' + blocked + ' 个读不到）' : ''));
    }
    stats.push('HTML ' + Math.round((page.html || '').length / 1024) + 'KB');

    // 检测可疑情况 —— 帮用户判断「是不是提取漏了」
    var warnings = [];
    if (!page.forms.length && !page.tables.length) {
      warnings.push('⚠️ 什么都没提取到，页面可能主体在 iframe 里，或者需要先刷新页面');
    }
    if (page.iframes && page.iframes.length) {
      var blocked = page.iframes.filter(function (f) { return !f.accessible; }).length;
      if (blocked > 0) {
        warnings.push('⚠️ ' + blocked + ' 个 iframe 读不到（跨域），里面的内容未提取');
      }
    }
    if (page.primary && page.primary.primary === 'empty-table') {
      warnings.push('⚠️ 只找到空表格，没有可参考的数据');
    }

    if (warnings.length) {
      stats.push('');
      warnings.forEach(function (w) { stats.push(w); });
      $('inspectStat').style.color = 'var(--td-warning-color)';
      $('inspectStat').style.whiteSpace = 'pre-line';
    } else {
      $('inspectStat').style.color = '';
      $('inspectStat').style.whiteSpace = '';
    }

    $('inspectStat').textContent = stats.join(' · ');

    // —— 页面卡片上的概要也更新 ——
    var typeName = {
      'table-list': '数据表格页',
      'dialog-form': '弹窗表单',
      'form': '表单页',
      'list': '列表页',
      'dashboard': '数据看板'
    }[page.pageType] || page.pageType;

    var primaryLabel = '';
    if (page.primary) {
      primaryLabel = {
        'dialog-form': '弹窗表单',
        'form': '表单页',
        'form-with-subtables': '表单页+子表',
        'table-list': '列表页',
        'empty-table': '空表格',
        'dashboard': '看板页'
      }[page.primary.primary] || '';
    }

    var parts = [];
    if (primaryLabel) parts.push('主体：' + primaryLabel);
    else parts.push(typeName);
    if (page.tables && page.tables.length) parts.push(page.tables.length + ' 个表格');
    if (page.forms && page.forms.length) parts.push(page.forms.length + ' 个字段');
    $('pageMeta').textContent = parts.join(' · ');
  }

  function fieldItemHtml(f, hidden) {
    var html = '<div class="field-item' + (hidden ? ' field-item--hidden' : '') + '">';
    html += '<span class="field-item__name">' + esc(f.label) + '</span>';
    if (f.required) html += '<span class="field-item__badge">必填</span>';
    html += '<span class="field-item__type">' + esc(f.type) + '</span>';
    html += '</div>';
    return html;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * 展开/收起明细
   */
  function toggleInspect() {
    var card = $('pageInfo');
    var box = $('inspect');
    var open = box.hidden;
    box.hidden = !open;
    card.classList.toggle('page-card--open', open);
  }

  /* ==========================================================================
     事件绑定
     ========================================================================== */

  function bindEvents() {
    // 点页面卡片展开/收起识别结果
    $('pageCardRow').addEventListener('click', function (e) {
      // 别让内部按钮触发两次
      if (e.target.closest('.inspect')) return;
      toggleInspect();
    });

    // 明细 tab 切换
    document.querySelectorAll('.inspect__tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var name = this.getAttribute('data-inspect');
        document.querySelectorAll('.inspect__tab').forEach(function (t) {
          t.classList.toggle('inspect__tab--active', t === this);
        }, this);
        $('inspectSummary').hidden = name !== 'summary';
        $('inspectFields').hidden = name !== 'fields';
        $('inspectTables').hidden = name !== 'tables';
        $('inspectHtml').hidden = name !== 'html';
      });
    });

    // 复制摘要
    $('inspectCopy').addEventListener('click', async function () {
      var text = (state.page && state.page.summary) || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        var span = this.querySelector('span:last-child');
        var old = span.textContent;
        span.textContent = '已复制';
        setTimeout(function () { span.textContent = old; }, 1500);
      } catch (e) {
        showError('复制失败：' + e.message);
      }
    });

    // 设置面板切换
    $('btnSettings').addEventListener('click', function () {
      var p = $('settingsPanel');
      p.hidden = !p.hidden;
      $('mainPanel').hidden = !p.hidden;
    });

    $('btnSave').addEventListener('click', saveSettings);

    // 关闭设置面板
    $('btnCloseSettings').addEventListener('click', function () {
      $('settingsPanel').hidden = true;
      $('mainPanel').hidden = false;
    });
    $('btnTestApi').addEventListener('click', testApi);
    $('btnGenerate').addEventListener('click', generate);
    $('btnStop').addEventListener('click', stopGenerate);

    // 打开对比视图
    $('btnOpenCompare').addEventListener('click', async function () {
      try {
        // 把弹窗里选的选项带过去，避免两边状态不一致
        await chrome.storage.local.set({
          useScreenshot: state.useScreenshot || !!state.manualScreenshot,
          outputs: state.outputs.slice(),
          requirement: $('requirement').value.trim()
        });

        await chrome.runtime.sendMessage({
          action: 'openCompare',
          tabId: state.tabId
        });

        // 手动上传的截图（base64）单独传，
        // 太大不能塞 local storage，用 session
        if (state.manualScreenshot) {
          await chrome.storage.session.set({ pendingManualShot: state.manualScreenshot });
        } else {
          await chrome.storage.session.remove('pendingManualShot');
        }

        window.close();
      } catch (e) {
        showError('打开失败：' + e.message);
      }
    });

    // 打开诊断页
    var diagBtn = $('btnDiag');
    if (diagBtn) {
      diagBtn.addEventListener('click', function () {
        chrome.tabs.create({ url: chrome.runtime.getURL('diag.html') });
      });
    }

    // 打开读图测试页
    var testImgBtn = $('btnTestImage');
    if (testImgBtn) {
      testImgBtn.addEventListener('click', function () {
        chrome.tabs.create({ url: chrome.runtime.getURL('test-image.html') });
      });
    }

    // 产出标签（多选）
    document.querySelectorAll('[data-out]').forEach(function (tag) {
      tag.addEventListener('click', function () {
        var key = this.getAttribute('data-out');
        var idx = state.outputs.indexOf(key);
        if (idx >= 0) {
          if (state.outputs.length === 1) return;  // 至少留一个
          state.outputs.splice(idx, 1);
          this.classList.remove('t-tag--checked');
        } else {
          state.outputs.push(key);
          this.classList.add('t-tag--checked');
        }
        updateOutputHint();
      });
    });

    // 截图开关
    $('tagScreenshot').addEventListener('click', function () {
      state.useScreenshot = !state.useScreenshot;
      this.classList.toggle('t-tag--checked', state.useScreenshot);
    });

    // 上传截图
    $('tagManualShot').addEventListener('click', function () {
      $('manualShot').click();
    });
    $('manualShot').addEventListener('change', onManualScreenshot);
    $('shotClear').addEventListener('click', clearManualScreenshot);

    // 结果 tab
    document.querySelectorAll('.t-tabs__item').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var name = this.getAttribute('data-tab');
        document.querySelectorAll('.t-tabs__item').forEach(function (t) {
          t.classList.toggle('t-tabs__item--active', t === tab);
        });
        $('panePreview').hidden = name !== 'preview';
        $('paneCode').hidden = name !== 'code';
        $('paneVue').hidden = name !== 'vue';
        $('paneUirequest').hidden = name !== 'uirequest';
      });
    });

    // 结果操作
    $('btnDownload').addEventListener('click', download);
    $('btnDownloadVue').addEventListener('click', downloadVue);
    $('btnCopy').addEventListener('click', copyCode);
    $('btnOpenTab').addEventListener('click', openInTab);

    // kit 包下载
    $('btnDownloadKit').addEventListener('click', function () { downloadKitPack(false); });
    $('btnDownloadTask').addEventListener('click', function () { downloadKitPack(true); });

    // 版本检测
    $('btnCheckUpdate').addEventListener('click', function () { checkUpdate(true); });
    $('updateClose').addEventListener('click', function () {
      $('updateBar').hidden = true;
    });

    // 进度
    chrome.runtime.onMessage.addListener(function (msg) {
      // 后台任务完成（可能是 popup 关着的时候跑完的）
      if (msg.type === 'generateDone') {
        restoreFinishedResult();
        return;
      }

      if (msg.type === 'generateFailed') {
        state.generating = false;
        $('btnGenerate').disabled = false;
        $('btnGenerateText').textContent = '生成移动端页面';
        $('btnStop').disabled = true;
        if (msg.cancelled) {
          $('progressStage').textContent = '已停止';
          $('progressDetail').textContent = '任务已停止';
        } else {
          showError(msg.error || '生成失败');
        }
        return;
      }

      if (msg.type !== 'progress') return;
      if (!state.generating) return;

      if (msg.taskId) state.taskId = msg.taskId;

      renderProgress({
        phase: msg.phase,
        stageLabel: PHASE_LABELS[msg.phase] || '处理中',
        percent: msg.percent || 0,
        detail: msg.detail || ''
      });
    });
  }

  function updateOutputHint() {
    // 标签状态已由 class 表达，这里不用额外提示
  }

  /* ==========================================================================
     设置
     ========================================================================== */

  async function saveSettings() {
    var apiBase = $('apiBase').value.trim();
    var apiKey = $('apiKey').value.trim();
    var model = $('model').value.trim();

    if (!apiBase || !apiKey || !model) {
      setStatus('settingsStatus', '三项都要填', 'err');
      return;
    }

    await chrome.storage.local.set({ apiBase: apiBase, apiKey: apiKey, model: model });
    setStatus('settingsStatus', '✓ 已保存', 'ok');

    // 保存成功后自动收起面板，回到主界面
    setTimeout(function () {
      $('settingsPanel').hidden = true;
      $('mainPanel').hidden = false;
      setStatus('settingsStatus', '', '');
    }, 700);
  }

  async function testApi() {
    setStatus('settingsStatus', '测试中…', '');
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
     截图
     ========================================================================== */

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
      $('shotName').textContent = file.name;
      $('shotInfo').hidden = false;
      $('tagManualShot').classList.add('t-tag--checked');
      $('errorBox').hidden = true;
    };
    reader.onerror = function () { showError('图片读取失败'); };
    reader.readAsDataURL(file);
  }

  function clearManualScreenshot() {
    state.manualScreenshot = null;
    $('manualShot').value = '';
    $('shotInfo').hidden = true;
    $('tagManualShot').classList.remove('t-tag--checked');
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

    // 有手动截图时，自动启用截图
    var useShot = state.useScreenshot || !!state.manualScreenshot;

    state.generating = true;
    state.taskId = null;      // 等 background 回传
    $('btnGenerate').disabled = true;
    $('btnGenerateText').textContent = '生成中…';
    $('errorBox').hidden = true;
    $('result').hidden = true;
    resetProgress();

    // 停止按钮
    $('btnStop').disabled = false;
    $('btnStop').querySelector('span:last-child').textContent = '停止';

    try {
      var res = await chrome.runtime.sendMessage({
        action: 'generate',
        tabId: state.tabId,
        options: {
          mode: $('mode').value,
          requirement: $('requirement').value.trim(),
          output: state.outputs.slice(),
          useScreenshot: useShot,
          manualScreenshot: state.manualScreenshot
        }
      });

      // 用户主动停止
      if (res && res.cancelled) {
        renderProgress({
          phase: 'parse',
          stageLabel: '已停止',
          percent: parseInt($('progressPercent').textContent, 10) || 0,
          detail: '任务已停止，没有产出'
        });
        $('progress').classList.remove('progress--done');
        $('progressDetail').textContent = '任务已停止';
        $('progressStage').textContent = '已停止';
        return;
      }

      if (!res || !res.ok) {
        throw new Error(res && res.error ? res.error : '生成失败');
      }

      state.result = res;
      state.taskId = res.taskId;

      renderProgress({
        phase: 'done',
        stageLabel: '完成',
        percent: 100,
        detail: '共 ' + res.meta.estimatedTokens.toLocaleString() + ' tokens'
      });

      showResult(res);
    } catch (e) {
      showError(e.message);
    } finally {
      state.generating = false;
      $('btnGenerate').disabled = false;
      $('btnGenerateText').textContent = '生成移动端页面';
      $('btnStop').disabled = true;

      // 完成后停 1.2 秒再收起，让用户看到 100%
      var isDone = $('progress').classList.contains('progress--done');
      setTimeout(function () {
        if (isDone) $('progress').hidden = true;
      }, 1200);
    }
  }

  /**
   * 停止生成
   */
  async function stopGenerate() {
    if (!state.generating) return;

    var btn = $('btnStop');
    btn.disabled = true;
    btn.querySelector('span:last-child').textContent = '停止中';

    try {
      // taskId 还没拿到时，等一小会儿再试
      if (!state.taskId) {
        // 从最近一次进度消息里拿
        // （background 在第一个 emitProgress 里就带 taskId 了）
        for (var i = 0; i < 10 && !state.taskId; i++) {
          await new Promise(function (r) { setTimeout(r, 100); });
        }
      }

      if (state.taskId) {
        await chrome.runtime.sendMessage({
          action: 'cancelGenerate',
          taskId: state.taskId
        });
      }
    } catch (e) {
      console.warn('停止失败:', e.message);
    }
  }

  function showResult(res, isRestore) {
    var r = res.result;

    if (!r.html && !r.vue) {
      showError('AI 没有返回代码块。原始返回：\n' + (r.raw || '').slice(0, 500));
      return;
    }

    if (r.html) {
      $('previewFrame').srcdoc = r.html;
      $('codeView').value = r.html;
    } else {
      $('previewFrame').srcdoc =
        '<div style="padding:40px;font-family:sans-serif;color:#999;text-align:center;line-height:1.8;font-size:13px">' +
        '本次只生成了 Vue 代码<br>切到「Vue」标签查看</div>';
      $('codeView').value = '（本次未生成 HTML）';
    }

    if (r.vue) {
      $('vueView').value = r.vue;
      $('tabVue').hidden = false;
      $('btnDownloadVue').hidden = false;
    } else {
      $('tabVue').hidden = true;
      $('btnDownloadVue').hidden = true;
    }

    $('uirequestView').textContent = r.uirequest || '（无缺口清单）';

    var meta = [];
    meta.push('kit v' + res.meta.kitVersion);
    meta.push('约 ' + res.meta.estimatedTokens + ' tokens');
    if (r.html) meta.push('HTML ' + Math.round(r.html.length / 1024) + 'KB');
    if (r.vue) meta.push('Vue ' + Math.round(r.vue.length / 1024) + 'KB');
    if (res.page.hasScreenshot) meta.push('含截图');
    if (res.meta.htmlTruncated) meta.push('⚠️ HTML 已截断');
    $('resultMeta').textContent = meta.join(' · ');

    $('result').hidden = false;

    // 恢复时不滚动（避免一打开就跳），正常生成时才滚
    if (!isRestore) {
      $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /* ==========================================================================
     结果操作
     ========================================================================== */

  function safeFileName(title) {
    return (title || 'page').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
  }

  async function download() {
    if (!state.result || !state.result.result.html) return;
    var blob = new Blob([state.result.result.html], { type: 'text/html;charset=utf-8' });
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
    var blob = new Blob([state.result.result.vue], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);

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
    var active = document.querySelector('.t-tabs__item--active');
    var name = active ? active.getAttribute('data-tab') : 'code';

    var text = '';
    if (name === 'vue' && r.vue) text = r.vue;
    else if (name === 'uirequest' && r.uirequest) text = r.uirequest;
    else if (r.html) text = r.html;
    else text = r.vue || '';

    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      var btn = $('btnCopy');
      var span = $('btnCopyText');
      var old = span.textContent;
      span.textContent = '已复制';
      setTimeout(function () { span.textContent = old; }, 1500);
    } catch (e) {
      showError('复制失败：' + e.message);
    }
  }

  function openInTab() {
    if (!state.result || !state.result.result.html) return;
    var blob = new Blob([state.result.result.html], { type: 'text/html;charset=utf-8' });
    chrome.tabs.create({ url: URL.createObjectURL(blob) });
  }

  /* ==========================================================================
     kit 包下载
     ========================================================================== */

  async function downloadKitPack(includePage) {
    var btn = includePage ? $('btnDownloadTask') : $('btnDownloadKit');
    var span = btn.querySelector('.t-button__content span:last-child');
    var oldText = span.textContent;

    btn.disabled = true;
    span.textContent = includePage ? '正在读取页面…' : '正在打包…';
    $('kitPackHint').textContent = '';

    try {
      var res = await chrome.runtime.sendMessage({
        action: 'exportKit',
        includePage: includePage,
        tabId: state.tabId
      });

      if (!res || !res.ok) {
        throw new Error(res && res.error ? res.error : '导出失败');
      }

      var files = res.files;
      var stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      var prefix = '';

      if (includePage && state.page && state.page.title) {
        prefix = state.page.title.replace(/[\\/:*?"<>|\s]/g, '_').slice(0, 20) + '-';
      }

      var zipName = prefix + (includePage ? 'td-kit-task-' : 'td-kit-') + stamp + '.zip';
      var result = await KitZip.downloadZip(files, zipName);

      $('kitPackHint').textContent =
        '✓ 已导出 ' + files.length + ' 个文件（' + Math.round(result.size / 1024) + ' KB），解压后看 START-HERE.md';
      $('kitPackHint').style.color = 'var(--td-success-color)';
    } catch (e) {
      $('kitPackHint').textContent = '✗ ' + e.message;
      $('kitPackHint').style.color = 'var(--td-error-color)';
    } finally {
      btn.disabled = false;
      span.textContent = oldText;
    }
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

  /* ==========================================================================
     演示模式（仅用于外部预览页，真实插件里不生效）
     ==========================================================================
     预览页通过 window.__DEMO_RENDER 注入进度，方便看各个百分比的样子。
     真实插件里 window.__DEMO_RENDER 不存在，这段什么都不做。
     ========================================================================== */

  window.__DEMO_RENDER = function (p) {
    state.generating = true;
    renderProgress(p);
  };

  init();
})();
