/**
 * test-image.js —— 截图传图测试
 *
 * 目的：用真实 API 请求验证「模型能不能收到图片」。
 *
 * 做法：
 *   发一次最小请求，content 里放一张图 + 一句「这是什么颜色」
 *   看模型能不能答对 —— 答对说明图片真的传到了。
 *
 * 三种结果：
 *   ✅ 成功且答对  → 图片确实传到了，模型能看
 *   ⚠️ 成功但答错  → 图片可能没传到，或模型没看懂
 *   ❌ 400 报错    → 模型不支持图片，或被网关拦了
 */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    imageDataUrl: null,
    imageSize: 0
  };

  /* ==========================================================================
     初始化
     ========================================================================== */

  async function init() {
    // 读已有配置
    try {
      var cfg = await chrome.storage.local.get(['apiBase', 'apiKey', 'model']);
      $('apiBase').value = cfg.apiBase || 'https://api.deepseek.com/v1';
      $('apiKey').value = cfg.apiKey || '';
      $('model').value = cfg.model || 'deepseek-flash';
    } catch (e) { /* 忽略 */ }

    bind();
  }

  function bind() {
    $('btnMakeShot').addEventListener('click', captureCurrentTab);
    $('btnMakeCanvas').addEventListener('click', makeTestCanvas);
    $('btnPickFile').addEventListener('click', function () {
      $('fileInput').click();
    });
    $('fileInput').addEventListener('change', onFilePicked);
    $('btnTest').addEventListener('click', runTest);
  }

  /**
   * 生成一张测试图：白底 + 一个红方块 + 一行字
   *
   * 为什么用这个而不是截图：
   *   截图内容复杂，模型答对了也可能在瞎猜。
   *   这张图有个唯一的「红方块」，答对就是真看到了。
   */
  function makeTestCanvas() {
    var canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    var ctx = canvas.getContext('2d');

    // 白底
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 600, 400);

    // 红方块
    ctx.fillStyle = '#e53935';
    ctx.fillRect(220, 90, 160, 160);

    // 说明文字
    ctx.fillStyle = '#333333';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('测试图 · 中间是什么颜色？', 300, 310);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#888888';
    ctx.fillText('TDesign Mobile Kit image test', 300, 345);

    var dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setImage(dataUrl, '测试图（含红方块）');
  }

  /* ==========================================================================
     取图
     ========================================================================== */

  /**
   * 截当前标签页
   *
   * 注意：这个测试页本身就是当前页，
   * 所以截到的会是这个测试页 —— 但足够验证「图片能不能传」。
   */
  async function captureCurrentTab() {
    setStatus('正在截图…', '');

    try {
      // 找当前窗口
      var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      var tab = tabs[0];

      if (!tab) throw new Error('找不到当前标签页');

      // 如果当前就是本页，也能截（截自己）
      var dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: 'jpeg',
        quality: 80
      });

      await setImage(dataUrl, '截图（当前页）');
    } catch (e) {
      setStatus('截图失败：' + e.message + '\n\n可以改用「选一张图」', 'bad');
    }
  }

  function onFilePicked(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;

    var reader = new FileReader();
    reader.onload = function () {
      setImage(reader.result, '本地文件：' + file.name);
    };
    reader.readAsDataURL(file);
  }

  async function setImage(dataUrl, label) {
    // 压缩到 1024 宽，和插件生成时一致
    try {
      var compressed = await compress(dataUrl, 1024);
      state.imageDataUrl = compressed;
      state.imageSize = compressed.length;

      var box = $('shotPreview');
      box.innerHTML = '';
      var img = document.createElement('img');
      img.src = compressed;
      box.appendChild(img);

      var kb = Math.round(compressed.length / 1024);
      $('shotMeta').textContent = label + ' · 压缩后 ' + kb + 'KB';
      setStatus('图片已就绪', 'ok');
    } catch (e) {
      setStatus('图片处理失败：' + e.message, 'bad');
    }
  }

  /**
   * 压缩图片（和 background.js 的 compressScreenshot 逻辑一致）
   */
  async function compress(dataUrl, maxWidth) {
    var blob = await (await fetch(dataUrl)).blob();
    var bitmap = await createImageBitmap(blob);

    var scale = Math.min(1, maxWidth / bitmap.width);
    var w = Math.round(bitmap.width * scale);
    var h = Math.round(bitmap.height * scale);

    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);

    return canvas.toDataURL('image/jpeg', 0.75);
  }

  /* ==========================================================================
     发请求
     ========================================================================== */

  async function runTest() {
    var apiBase = $('apiBase').value.trim().replace(/\/+$/, '');
    var apiKey = $('apiKey').value.trim();
    var model = $('model').value.trim();

    if (!apiBase || !apiKey || !model) {
      setStatus('三项都要填', 'bad');
      return;
    }

    if (!state.imageDataUrl) {
      setStatus('先取一张图（截图或选文件）', 'bad');
      return;
    }

    $('btnTest').disabled = true;
    setStatus('发送中…', '');
    $('resultDetail').innerHTML = '';
    $('payloadView').textContent = '（发送中）';

    var kb = Math.round(state.imageSize / 1024);

    var body = {
      model: model,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '这张图里有一个显眼的红色方块。请只回答：你看到图片了吗？如果看到了，方块是什么颜色？'
            },
            {
              type: 'image_url',
              image_url: { url: state.imageDataUrl }
            }
          ]
        }
      ],
      max_tokens: 100,
      temperature: 0
    };

    // 展示请求体（base64 换成占位）
    var viewBody = JSON.parse(JSON.stringify(body));
    viewBody.messages[0].content[1].image_url.url =
      'data:image/jpeg;base64,<共 ' + kb + 'KB，已省略>';
    $('payloadView').textContent =
      'POST ' + apiBase + '/chat/completions\n\n' +
      JSON.stringify(viewBody, null, 2);

    var t0 = Date.now();

    try {
      var res = await fetch(apiBase + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + apiKey
        },
        body: JSON.stringify(body)
      });

      var elapsed = Date.now() - t0;
      var text = await res.text();

      if (!res.ok) {
        renderFailure(res.status, text, elapsed, model);
        return;
      }

      var json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        renderFailure('解析失败', text.slice(0, 800), elapsed, model);
        return;
      }

      var reply = (json.choices && json.choices[0] &&
        json.choices[0].message && json.choices[0].message.content) || '';

      renderSuccess(reply, json, elapsed, kb);
    } catch (e) {
      renderError(e.message, model);
    } finally {
      $('btnTest').disabled = false;
    }
  }

  /* ==========================================================================
     结果渲染
     ========================================================================== */

  function renderSuccess(reply, json, elapsed, kb) {
    var said = reply.trim();
    var sawImage = /看到|是的|有图|图片|红色|红/i.test(said);
    var gotColor = /红|red/i.test(said);

    var verdict, cls, explain;

    if (gotColor) {
      verdict = '✅ 成功：图片确实传到了，模型也看懂了';
      cls = 'ok';
      explain = '模型答出了「红色」。说明图片通过 image_url 正确送达，你的模型支持视觉输入。';
    } else if (sawImage) {
      verdict = '⚠️ 部分成功：模型说看到了，但没答出颜色';
      cls = 'warn';
      explain = '图片可能传到了，但模型识别不准，或者压缩后颜色失真。';
    } else {
      verdict = '⚠️ 可疑：模型说没看到图片';
      cls = 'warn';
      explain = '请求成功了，但模型回复里没有提到图片。可能被网关丢弃了图片部分。';
    }

    var usage = json.usage || {};

    $('resultDetail').innerHTML =
      '<div class="' + cls + '" style="margin-bottom:10px">' + verdict + '</div>' +
      '<div style="margin-bottom:10px;line-height:1.8">' + explain + '</div>' +
      '<table>' +
      '<tr><th>耗时</th><td>' + elapsed + ' ms</td></tr>' +
      '<tr><th>图片大小</th><td>' + kb + ' KB</td></tr>' +
      '<tr><th>提示 tokens</th><td>' + (usage.prompt_tokens || '—') +
        '（有图片的话会比纯文本多很多）</td></tr>' +
      '<tr><th>输出 tokens</th><td>' + (usage.completion_tokens || '—') + '</td></tr>' +
      '<tr><th>模型回复</th><td>' + escapeHtml(said) + '</td></tr>' +
      '</table>';

    setStatus('请求成功（HTTP 200）', gotColor ? 'ok' : 'warn');
  }

  function renderFailure(status, body, elapsed, model) {
    var isImageIssue = /image|vision|multimodal|content.*type|unsupported/i.test(body);
    var isAuth = status === 401 || status === 403;
    var isSize = status === 413;

    var verdict, explain;

    if (isAuth) {
      verdict = '❌ API Key 无效';
      explain = 'Key 不对或被吊销了，和图片无关。';
    } else if (isSize) {
      verdict = '❌ 图片太大被拒';
      explain = '请求体超过服务端限制。试试换小一点的图。';
    } else if (isImageIssue) {
      verdict = '❌ 模型不支持图片输入';
      explain = '这就是根因。你这个模型（' + model + '）是纯文本模型。' +
        '换成 gpt-4o / qwen-vl-max / gemini-2.0-flash 才能传图。';
    } else {
      verdict = '❌ 请求失败（HTTP ' + status + '）';
      explain = '看下面的原始返回判断原因。';
    }

    $('resultDetail').innerHTML =
      '<div class="bad" style="margin-bottom:10px">' + verdict + '</div>' +
      '<div style="margin-bottom:10px;line-height:1.8">' + explain + '</div>' +
      '<table><tr><th>HTTP</th><td>' + status + '</td></tr>' +
      '<tr><th>耗时</th><td>' + elapsed + ' ms</td></tr>' +
      '<tr><th>模型</th><td>' + escapeHtml(model) + '</td></tr></table>' +
      '<div style="margin-top:10px;font-size:11px;color:#888">原始返回：</div>' +
      '<pre>' + escapeHtml(body.slice(0, 1500)) + '</pre>';

    setStatus('请求失败', 'bad');
  }

  function renderError(msg, model) {
    var isNet = /Failed to fetch|network|ERR_/i.test(msg);

    $('resultDetail').innerHTML =
      '<div class="bad" style="margin-bottom:10px">' +
      (isNet ? '❌ 网络连不上' : '❌ 请求异常') + '</div>' +
      '<div style="line-height:1.8">' +
      (isNet
        ? 'API 地址可能写错了，或者需要代理。<br>当前地址：<code>' +
          escapeHtml($('apiBase').value) + '</code>'
        : escapeHtml(msg)) +
      '</div>';

    setStatus('请求异常', 'bad');
  }

  function setStatus(text, cls) {
    var el = $('status');
    el.className = cls || '';
    el.textContent = text;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  init();
})();
