// 离线缓存：装到手机桌面后，没网也能打开（数据本身在 localStorage，与网络无关）
//
// 策略：全部走「网络优先，失败回落缓存」。
// 之前样式和脚本是「缓存优先」，结果改版后浏览器端永远拿旧 CSS/JS——
// 页面是新的、样式是几个月前的，比不缓存还糟。这个应用体积很小（百来 KB），
// 本地局域网基本都是毫秒级，网络优先没有性能代价。
const CACHE = 'planbook-v10';
const ASSETS = [
  './', './index.html', './style.css', './skin-card.css',
  './model.js', './store.js', './platform.js', './app.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // 只接管本站资源，外部请求（同步、更新检查）不要拦
  if (new URL(req.url).origin !== self.location.origin) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        // 只在成功时写缓存，404/500 不要污染
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => {
          if (hit) return hit;
          // 页面导航失败时兜底到首页缓存，静态资源就让它失败
          if (req.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        })
      )
  );
});
