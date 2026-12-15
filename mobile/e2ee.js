/*! 每日计划 · 端到端加密
 *  手机把整份数据加密成密文再上传，服务器只存密文，看不到内容。
 *  算法：AES-256-CTR 加密 + HMAC-SHA256 认证（encrypt-then-MAC），
 *  等价于 AES-GCM 的安全强度，但纯 JS 实现，http 页面（非安全上下文）也能用。
 *  密钥不经过服务器：由本机随机生成，用「恢复码」在设备间手动传递。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sha256.js'));
  else root.PlanE2EE = factory(root.PlanSha256);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PlanSha256) {
  'use strict';

  if (!PlanSha256 || typeof PlanSha256.bytes !== 'function') throw new Error('端到端加密需要先加载 sha256.js');

  const VERSION = 'v1';
  const KEY_LEN = 32;

  /* ── AES 基础表 ── */

  function rotl8(x, n) { return ((x << n) | (x >>> (8 - n))) & 0xff; }

  const SBOX = new Uint8Array(256);
  const INV_SBOX = new Uint8Array(256);

  // 用 GF(2^8) 逆元 + 仿射变换现场生成 S 盒，避免手抄 256 个常量出错
  (function initSbox() {
    let p = 1, q = 1;
    do {
      p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      const x = q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4);
      SBOX[p] = (x ^ 0x63) & 0xff;
    } while (p !== 1);
    SBOX[0] = 0x63;
    for (let i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i;
  })();

  function xtime(b) { return ((b << 1) ^ ((b & 0x80) ? 0x1b : 0)) & 0xff; }

  /* ── AES-256 单块加密 ── */

  function expandKey(key) {
    const Nk = 8, Nr = 14;
    const rk = new Uint8Array(16 * (Nr + 1));
    rk.set(key);
    let rcon = 1;
    const t = new Uint8Array(4);
    for (let i = Nk; i < 4 * (Nr + 1); i++) {
      t[0] = rk[(i - 1) * 4];
      t[1] = rk[(i - 1) * 4 + 1];
      t[2] = rk[(i - 1) * 4 + 2];
      t[3] = rk[(i - 1) * 4 + 3];
      if (i % Nk === 0) {
        const t0 = t[0];
        t[0] = SBOX[t[1]] ^ rcon;
        t[1] = SBOX[t[2]];
        t[2] = SBOX[t[3]];
        t[3] = SBOX[t0];
        rcon = xtime(rcon);
      } else if (i % Nk === 4) {
        t[0] = SBOX[t[0]]; t[1] = SBOX[t[1]]; t[2] = SBOX[t[2]]; t[3] = SBOX[t[3]];
      }
      for (let j = 0; j < 4; j++) rk[i * 4 + j] = rk[(i - Nk) * 4 + j] ^ t[j];
    }
    return rk;
  }

  // 状态按列主序：s[4 * c + r]
  function shiftRows(s) {
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
  }

  function mixColumns(s) {
    for (let c = 0; c < 4; c++) {
      const i = c * 4;
      const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      const all = a0 ^ a1 ^ a2 ^ a3;
      s[i] = a0 ^ all ^ xtime(a0 ^ a1);
      s[i + 1] = a1 ^ all ^ xtime(a1 ^ a2);
      s[i + 2] = a2 ^ all ^ xtime(a2 ^ a3);
      s[i + 3] = a3 ^ all ^ xtime(a3 ^ a0);
    }
  }

  function encryptBlock(rk, inp, out) {
    const s = new Uint8Array(16);
    s.set(inp);
    for (let i = 0; i < 16; i++) s[i] ^= rk[i];
    for (let round = 1; round <= 14; round++) {
      for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      shiftRows(s);
      if (round !== 14) mixColumns(s);
      const off = round * 16;
      for (let i = 0; i < 16; i++) s[i] ^= rk[off + i];
    }
    out.set(s);
  }

  /** 128 位计数器递增（标准 AES-CTR），保证和 OpenSSL 等实现一致 */
  function incCounter(ctr) {
    for (let i = 15; i >= 0; i--) {
      ctr[i] = (ctr[i] + 1) & 255;
      if (ctr[i] !== 0) break;
    }
  }

  /** CTR 模式：整块 16 字节 IV 当初始计数器，每块递增 */
  function ctrXor(data, key, iv) {
    const rk = expandKey(key);
    const out = new Uint8Array(data.length);
    const ctr = new Uint8Array(16);
    ctr.set(iv);
    const ks = new Uint8Array(16);
    for (let off = 0; off < data.length; off += 16) {
      encryptBlock(rk, ctr, ks);
      const len = Math.min(16, data.length - off);
      for (let i = 0; i < len; i++) out[off + i] = data[off + i] ^ ks[i];
      incCounter(ctr);
    }
    return out;
  }

  /* ── 字节与文本 ── */

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str));
    return new Uint8Array(PlanSha256.utf8(str));
  }

  function utf8String(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }

  function hexToBytes(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  function concat(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  }

  function timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  /* ── HMAC-SHA256 ── */

  function hmac(key, msg) {
    const B = 64;
    let k = key.length > B ? hexToBytes(PlanSha256.bytes(key)) : key;
    const ipad = new Uint8Array(B + msg.length);
    const opad = new Uint8Array(B + 32);
    for (let i = 0; i < B; i++) {
      const b = i < k.length ? k[i] : 0;
      ipad[i] = b ^ 0x36;
      opad[i] = b ^ 0x5c;
    }
    ipad.set(msg, B);
    const inner = hexToBytes(PlanSha256.bytes(ipad));
    opad.set(inner, B);
    return hexToBytes(PlanSha256.bytes(opad));
  }

  /** 一把主密钥派生出加密钥与认证钥，两者不共用 */
  function deriveKeys(key) {
    return {
      enc: hmac(key, utf8Bytes('daily-plan/enc')),
      mac: hmac(key, utf8Bytes('daily-plan/mac')),
    };
  }

  /* ── Base64 / Base32 ── */

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function b64enc(u8) {
    let out = '';
    for (let i = 0; i < u8.length; i += 3) {
      const a = u8[i];
      const b = i + 1 < u8.length ? u8[i + 1] : 0;
      const c = i + 2 < u8.length ? u8[i + 2] : 0;
      const n = (a << 16) | (b << 8) | c;
      out += B64[(n >>> 18) & 63] + B64[(n >>> 12) & 63];
      out += i + 1 < u8.length ? B64[(n >>> 6) & 63] : '=';
      out += i + 2 < u8.length ? B64[n & 63] : '=';
    }
    return out;
  }

  function b64dec(str) {
    const clean = String(str).replace(/[^A-Za-z0-9+/]/g, '');
    const out = [];
    for (let i = 0; i < clean.length; i += 4) {
      const n = [0, 1, 2, 3].map((j) => {
        const ch = clean[i + j];
        return ch ? B64.indexOf(ch) : -1;
      });
      const v = ((n[0] < 0 ? 0 : n[0]) << 18) | ((n[1] < 0 ? 0 : n[1]) << 12) |
        ((n[2] < 0 ? 0 : n[2]) << 6) | (n[3] < 0 ? 0 : n[3]);
      out.push((v >>> 16) & 255);
      if (n[2] >= 0) out.push((v >>> 8) & 255);
      if (n[3] >= 0) out.push(v & 255);
    }
    return new Uint8Array(out);
  }

  // Crockford Base32：去掉 I L O U，避免和 1 0 混淆
  const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

  function b32enc(u8) {
    let out = '', bits = 0, value = 0;
    for (let i = 0; i < u8.length; i++) {
      value = (value << 8) | u8[i];
      bits += 8;
      while (bits >= 5) {
        out += B32[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
  }

  function b32dec(str) {
    const clean = String(str).toUpperCase().replace(/[^0-9A-Z]/g, '')
      .replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
    const out = [];
    let bits = 0, value = 0;
    for (let i = 0; i < clean.length; i++) {
      const idx = B32.indexOf(clean[i]);
      if (idx < 0) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
        value &= (1 << bits) - 1;
      }
    }
    return new Uint8Array(out);
  }

  /* ── 随机与密钥 ── */

  function randomBytes(n) {
    const out = new Uint8Array(n);
    const g = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (g && typeof g.getRandomValues === 'function') {
      g.getRandomValues(out);
      return out;
    }
    for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }

  function generateKey() { return randomBytes(KEY_LEN); }

  /** 恢复码：DP1-ABCDE-ABCDE-… 共 52 个有效字符，分组方便手抄 */
  function encodeKey(key) {
    const s = b32enc(key);
    const groups = [];
    for (let i = 0; i < s.length; i += 5) groups.push(s.slice(i, i + 5));
    return 'DP1-' + groups.join('-');
  }

  function decodeKey(text) {
    let s = String(text || '').trim();
    if (/^DP1/i.test(s.replace(/[^A-Za-z0-9]/g, ''))) s = s.replace(/[^A-Za-z0-9]/g, '').slice(3);
    const bytes = b32dec(s);
    return bytes.length === KEY_LEN ? bytes : null;
  }

  /** 密钥指纹：用来核对两台设备是不是同一把钥匙，不泄露密钥本身 */
  function fingerprint(key) {
    const hex = PlanSha256.bytes(key).slice(0, 16).toUpperCase();
    return hex.slice(0, 4) + '-' + hex.slice(4, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16);
  }

  /* ── 加密 / 解密 ── */

  function isSealed(text) {
    return /^v1\.[A-Za-z0-9+/]+=*\.[A-Za-z0-9+/=]*$/.test(String(text || '').slice(0, 4096));
  }

  /** 明文 → v1.<iv>.<tag+密文> */
  function seal(text, key) {
    if (!key || key.length !== KEY_LEN) throw new Error('密钥无效');
    const k = deriveKeys(key);
    const iv = randomBytes(16);
    const data = utf8Bytes(text);
    const cipher = ctrXor(data, k.enc, iv);
    const tag = hmac(k.mac, concat(iv, cipher));
    return VERSION + '.' + b64enc(iv) + '.' + b64enc(concat(tag, cipher));
  }

  function open(blob, key) {
    if (!key || key.length !== KEY_LEN) throw new Error('密钥无效');
    const parts = String(blob || '').split('.');
    if (parts.length !== 3 || parts[0] !== VERSION) throw new Error('不认识的加密格式');
    const iv = b64dec(parts[1]);
    const body = b64dec(parts[2]);
    if (iv.length !== 16 || body.length < 32) throw new Error('密文不完整');
    const tag = body.subarray(0, 32);
    const cipher = body.subarray(32);
    const k = deriveKeys(key);
    if (!timingSafeEqual(hmac(k.mac, concat(iv, cipher)), tag)) {
      throw new Error('恢复码不对，或者数据被改过');
    }
    return utf8String(ctrXor(cipher, k.enc, iv));
  }

  return {
    KEY_LEN: KEY_LEN,
    generateKey: generateKey,
    encodeKey: encodeKey,
    decodeKey: decodeKey,
    fingerprint: fingerprint,
    isSealed: isSealed,
    seal: seal,
    open: open,
    randomBytes: randomBytes,
  };
});
