/**
 * zip.js —— 极简 zip 打包（纯浏览器可用）
 *
 * 为什么自己写：
 *   浏览器里没有 Node 的 fs / zlib，第三方库又不想引。
 *   zip 的 STORED 模式（不压缩）实现很简单，几十行就够。
 *
 * 代价：不压缩，文件会比 zip 大一些。
 *   kit 一共 161KB，压缩后约 50KB，不压缩也就 160KB 左右。
 *   对下载体验影响可忽略，换来零依赖。
 */

(function () {
  'use strict';

  /* ==========================================================================
     CRC32（zip 格式要求）
     ========================================================================== */

  var crcTable = null;

  function makeCrcTable() {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  }

  function crc32(bytes) {
    if (!crcTable) crcTable = makeCrcTable();
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  /* ==========================================================================
     工具
     ========================================================================== */

  function encodeUtf8(str) {
    return new TextEncoder().encode(str);
  }

  function writeUint16(arr, offset, value) {
    arr[offset] = value & 0xFF;
    arr[offset + 1] = (value >>> 8) & 0xFF;
  }

  function writeUint32(arr, offset, value) {
    arr[offset] = value & 0xFF;
    arr[offset + 1] = (value >>> 8) & 0xFF;
    arr[offset + 2] = (value >>> 16) & 0xFF;
    arr[offset + 3] = (value >>> 24) & 0xFF;
  }

  /**
   * DOS 时间格式（zip 用）
   */
  function dosDateTime(date) {
    var d = date || new Date();
    var time = ((d.getHours() & 0x1F) << 11)
      | ((d.getMinutes() & 0x3F) << 5)
      | ((d.getSeconds() / 2) & 0x1F);
    var day = (((d.getFullYear() - 1980) & 0x7F) << 9)
      | (((d.getMonth() + 1) & 0x0F) << 5)
      | (d.getDate() & 0x1F);
    return { time: time, date: day };
  }

  /* ==========================================================================
     打包
     ========================================================================== */

  /**
   * 把文件列表打成 zip（STORED 模式，不压缩）
   *
   * @param {Array<{name: string, content: string|Uint8Array}>} files
   *        文件列表，name 是 zip 内的路径（用 / 分隔）
   * @returns {Blob} zip 文件
   */
  function createZip(files) {
    var entries = [];
    var offset = 0;
    var now = dosDateTime(new Date());
    var localParts = [];
    var centralParts = [];

    files.forEach(function (f) {
      var nameBytes = encodeUtf8(f.name);
      var dataBytes = (typeof f.content === 'string')
        ? encodeUtf8(f.content)
        : f.content;

      var crc = crc32(dataBytes);
      var size = dataBytes.length;

      // --- 本地文件头 (30 字节 + 文件名) ---
      var local = new Uint8Array(30 + nameBytes.length);
      writeUint32(local, 0, 0x04034b50);      // 签名
      writeUint16(local, 4, 20);              // 版本
      writeUint16(local, 6, 0x0800);          // 标志：UTF-8 文件名
      writeUint16(local, 8, 0);               // 压缩方法：0 = stored
      writeUint16(local, 10, now.time);
      writeUint16(local, 12, now.date);
      writeUint32(local, 14, crc);
      writeUint32(local, 18, size);           // 压缩后大小
      writeUint32(local, 22, size);           // 原始大小
      writeUint16(local, 26, nameBytes.length);
      writeUint16(local, 28, 0);              // extra 长度
      local.set(nameBytes, 30);

      localParts.push(local);
      localParts.push(dataBytes);

      // --- 中央目录项 (46 字节 + 文件名) ---
      var central = new Uint8Array(46 + nameBytes.length);
      writeUint32(central, 0, 0x02014b50);    // 签名
      writeUint16(central, 4, 20);            // 创建版本
      writeUint16(central, 6, 20);            // 解压所需版本
      writeUint16(central, 8, 0x0800);        // 标志：UTF-8
      writeUint16(central, 10, 0);            // 压缩方法
      writeUint16(central, 12, now.time);
      writeUint16(central, 14, now.date);
      writeUint32(central, 16, crc);
      writeUint32(central, 20, size);
      writeUint32(central, 24, size);
      writeUint16(central, 28, nameBytes.length);
      writeUint16(central, 30, 0);            // extra
      writeUint16(central, 32, 0);            // comment
      writeUint16(central, 34, 0);            // disk number
      writeUint16(central, 36, 0);            // internal attrs
      writeUint32(central, 38, 0);            // external attrs
      writeUint32(central, 42, offset);       // 本地头偏移
      central.set(nameBytes, 46);

      centralParts.push(central);

      entries.push({
        name: f.name,
        size: size,
        offset: offset
      });

      offset += local.length + dataBytes.length;
    });

    // --- 中央目录结束记录 (22 字节) ---
    var centralSize = centralParts.reduce(function (a, b) { return a + b.length; }, 0);
    var end = new Uint8Array(22);
    writeUint32(end, 0, 0x06054b50);
    writeUint16(end, 4, 0);                   // 当前磁盘
    writeUint16(end, 6, 0);                   // 中央目录起始磁盘
    writeUint16(end, 8, entries.length);      // 本磁盘条目数
    writeUint16(end, 10, entries.length);     // 总条目数
    writeUint32(end, 12, centralSize);
    writeUint32(end, 16, offset);             // 中央目录偏移
    writeUint16(end, 20, 0);                  // 注释长度

    return new Blob(localParts.concat(centralParts, [end]), { type: 'application/zip' });
  }

  /**
   * 打包并触发下载
   *
   * @param {Array} files 文件列表
   * @param {string} filename 下载的文件名
   */
  async function downloadZip(files, filename) {
    var blob = createZip(files);

    // 用 chrome.downloads 走浏览器下载，能记住上次目录
    if (typeof chrome !== 'undefined' && chrome.downloads) {
      var url = URL.createObjectURL(blob);
      try {
        await chrome.downloads.download({
          url: url,
          filename: filename,
          saveAs: true
        });
      } finally {
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      }
      return { size: blob.size, count: files.length };
    }

    // 兜底：用 a 标签（popup 环境通常走不到这）
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    return { size: blob.size, count: files.length };
  }

  /* ==========================================================================
     导出
     ========================================================================== */

  var api = {
    createZip: createZip,
    downloadZip: downloadZip,
    crc32: crc32
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.KitZip = api;
  }
})();
