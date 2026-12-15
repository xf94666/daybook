/* 端到端加密自测：node mobile/test/e2ee.test.js
 * 重点不是「自己加密能自己解开」，而是用 Node 的 crypto 独立解一遍，
 * 确认 AES-CTR 与 HMAC 派生和标准实现完全一致。
 */
'use strict';
const crypto = require('crypto');
const path = require('path');
const E2EE = require(path.join(__dirname, '..', 'e2ee.js'));

let pass = 0;
const fails = [];
function check(name, ok, extra) {
  if (ok) { pass++; return; }
  fails.push(name + (extra ? '  [' + extra + ']' : ''));
  console.log('  FAIL ' + name + (extra ? '  [' + extra + ']' : ''));
}

const CASES = [
  '',
  'abc',
  '每日计划 · 端到端加密',
  JSON.stringify({ v: 2, events: [{ id: 'e1', title: '写代码', updatedAt: 1 }] }),
  'x'.repeat(55),
  'x'.repeat(56),
  'x'.repeat(4096),
  'emoji 😀🎉 混排',
];

const key = E2EE.decodeKey(E2EE.encodeKey(E2EE.generateKey()));
check('密钥长度 32 字节', key.length === 32);

for (const text of CASES) {
  const blob = E2EE.seal(text, key);
  check('密文带版本前缀 ' + text.slice(0, 8), E2EE.isSealed(blob));
  check('往返一致 ' + text.slice(0, 8), E2EE.open(blob, key) === text);

  // 用 Node 独立解密：自己复现密钥派生，再走标准 AES-256-CTR
  const parts = blob.split('.');
  const iv = Buffer.from(parts[1], 'base64');
  const body = Buffer.from(parts[2], 'base64');
  const tag = body.subarray(0, 32);
  const cipher = body.subarray(32);
  const enc = crypto.createHmac('sha256', key).update('daily-plan/enc').digest();
  const mac = crypto.createHmac('sha256', key).update('daily-plan/mac').digest();
  const plain = Buffer.concat([
    crypto.createDecipheriv('aes-256-ctr', enc, iv).update(cipher),
  ]).toString('utf8');
  check('Node 标准库解得开 ' + text.slice(0, 8), plain === text);
  const wantTag = crypto.createHmac('sha256', mac).update(Buffer.concat([iv, cipher])).digest();
  check('HMAC 与标准库一致 ' + text.slice(0, 8), wantTag.equals(tag));
}

// 篡改与错钥匙
const blob = E2EE.seal('重要数据', key);
const parts = blob.split('.');
const body = Buffer.from(parts[2], 'base64');
body[body.length - 1] ^= 0x01;
const tampered = parts[0] + '.' + parts[1] + '.' + body.toString('base64');
check('篡改密文会被拒绝', (function () { try { E2EE.open(tampered, key); return false; } catch (e) { return true; } })());
check('错误的恢复码会被拒绝', (function () {
  try { E2EE.open(blob, E2EE.generateKey()); return false; } catch (e) { return true; }
})());
check('随机 IV 让同一明文产生不同密文', E2EE.seal('同样的内容', key) !== E2EE.seal('同样的内容', key));

// 恢复码
const text = E2EE.encodeKey(key);
check('恢复码带 DP1 前缀', text.indexOf('DP1-') === 0, text.slice(0, 12));
check('恢复码可还原', E2EE.decodeKey(text).join(',') === key.join(','));
check('恢复码容忍空格与小写', E2EE.decodeKey(' ' + text.toLowerCase().replace(/-/g, ' ') + ' ').join(',') === key.join(','));
check('恢复码错误长度返回 null', E2EE.decodeKey('DP1-ABCDE') === null);
check('指纹稳定', E2EE.fingerprint(key) === E2EE.fingerprint(E2EE.decodeKey(text)));

// 稍微大一点的数据看耗时
const big = JSON.stringify({ rows: Array.from({ length: 1200 }, (_, i) => ({ id: 'x' + i, t: '记录内容' + i })) });
const t0 = Date.now();
const bigBlob = E2EE.seal(big, key);
const t1 = Date.now();
check('100KB 级数据往返一致', E2EE.open(bigBlob, key) === big, Buffer.byteLength(big) + 'B');
console.log('  加密耗时 ' + (t1 - t0) + 'ms，明文 ' + (Buffer.byteLength(big) / 1024).toFixed(1) + 'KB');

console.log('\n' + (fails.length ? '失败 ' + fails.length + ' 项' : '全部通过') + '，共 ' + (pass + fails.length) + ' 项');
if (fails.length) process.exit(1);
