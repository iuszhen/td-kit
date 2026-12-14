/**
 * icons.js —— 图标渲染
 *
 * 统一从 kit 的 official-paths.json 取 path，不许自己画。
 *
 * 用法：
 *   <span data-icon="setting"></span>
 *   Icons.hydrate();                       // 扫描并填充所有 data-icon
 *   Icons.svg('download', 16);             // 返回 svg 字符串
 */

(function () {
  'use strict';

  var paths = null;
  var loadPromise = null;

  /**
   * 加载 kit 的图标数据
   */
  async function ensureLoaded() {
    if (paths) return paths;
    if (loadPromise) return loadPromise;

    loadPromise = (async function () {
      try {
        var res = await fetch(chrome.runtime.getURL('kit/03-components/icons/official-paths.json'));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var json = await res.json();
        paths = json.icons || {};
      } catch (e) {
        console.warn('[icons] 加载失败:', e.message);
        paths = {};
      }
      return paths;
    })();

    return loadPromise;
  }

  /**
   * 生成 svg 字符串
   *
   * @param {string} name 图标名
   * @param {number} size 尺寸，默认 20
   * @param {string} cls 额外 class
   */
  function svg(name, size, cls) {
    size = size || 20;
    var d = paths && paths[name];
    if (!d) {
      // 缺图标时返回占位，不画假的
      return '<svg class="ico ' + (cls || '') + '" width="' + size + '" height="' + size +
        '" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 3"/></svg>';
    }
    return '<svg class="ico ' + (cls || '') + '" width="' + size + '" height="' + size +
      '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  /**
   * 把所有 <span data-icon="xxx"> 填充成 svg
   *
   * 特性：
   *   - data-size 控制尺寸
   *   - 已填充过的不重复（有 data-filled）
   */
  function hydrate(root) {
    root = root || document;
    var nodes = root.querySelectorAll('[data-icon]:not([data-filled])');

    nodes.forEach(function (el) {
      var name = el.getAttribute('data-icon');
      var size = parseInt(el.getAttribute('data-size'), 10) || 20;
      el.innerHTML = svg(name, size, el.getAttribute('data-icon-class') || '');
      el.setAttribute('data-filled', '1');
      el.classList.add('icon-slot');
    });
  }

  /**
   * 单个元素直接设置图标
   */
  function set(el, name, size) {
    if (!el) return;
    el.innerHTML = svg(name, size || 20);
    el.classList.add('icon-slot');
  }

  /**
   * 检查某个图标是否存在（避免用了不存在的名字）
   */
  function has(name) {
    return !!(paths && paths[name]);
  }

  function list() {
    return paths ? Object.keys(paths) : [];
  }

  var api = {
    ensureLoaded: ensureLoaded,
    svg: svg,
    hydrate: hydrate,
    set: set,
    has: has,
    list: list
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.KitIcons = api;
  }
})();
