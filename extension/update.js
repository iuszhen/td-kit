/**
 * update.js —— 版本检测
 *
 * 检查 GitHub 上有没有新版本。
 *
 * 设计考虑：
 *   1. 不能阻塞主流程 —— 异步查，失败静默
 *   2. 网络可能不通 —— 超时 5 秒，失败就当没更新
 *   3. 不频繁请求 —— 结果缓存 6 小时
 */

(function () {
  'use strict';

  var REPO = 'iuszhen/td-kit';
  var API = 'https://api.github.com/repos/' + REPO;
  var CACHE_KEY = 'updateCheck';
  var CACHE_TTL = 6 * 60 * 60 * 1000;   // 6 小时
  var TIMEOUT = 5000;

  /**
   * 比较版本号：a > b 返回 1，相等 0，小于 -1
   */
  function compareVersion(a, b) {
    var pa = String(a).replace(/^v/, '').split('.').map(Number);
    var pb = String(b).replace(/^v/, '').split('.').map(Number);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = pa[i] || 0;
      var y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }

  /**
   * 带超时的 fetch
   */
  async function fetchWithTimeout(url) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT);
    try {
      var res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'Accept': 'application/vnd.github+json' }
      });
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 查远端最新版本
   *
   * 优先用 tags（有版本号语义），拿不到就用 commits 的日期。
   *
   * @param {string} current 当前版本，如 '0.2.0'
   * @returns {Promise<{ok, latest, hasUpdate, url, checkedAt, error}>}
   */
  async function checkUpdate(current) {
    // 1. 看缓存
    try {
      var cached = await chrome.storage.local.get(CACHE_KEY);
      var c = cached[CACHE_KEY];
      if (c && Date.now() - c.checkedAt < CACHE_TTL) {
        return Object.assign({}, c, {
          hasUpdate: c.latest ? compareVersion(c.latest, current) > 0 : false,
          fromCache: true
        });
      }
    } catch (e) { /* 忽略 */ }

    // 2. 请求 tags
    var result = {
      ok: false,
      latest: null,
      hasUpdate: false,
      url: 'https://github.com/' + REPO,
      checkedAt: Date.now(),
      error: null
    };

    try {
      var res = await fetchWithTimeout(API + '/tags');

      if (res.status === 403) {
        result.error = 'GitHub API 限流（每小时 60 次），稍后再试';
      } else if (!res.ok) {
        result.error = 'HTTP ' + res.status;
      } else {
        var tags = await res.json();
        if (Array.isArray(tags) && tags.length) {
          // 只保留 semver 格式的 tag，取最大
          var versions = tags
            .map(function (t) { return t.name; })
            .filter(function (n) { return /^v?\d+\.\d+\.\d+$/.test(n); });

          if (versions.length) {
            versions.sort(function (a, b) { return compareVersion(b, a); });
            result.latest = versions[0].replace(/^v/, '');
            result.ok = true;
            result.hasUpdate = compareVersion(result.latest, current) > 0;
            result.url = 'https://github.com/' + REPO + '/releases/tag/' + versions[0];
          } else {
            result.ok = true;   // 有仓库但没打 tag
          }
        } else {
          result.ok = true;     // 仓库空
        }
      }
    } catch (e) {
      result.error = e.name === 'AbortError'
        ? '请求超时（网络不通或 GitHub 无法访问）'
        : (e.message || '网络错误');
    }

    // 3. 写缓存（失败也缓存，避免反复请求）
    try {
      var obj = {};
      obj[CACHE_KEY] = result;
      await chrome.storage.local.set(obj);
    } catch (e) { /* 忽略 */ }

    return result;
  }

  /**
   * 强制刷新（忽略缓存）
   */
  async function forceCheck(current) {
    try {
      await chrome.storage.local.remove(CACHE_KEY);
    } catch (e) { /* 忽略 */ }
    return checkUpdate(current);
  }

  var api = {
    checkUpdate: checkUpdate,
    forceCheck: forceCheck,
    compareVersion: compareVersion,
    REPO: REPO
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.KitUpdate = api;
  }
})();
