package com.planbook.local;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 极简外壳：把 index.html 从 assets 里通过 https://app.local 这个虚拟域名喂给 WebView。
 * 走 https 虚拟域名是为了让 localStorage 有稳定的 origin，数据才能长期留存。
 *
 * 启动健壮性：WebView 里放一层「正在加载」遮罩，页面 JS 调 PlanApp.ready() 才撤掉；
 * 超时或渲染进程被系统回收时，自动重建 WebView 并重新加载，避免停在白屏上没法操作。
 */
public class MainActivity extends Activity {

    private static final String HOST = "app.local";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int REQ_PICK = 1001;
    private static final int REQ_NOTIFY = 1002;
    private static final int REQ_CAM = 1003;
    private static final int REQ_OVERLAY = 1004;
    private static final int READY_TIMEOUT = 9000;
    private static final String PREF_BOOT = "planbook.boot";
    private static final String PREF_RENDER = "planbook.render";

    private WebView web;
    private LanSync lan;
    private Updater updater;
    private ValueCallback<Uri[]> fileCb;
    private PermissionRequest pendingCam; // 等系统相机授权弹窗时先存着
    private FrameLayout root;
    private LinearLayout mask;
    private TextView maskTip;
    private ProgressBar maskBar;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable timeoutTask = new Runnable() {
        public void run() {
            if (!pageReady) {
                count("timeouts");
                showMask("加载有点慢 · 点这里重新加载", true);
            }
        }
    };
    private boolean pageReady;
    private long launchedAt;
    /** 外部用 planbook:// 唤起来的路由，冷启动时留给页面 takeRoute() 取走 */
    private String pendingUri;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int bg = Color.parseColor("#F5F8FD");
        Window win = getWindow();
        win.setStatusBarColor(bg);
        win.setNavigationBarColor(bg);
        if (Build.VERSION.SDK_INT >= 23) {
            View dv = win.getDecorView();
            dv.setSystemUiVisibility(dv.getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(bg);
        setContentView(root);

        mask = new LinearLayout(this);
        mask.setOrientation(LinearLayout.VERTICAL);
        mask.setGravity(Gravity.CENTER);
        mask.setBackgroundColor(bg);
        maskBar = new ProgressBar(this);
        maskTip = new TextView(this);
        maskTip.setTextColor(Color.parseColor("#8296B3"));
        maskTip.setTextSize(13);
        mask.setPadding(0, 0, 0, 0);
        LinearLayout.LayoutParams tipLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        tipLp.topMargin = dp(10);
        mask.addView(maskBar);
        mask.addView(maskTip, tipLp);
        mask.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (pageReady) return;
                showMask("正在重新加载…", false);
                count("retries");
                load();
            }
        });

        buildWeb();
        // 进程被杀后系统恢复 Activity 时也是全新 WebView，所以这里始终重新加载（数据在 localStorage 里不会丢）
        captureRoute(getIntent());
        load();
    }

    /** 兼容渲染开关（关掉 WebView 硬件加速），存在自己的偏好里 */
    boolean softRender() {
        return getSharedPreferences(PREF_RENDER, MODE_PRIVATE).getBoolean("soft", false);
    }

    /** 换掉整个 WebView 重量：改渲染方式之后必须重建才生效 */
    void rebuildWeb() {
        root.removeAllViews();
        try { if (web != null) web.destroy(); } catch (Exception ignored) {}
        web = null;
        buildWeb();
        pageReady = false;
        showMask("正在重建页面…", false);
        load();
    }

    /** 建一个 WebView 并挂到容器里（渲染进程被回收时会重建） */
    private void buildWeb() {
        if (lan != null) lan.stop();
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#F5F8FD"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // 兼容渲染：某些机型 GPU 合成有毛病（字不显示、色块缺失），关掉硬件加速能恢复
        if (softRender()) {
            try { web.setLayerType(View.LAYER_TYPE_SOFTWARE, null); } catch (Exception ignored) {}
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        // 页面从 https://app.local 加载，可选的云同步服务器一般是局域网 http 地址；
        // 不开这个开关，WebView 会把 fetch 当成混合内容直接拦掉。
        try { s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); } catch (Throwable ignored) {}
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        // 页面只有浅色一套配色：别让系统深色模式把颜色算法反转，否则底色/文字会发灰
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                s.setAlgorithmicDarkeningAllowed(false);
            } else if (Build.VERSION.SDK_INT >= 29) {
                // 老版本没有公开常量，走反射关掉（2 = FORCE_DARK_OFF）
                try {
                    web.getClass().getMethod("setForceDark", int.class).invoke(web, 2);
                } catch (Throwable ignored2) {}
            }
        } catch (Throwable ignored) {}

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null || !HOST.equals(u.getHost())) return null;
                String p = u.getPath();
                if (p == null || p.length() == 0 || "/".equals(p)) p = "/index.html";
                if (p.startsWith("/")) p = p.substring(1);
                // 本地壳不需要 Service Worker，直接给空文件让注册失败即可
                if ("sw.js".equals(p)) return empty();
                try {
                    InputStream in = getAssets().open(p);
                    WebResourceResponse res = new WebResourceResponse(mime(p), "utf-8", in);
                    // 资源都在 APK 里，禁用缓存以免升级后仍拿到旧样式
                    Map<String, String> hd = new HashMap<>();
                    hd.put("Cache-Control", "no-cache, no-store, must-revalidate");
                    res.setResponseHeaders(hd);
                    return res;
                } catch (IOException e) {
                    return empty();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null) return false;
                if (HOST.equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // 渲染进程被系统回收（常见于开机内存紧张、后台被清理）：重建 WebView 重新加载
                count("crashes");
                root.removeAllViews();
                try {
                    view.destroy();
                } catch (Exception ignored) {
                }
                buildWeb();
                showMask("正在恢复…", false);
                load();
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try {
                    Intent it = new Intent(Intent.ACTION_GET_CONTENT);
                    it.addCategory(Intent.CATEGORY_OPENABLE);
                    String[] acc = params != null ? params.getAcceptTypes() : null;
                    String type = "*/*";
                    if (acc != null && acc.length > 0 && acc[0] != null && acc[0].trim().length() > 0 && !"*/*".equals(acc[0])) {
                        type = acc[0].split(",")[0].trim();
                    }
                    it.setType(type);
                    if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        it.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    startActivityForResult(Intent.createChooser(it, "选择文件"), REQ_PICK);
                    return true;
                } catch (Exception e) {
                    fileCb = null;
                    Toast.makeText(MainActivity.this, "没有可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            /** 页面要开相机（扫码）：有权限就直接放行，没有就先弹系统授权 */
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        boolean video = false;
                        String[] res = request.getResources();
                        if (res != null) {
                            for (String r : res) {
                                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
                            }
                        }
                        if (!video) { request.deny(); return; }
                        if (checkSelfPermission("android.permission.CAMERA")
                                == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                            return;
                        }
                        pendingCam = request;
                        requestPermissions(new String[]{"android.permission.CAMERA"}, REQ_CAM);
                    }
                });
            }
        });

        lan = new LanSync(this, web);
        updater = new Updater(this, web);
        web.addJavascriptInterface(new Bridge(this, updater), "PlanApp");
        // WebView 必须在遮罩下面，遮罩覆盖在最上层
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.removeView(mask);
        root.addView(mask, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void load() {
        pageReady = false;
        launchedAt = SystemClock.uptimeMillis();
        ui.removeCallbacks(timeoutTask);
        ui.postDelayed(timeoutTask, READY_TIMEOUT);
        try {
            web.loadUrl(START);
        } catch (Exception e) {
            showMask("加载失败 · 点这里重试", true);
        }
    }

    /** 记下外部链接带来的路由；冷启动由页面 takeRoute() 取走 */
    private void captureRoute(Intent it) {
        if (it == null) return;
        Uri data = it.getData();
        if (data == null) return;
        if (!"planbook".equals(data.getScheme())) return;
        pendingUri = data.toString();
        try { it.setData(null); } catch (Exception ignored) {}
    }

    /** 页面已经跑起来时，直接把路由推给它；没跑起来就留着等 takeRoute() */
    private void flushRoute() {
        if (pendingUri == null || web == null) return;
        final String u = pendingUri;
        pendingUri = null;
        try {
            web.evaluateJavascript("window.__route && window.__route('" + u.replace("'", "%27") + "')", null);
        } catch (Exception ignored) {}
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureRoute(intent);
        flushRoute();
    }

    /** 页面脚本跑通后由 JS 调 PlanApp.ready() 撤掉遮罩 */
    void onPageReady() {
        if (pageReady) return;
        pageReady = true;
        ui.removeCallbacks(timeoutTask);
        long ms = SystemClock.uptimeMillis() - launchedAt;
        SharedPreferences sp = getSharedPreferences(PREF_BOOT, MODE_PRIVATE);
        // 换版本就把「重建/超时」计数归零，面板上的数字只反映当前这版的表现
        String ver = "";
        try {
            ver = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ignored) {}
        if (ver != null && ver.length() > 0 && !ver.equals(sp.getString("ver", ""))) {
            sp.edit().putInt("crashes", 0).putInt("timeouts", 0).putInt("retries", 0).putString("ver", ver).apply();
        }
        String at = new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(new Date());
        // 最近 6 次启动耗时留档，诊断页看趋势用；格式 "ms@时间;ms@时间"
        String[] old = sp.getString("history", "").split(";");
        StringBuilder sb = new StringBuilder();
        int start = Math.max(0, old.length - 5);
        for (int i = start; i < old.length; i++) {
            if (old[i] != null && old[i].length() > 0) sb.append(old[i]).append(';');
        }
        sb.append(ms).append('@').append(at);
        sp.edit().putLong("lastMs", ms)
                .putString("lastAt", at)
                .putString("history", sb.toString())
                .apply();
        mask.setVisibility(View.GONE);
        logBoot("页面就绪 " + ms + " ms");
    }

    private void showMask(String text, boolean clickable) {
        maskTip.setText(text);
        maskBar.setVisibility(clickable ? View.INVISIBLE : View.VISIBLE);
        mask.setClickable(clickable);
        mask.setVisibility(View.VISIBLE);
    }

    private void count(String key) {
        SharedPreferences sp = getSharedPreferences(PREF_BOOT, MODE_PRIVATE);
        sp.edit().putInt(key, sp.getInt(key, 0) + 1).apply();
    }

    private void logBoot(String msg) {
        try {
            web.evaluateJavascript("window.__log && window.__log('boot','" + msg + "')", null);
        } catch (Exception ignored) {
        }
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    /** 暴露给页面的接口：PlanApp.version() / check() / update(url) / saveBackup(name, json) / setReminders(json) */
    public static class Bridge {
        private final Activity act;
        private final Updater up;

        Bridge(Activity a, Updater u) {
            act = a;
            up = u;
        }

        @JavascriptInterface
        public String version() {
            return up.currentName();
        }

        /** 页面初始化完成，撤掉「正在加载」遮罩 */
        @JavascriptInterface
        public void ready() {
            if (act instanceof MainActivity) {
                final MainActivity m = (MainActivity) act;
                m.runOnUiThread(new Runnable() {
                    public void run() {
                        m.onPageReady();
                    }
                });
            }
        }

        /** 启动统计，给诊断面板看：上次就绪耗时、超时/重试/渲染进程重建次数 */
        @JavascriptInterface
        public String bootInfo() {
            if (!(act instanceof MainActivity)) return "{}";
            SharedPreferences sp = act.getSharedPreferences(PREF_BOOT, MODE_PRIVATE);
            StringBuilder sb = new StringBuilder("{");
            sb.append("\"readyMs\":").append(sp.getLong("lastMs", 0)).append(',');
            sb.append("\"timeouts\":").append(sp.getInt("timeouts", 0)).append(',');
            sb.append("\"retries\":").append(sp.getInt("retries", 0)).append(',');
            sb.append("\"crashes\":").append(sp.getInt("crashes", 0)).append(',');
            sb.append("\"lastAt\":\"").append(sp.getString("lastAt", "")).append("\",");
            sb.append("\"history\":\"").append(sp.getString("history", "")).append("\"");
            sb.append("}");
            return sb.toString();
        }

        @JavascriptInterface
        public void check() {
            up.check();
        }

        @JavascriptInterface
        public void update(final String url, final String tag) {
            if (url == null || url.length() == 0) return;
            final String relPage = "https://github.com/xf94666/daybook/releases/latest";
            String[] items = new String[]{
                    "打开发布页（看这版说明和安装包）",
                    "App 内下载并安装",
                    "复制最新版下载页链接"
            };
            try {
                new android.app.AlertDialog.Builder(act)
                        .setTitle("选择下载方式")
                        .setItems(items, new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int which) {
                                if (which == 0) openInBrowser(relPage);
                                else if (which == 1) {
                                    // Android 13 起通知要单独授权：不给就一直「没反应」，所以下载前先要
                                    try { ((MainActivity) act).askNotify(); } catch (Exception ignored) {}
                                    up.download(url, tag);
                                } else {
                                    // 复制的是「latest」页面而不是这一版的附件地址，别人拿到永远是最新的
                                    copyLink(relPage);
                                }
                            }
                        })
                        .setNegativeButton("取消", null)
                        .show();
                uiLog("打开下载方式选择");
            } catch (Exception e) {
                up.download(url, tag);
            }
        }

        /** 已经下好的包在哪、能不能直接装 */
        @JavascriptInterface
        public String updLocal() {
            try {
                return up.localInfo();
            } catch (Exception e) {
                return "{\"has\":false}";
            }
        }

        /** 不重新下载，直接安装已下载的安装包 */
        @JavascriptInterface
        public void updInstall() {
            uiLog("安装已下载的更新包");
            try {
                up.installLocal();
            } catch (Exception ignored) {
            }
        }

        /** 环境检测：系统、WebView、内存、存储一起打包给设置页看 */
        @JavascriptInterface
        public String envInfo() {
            JSONObject o = new JSONObject();
            try {
                o.put("ok", true);
                o.put("model", nz(Build.MODEL));
                o.put("brand", nz(Build.MANUFACTURER));
                o.put("sdk", Build.VERSION.SDK_INT);
                o.put("release", nz(Build.VERSION.RELEASE));
                String wvName = "", wvVer = "";
                try {
                    if (Build.VERSION.SDK_INT >= 26) {
                        android.content.pm.PackageInfo pi = WebView.getCurrentWebViewPackage();
                        if (pi != null) { wvName = nz(pi.packageName); wvVer = nz(pi.versionName); }
                    }
                } catch (Exception ignored) {}
                o.put("wvName", wvName);
                o.put("wvVer", wvVer);
                try {
                    android.app.ActivityManager am = (android.app.ActivityManager) act.getSystemService(Activity.ACTIVITY_SERVICE);
                    android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    o.put("memTotal", mi.totalMem / 1048576L);
                    o.put("memAvail", mi.availMem / 1048576L);
                    o.put("lowMem", mi.lowMemory);
                } catch (Exception ignored) {}
                try {
                    android.os.StatFs sf = new android.os.StatFs(act.getFilesDir().getAbsolutePath());
                    o.put("storFree", sf.getAvailableBytes() / 1048576L);
                    o.put("storTotal", sf.getTotalBytes() / 1048576L);
                } catch (Exception ignored) {}
                o.put("cacheSize", sizeOf(act.getCacheDir()));
                long ext = act.getExternalFilesDir(null) == null ? 0 : sizeOf(act.getExternalFilesDir(null));
                o.put("dataSize", sizeOf(act.getFilesDir()) + ext);
                long apk = 0;
                try {
                    apk = new File(act.getPackageManager().getApplicationInfo(act.getPackageName(), 0).sourceDir).length();
                } catch (Exception ignored) {}
                o.put("apkSize", apk);
                try {
                    android.util.DisplayMetrics dm = act.getResources().getDisplayMetrics();
                    o.put("dpr", (double) dm.density);
                    o.put("w", Math.round(dm.widthPixels / dm.density));
                    o.put("h", Math.round(dm.heightPixels / dm.density));
                } catch (Exception ignored) {}
                SharedPreferences sp = act.getSharedPreferences(PREF_BOOT, MODE_PRIVATE);
                o.put("crashes", sp.getInt("crashes", 0));
                o.put("timeouts", sp.getInt("timeouts", 0));
                o.put("bootMs", sp.getLong("lastMs", 0));
                WebView wv = wv();
                if (wv != null) {
                    try { o.put("hw", wv.isHardwareAccelerated()); } catch (Exception ignored) {}
                    try { o.put("ua", nz(wv.getSettings().getUserAgentString())); } catch (Exception ignored) {}
                }
            } catch (Exception e) {
                try { o.put("ok", false); } catch (Exception ignored) {}
            }
            return o.toString();
        }

        /** 清缓存：浏览器缓存 + 缓存目录，返回腾出来多少字节 */
        @JavascriptInterface
        public String clearCache() {
            long freed = 0;
            WebView wv = wv();
            try { if (wv != null) { wv.clearCache(true); wv.clearFormData(); } } catch (Exception ignored) {}
            try { freed += wipe(act.getCacheDir()); } catch (Exception ignored) {}
            try { if (wv != null) wv.clearHistory(); } catch (Exception ignored) {}
            uiLog("清理缓存，释放 " + freed + " 字节");
            return "{\"freed\":" + freed + "}";
        }

        /** 页面重开：显示不全或卡住时能当场重来一遍 */
        @JavascriptInterface
        public void reloadPage() {
            final WebView wv = wv();
            if (wv == null) return;
            act.runOnUiThread(new Runnable() {
                public void run() { try { wv.reload(); } catch (Exception ignored) {} }
            });
        }

        /** 兼容渲染：关掉 WebView 硬件加速（字不显示、花屏时的最后一招） */
        @JavascriptInterface
        public boolean softRender() {
            return (act instanceof MainActivity) && ((MainActivity) act).softRender();
        }

        /** 切兼容渲染会重建 WebView，页面会重开一遍 */
        @JavascriptInterface
        public void setSoftRender(final boolean on) {
            final MainActivity m = (act instanceof MainActivity) ? (MainActivity) act : null;
            if (m == null) return;
            m.getSharedPreferences(PREF_RENDER, MODE_PRIVATE).edit().putBoolean("soft", on).apply();
            m.runOnUiThread(new Runnable() {
                public void run() {
                    try { m.rebuildWeb(); } catch (Exception ignored) {}
                }
            });
        }

        /** 设备名：同步时对方看到的名字，设置里可以改 */
        @JavascriptInterface
        public String deviceName() {
            return LanSync.nameOf(act);
        }

        @JavascriptInterface
        public void setDeviceName(String n) {
            LanSync.saveName(act, n);
        }

        /** 已安装应用清单：行为链里选「打开某个应用」用，包名 + 名字 */
        @JavascriptInterface
        public String appList() {
            try {
                android.content.pm.PackageManager pm = act.getPackageManager();
                Intent main = new Intent(Intent.ACTION_MAIN, null);
                main.addCategory(Intent.CATEGORY_LAUNCHER);
                java.util.List<android.content.pm.ResolveInfo> ris = pm.queryIntentActivities(main, 0);
                String self = act.getPackageName();
                org.json.JSONArray arr = new org.json.JSONArray();
                java.util.HashSet<String> seen = new java.util.HashSet<String>();
                for (android.content.pm.ResolveInfo ri : ris) {
                    if (ri == null || ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (pkg == null || pkg.equals(self) || !seen.add(pkg)) continue;
                    org.json.JSONObject o = new org.json.JSONObject();
                    o.put("p", pkg);
                    try { o.put("n", String.valueOf(ri.loadLabel(pm))); } catch (Throwable t) { o.put("n", pkg); }
                    arr.put(o);
                    if (arr.length() > 400) break;
                }
                return arr.toString();
            } catch (Throwable t) {
                return "[]";
            }
        }

        /** 打开当前 WebView 内核的更新页：应用市场 → 应用信息页 → 网页，逐级兜底 */
        @JavascriptInterface
        public boolean openWebViewUpdate() {
            String pkg = "com.google.android.webview";
            try {
                if (Build.VERSION.SDK_INT >= 26) {
                    android.content.pm.PackageInfo pi = WebView.getCurrentWebViewPackage();
                    if (pi != null && pi.packageName != null) pkg = pi.packageName;
                }
            } catch (Throwable ignored) {}
            // 1. 应用市场（小米/华为/OPPO 商店都吃 market:// 这条）
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
                return true;
            } catch (Throwable ignored) {}
            // 2. 系统里的应用信息页（多数机型这里带「更新」按钮）
            try {
                Intent i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + pkg));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
                return true;
            } catch (Throwable ignored) {}
            // 3. 最后退回网页
            try {
                Intent i = new Intent(Intent.ACTION_VIEW,
                        Uri.parse("https://play.google.com/store/apps/details?id=" + pkg));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
                return true;
            } catch (Throwable ignored) {}
            return false;
        }

        /** 打开系统更新页；老 ROM 没有这个入口就退到「设备信息」 */
        @JavascriptInterface
        public boolean openSystemUpdate() {
            String[] acts = { "android.settings.SYSTEM_UPDATE_SETTINGS", "android.settings.DEVICE_INFO_SETTINGS" };
            for (String a : acts) {
                try {
                    Intent i = new Intent(a);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                    return true;
                } catch (Throwable ignored) {}
            }
            try {
                Intent i = new Intent(android.provider.Settings.ACTION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
                return true;
            } catch (Throwable ignored) {}
            return false;
        }

        /** 冷启动时取走外部路由（planbook://...），取一次就清掉 */
        @JavascriptInterface
        public String takeRoute() {
            if (!(act instanceof MainActivity)) return "";
            MainActivity m = (MainActivity) act;
            String u = m.pendingUri;
            m.pendingUri = null;
            return u == null ? "" : u;
        }

        /** 计时进行中：发一条带秒表的前台通知，点按回到计时页 */
        @JavascriptInterface
        public void noticeStart(String json) {
            TimerNotice.start(act, json);
        }

        @JavascriptInterface
        public void noticeStop() {
            TimerNotice.stop(act);
        }

        @JavascriptInterface
        public boolean noticeAllowed() {
            try {
                android.app.NotificationManager nm = (android.app.NotificationManager)
                        act.getSystemService(android.content.Context.NOTIFICATION_SERVICE);
                return nm != null && nm.areNotificationsEnabled();
            } catch (Throwable t) { return false; }
        }

        /** 悬浮窗权限有没有 */
        @JavascriptInterface
        public boolean floatCan() {
            try {
                return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(act);
            } catch (Throwable t) { return false; }
        }

        /** 跳到系统「显示在其他应用上层」授权页 */
        @JavascriptInterface
        public void floatAsk() {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + act.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivityForResult(i, REQ_OVERLAY);
            } catch (Throwable t) {
                try {
                    Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivityForResult(i, REQ_OVERLAY);
                } catch (Throwable ignored) {}
            }
        }

        @JavascriptInterface
        public void floatShow(String json) {
            FloatTimer.show(act, json);
        }

        @JavascriptInterface
        public void floatHide() {
            FloatTimer.hide(act);
        }

        @JavascriptInterface
        public boolean floatActive() {
            return FloatTimer.isRunning();
        }

        private WebView wv() {
            return (act instanceof MainActivity) ? ((MainActivity) act).web : null;
        }

        private static String nz(String s) {
            return s == null ? "" : s.replace('"', ' ').replace('\\', ' ');
        }

        private static long sizeOf(File f) {
            if (f == null || !f.exists()) return 0;
            if (f.isFile()) return f.length();
            File[] kids = f.listFiles();
            if (kids == null) return 0;
            long sum = 0;
            for (File k : kids) sum += sizeOf(k);
            return sum;
        }

        private static long wipe(File dir) {
            if (dir == null || !dir.isDirectory()) return 0;
            long sum = 0;
            File[] kids = dir.listFiles();
            if (kids == null) return 0;
            for (File k : kids) {
                sum += sizeOf(k);
                del(k);
            }
            return sum;
        }

        private static void del(File f) {
            if (f == null || !f.exists()) return;
            File[] kids = f.isDirectory() ? f.listFiles() : null;
            if (kids != null) for (File k : kids) del(k);
            try { f.delete(); } catch (Exception ignored) {}
        }

        /** 默认路径：不弹选择框，直接在 App 内下载并拉起安装器 */
        @JavascriptInterface
        public void updateNow(final String url, final String tag) {
            if (url == null || url.length() == 0) return;
            try { ((MainActivity) act).askNotify(); } catch (Exception ignored) {}
            uiLog("直接 App 内下载");
            try {
                up.download(url, tag);
            } catch (Exception e) {
                update(url, tag);
            }
        }

        /** 交给系统选择器：浏览器、下载工具都能选，绕开厂商下载管理器 */
        private void openInBrowser(String url) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(Intent.createChooser(i, "选择浏览器或下载工具"));
                uiLog("用浏览器下载");
            } catch (Exception e) {
                copyLink(url);
            }
        }

        /** 反馈用：机型 + 系统版本，一行字符串 */
        @JavascriptInterface
        public String device() {
            try {
                return (Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE
                        + " · SDK " + Build.VERSION.SDK_INT).replace("  ", " ");
            } catch (Exception e) {
                return "未知设备";
            }
        }

        @JavascriptInterface
        public void copy(String text, String tip) {
            if (text == null) return;
            try {
                android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) act.getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("反馈内容", text));
                if (tip != null && tip.length() > 0) {
                    Toast.makeText(act, tip, Toast.LENGTH_LONG).show();
                }
            } catch (Exception ignored) {
            }
        }

        /** 外部链接交给系统浏览器（GitHub 提交页需要登录，自己的 Cookie 才有用） */
        @JavascriptInterface
        public void openExternal(String url) {
            if (url == null || url.length() == 0) return;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
            } catch (Exception ignored) {
            }
        }

        private void copyLink(String url) {
            try {
                android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) act.getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("下载链接", url));
                Toast.makeText(act, "链接已复制，粘贴到任意浏览器即可下载", Toast.LENGTH_LONG).show();
                uiLog("复制下载链接");
            } catch (Exception ignored) {
            }
        }

        private void uiLog(String msg) {
            try {
                ((MainActivity) act).web.evaluateJavascript(
                        "window.__log && window.__log('update','" + msg + "')", null);
            } catch (Exception ignored) {
            }
        }

        /** 倒计时提醒：传 [{id,due,title}] 进来，按截止日排系统闹钟 */
        @JavascriptInterface
        public void setReminders(String json) {
            try {
                Reminders.schedule(act, json);
            } catch (Exception ignored) {
            }
        }

        /** 有没有通知权限（Android 13 起需要单独授权） */
        @JavascriptInterface
        public boolean canNotify() {
            if (Build.VERSION.SDK_INT < 33) return true;
            return act.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void askNotify() {
            if (act instanceof MainActivity) ((MainActivity) act).askNotify();
        }

        /** 日志文件：直接 append 到私有目录，不走 localStorage 的整块重写；满 1 MB 滚动成 .1 */
        private java.io.File logFile() { return new java.io.File(act.getFilesDir(), "planbook.log"); }

        private java.io.File logBak() { return new java.io.File(act.getFilesDir(), "planbook.log.1"); }

        @JavascriptInterface
        public void logAppend(String line) {
            if (line == null || line.length() == 0) return;
            try {
                java.io.File f = logFile();
                if (f.length() > 1024 * 1024) {
                    java.io.File bak = logBak();
                    if (bak.exists()) bak.delete();
                    f.renameTo(bak);
                }
                java.io.OutputStream os = new java.io.FileOutputStream(f, true);
                try {
                    os.write((line + "\n").getBytes("UTF-8"));
                } finally {
                    os.close();
                }
            } catch (Throwable ignored) {
            }
        }

        @JavascriptInterface
        public String logFileInfo() {
            try {
                long total = logFile().length() + logBak().length();
                String s = total >= 1048576 ? String.format("%.1f MB", total / 1048576.0)
                        : total >= 1024 ? (total / 1024) + " KB" : total + " B";
                return s + " · 满 1 MB 自动留一份旧的";
            } catch (Throwable t) {
                return "";
            }
        }

        /** 读回两份文件按时间顺序拼起来，用于「导出日志」（能拿到远超面板上限的条数） */
        @JavascriptInterface
        public String logReadAll() {
            try {
                StringBuilder sb = new StringBuilder();
                for (java.io.File f : new java.io.File[]{logBak(), logFile()}) {
                    if (!f.exists()) continue;
                    java.io.BufferedReader r = new java.io.BufferedReader(
                            new java.io.InputStreamReader(new java.io.FileInputStream(f), "UTF-8"));
                    try {
                        String s;
                        while ((s = r.readLine()) != null) sb.append(s).append('\n');
                    } finally {
                        r.close();
                    }
                }
                return sb.toString();
            } catch (Throwable t) {
                return "";
            }
        }

        /** 导出备份：写进系统「下载」目录，返回给页面显示的路径；失败返回空串 */
        @JavascriptInterface
        public String saveBackup(String name, String content) {
            try {
                String mime = name.endsWith(".txt") ? "text/plain" : "application/json";
                byte[] data = content.getBytes("UTF-8");
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                    cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = act.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return "";
                    OutputStream os = act.getContentResolver().openOutputStream(uri);
                    if (os == null) return "";
                    os.write(data);
                    os.close();
                    return "下载/" + name;
                }
                File dir = act.getExternalFilesDir(null);
                File f = new File(dir, name);
                FileOutputStream fos = new FileOutputStream(f);
                fos.write(data);
                fos.close();
                return f.getAbsolutePath();
            } catch (Exception e) {
                return "";
            }
        }

        /** 备份打包成 zip：里面只放一个 json，条数多时体积比纯文本小得多 */
        @JavascriptInterface
        public String saveBackupZip(String zipName, String innerName, String content) {
            try {
                byte[] data = content.getBytes("UTF-8");
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                java.util.zip.ZipOutputStream zos = new java.util.zip.ZipOutputStream(bos);
                zos.putNextEntry(new java.util.zip.ZipEntry(innerName));
                zos.write(data);
                zos.closeEntry();
                zos.finish();
                zos.close();
                byte[] zip = bos.toByteArray();
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, zipName);
                    cv.put(MediaStore.Downloads.MIME_TYPE, "application/zip");
                    cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = act.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return "";
                    OutputStream os = act.getContentResolver().openOutputStream(uri);
                    if (os == null) return "";
                    os.write(zip);
                    os.close();
                    return "下载/" + zipName;
                }
                File dir = act.getExternalFilesDir(null);
                File f = new File(dir, zipName);
                FileOutputStream fos = new FileOutputStream(f);
                fos.write(zip);
                fos.close();
                return f.getAbsolutePath();
            } catch (Exception e) {
                return "";
            }
        }

        /** 导入 zip：页面把文件转成 base64，这里解出第一个文件的内容 */        @JavascriptInterface
        public String unzipText(String b64) {
            try {
                byte[] raw = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                if (raw == null || raw.length == 0 || raw.length > 40 * 1024 * 1024) return "";
                java.util.zip.ZipInputStream zis = new java.util.zip.ZipInputStream(
                        new java.io.ByteArrayInputStream(raw));
                java.util.zip.ZipEntry e = zis.getNextEntry();
                while (e != null && e.isDirectory()) e = zis.getNextEntry();
                if (e == null) return "";
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = zis.read(buf)) > 0) bos.write(buf, 0, n);
                zis.close();
                return new String(bos.toByteArray(), "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        // ── 应用内部归档（files/archive）：数据管理页的「本地内部」与自动备份 ──
        private File archDir() {
            File d = new File(act.getFilesDir(), "archive");
            if (!d.exists()) d.mkdirs();
            return d;
        }

        /** 归档文件名只允许字母数字与 ._-，防止越出目录 */
        private File archFile(String name) {
            if (name == null) return null;
            String n = name.trim();
            if (n.isEmpty() || n.length() > 120) return null;
            if (!n.matches("[A-Za-z0-9._\\-]+")) return null;
            if (n.contains("..")) return null;
            return new File(archDir(), n);
        }

        @JavascriptInterface
        public String archDirPath() { return archDir().getAbsolutePath(); }

        @JavascriptInterface
        public boolean archWrite(String name, String content) {
            try {
                File f = archFile(name);
                if (f == null) return false;
                FileOutputStream fos = new FileOutputStream(f);
                fos.write((content == null ? "" : content).getBytes("UTF-8"));
                fos.close();
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String archList() {
            org.json.JSONArray arr = new org.json.JSONArray();
            try {
                File[] fs = archDir().listFiles();
                if (fs != null) {
                    for (File f : fs) {
                        if (!f.isFile()) continue;
                        JSONObject o = new JSONObject();
                        o.put("name", f.getName());
                        o.put("size", f.length());
                        o.put("mtime", f.lastModified());
                        arr.put(o);
                    }
                }
            } catch (Exception e) {
                // 返回空数组
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String archRead(String name) {
            try {
                File f = archFile(name);
                if (f == null || !f.exists()) return "";
                java.io.FileInputStream fis = new java.io.FileInputStream(f);
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
                fis.close();
                return new String(bos.toByteArray(), "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean archDelete(String name) {
            try {
                File f = archFile(name);
                return f != null && f.exists() && f.delete();
            } catch (Exception e) {
                return false;
            }
        }

        // ── 局域网同步（页面侧 API）──
        @JavascriptInterface
        public void lanSetSnapshot(String json) {
            if (act instanceof MainActivity) ((MainActivity) act).lanSetSnapshot(json);
        }

        @JavascriptInterface
        public String lanStart(String code) {
            if (!(act instanceof MainActivity)) return "";
            return ((MainActivity) act).lanStart(code);
        }

        @JavascriptInterface
        public void lanStop() {
            if (act instanceof MainActivity) ((MainActivity) act).lanStop();
        }

        @JavascriptInterface
        public void lanScan() {
            if (act instanceof MainActivity) ((MainActivity) act).lanScan();
        }

        @JavascriptInterface
        public String lanDevices() {
            if (!(act instanceof MainActivity)) return "[]";
            return ((MainActivity) act).lanDevices();
        }

        @JavascriptInterface
        public void lanSync(String host, int port, String code) {
            if (act instanceof MainActivity) ((MainActivity) act).lanSync(host, port, code);
        }

        @JavascriptInterface
        public String lanStatus() {
            if (!(act instanceof MainActivity)) return "{\"state\":\"idle\"}";
            return ((MainActivity) act).lanStatus();
        }

        @JavascriptInterface
        public String lanSelf() {
            if (!(act instanceof MainActivity)) return "{}";
            return ((MainActivity) act).lanSelf();
        }

        /** 扫码后先预检：只拉对方数据算差异；mode=push 时只核对码，不碰 /export */
        @JavascriptInterface
        public void lanPreview(String host, int port, String code, String mode) {
            if (act instanceof MainActivity) ((MainActivity) act).lanPreview(host, port, code, mode);
        }

        /** 用户在确认弹层点了「同步」 */
        @JavascriptInterface
        public void lanCommit() {
            if (act instanceof MainActivity) ((MainActivity) act).lanCommit();
        }

        /** 预检之后按方向执行：push / pull / both */
        @JavascriptInterface
        public void lanApply(String mode) {
            if (act instanceof MainActivity) ((MainActivity) act).lanApply(mode);
        }

        /** 被动接收时本机用户的确认结果 */
        @JavascriptInterface
        public void lanImportAllow(String id, boolean allow) {
            if (act instanceof MainActivity) ((MainActivity) act).lanImportAllow(id, allow);
        }

        /** 扫码用：相机权限现在有没有 */
        @JavascriptInterface
        public String cameraState() {
            boolean ok = act.checkSelfPermission("android.permission.CAMERA")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
            return ok ? "granted" : "ask";
        }

        /** 扫码用：去要相机权限，结果通过 window.__camPerm 回调 */
        @JavascriptInterface
        public void cameraAsk() {
            if (act instanceof MainActivity) {
                final MainActivity m = (MainActivity) act;
                m.runOnUiThread(new Runnable() {
                    public void run() {
                        m.askCamera();
                    }
                });
            }
        }
    }

    // ── 局域网同步：页面只和这几个方法打交道，真正的 socket 在 LanSync 里 ──
    String lanStart(String code) {
        if (lan == null) return "";
        return lan.start(code);
    }
    void lanStop() {
        if (lan != null) lan.stop();
    }
    void lanScan() {
        if (lan != null) lan.scan();
    }
    String lanDevices() {
        return lan == null ? "[]" : lan.devices();
    }
    void lanSync(String host, int port, String code) {
        if (lan != null) lan.sync(host, port, code);
    }
    void lanPreview(String host, int port, String code, String mode) {
        if (lan != null) lan.preview(host, port, code, mode);
    }
    void lanCommit() {
        if (lan != null) lan.commit();
    }
    void lanApply(String mode) {
        if (lan != null) lan.apply(mode);
    }
    void lanImportAllow(String id, boolean allow) {
        if (lan != null) lan.answerImport(id, allow);
    }
    String lanStatus() {
        return lan == null ? "{\"state\":\"idle\"}" : lan.status();
    }
    void lanSetSnapshot(String json) {
        if (lan != null) lan.setSnapshot(json);
    }
    String lanSelf() {
        JSONObject o = new JSONObject();
        try {
            o.put("ip", LanSync.localIp());
            o.put("port", lan == null ? 0 : lan.port());
            o.put("on", lan != null && lan.isRunning());
        } catch (Exception ignored) {}
        return o.toString();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // 回到前台就把「下载更新」那条通知撤掉：没装更新时不在图标上留红点
        if (updater != null) updater.clearNotice();
    }

    @Override
    protected void onDestroy() {
        if (lan != null) lan.stop();
        super.onDestroy();
    }

    /** Android 13 起通知要单独授权，开关一开就来要一次 */
    void askNotify() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                == android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIFY);
    }

    /** 扫码前先要相机权限（页面通过 PlanApp.cameraAsk() 触发） */
    void askCamera() {
        if (checkSelfPermission("android.permission.CAMERA")
                == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            notifyCam(true);
            return;
        }
        requestPermissions(new String[]{"android.permission.CAMERA"}, REQ_CAM);
    }

    private void notifyCam(boolean ok) {
        if (web == null) return;
        try {
            web.evaluateJavascript("window.__camPerm && window.__camPerm('" + (ok ? "granted" : "denied") + "')", null);
        } catch (Exception ignore) {}
    }

    private void notifyOverlay() {
        if (web == null) return;
        boolean ok = false;
        try { ok = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this); } catch (Throwable ignored) {}
        try {
            web.evaluateJavascript("window.__overlayPerm && window.__overlayPerm('" + (ok ? "granted" : "denied") + "')", null);
        } catch (Exception ignore) {}
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perm, int[] res) {
        if (req == REQ_NOTIFY) {
            boolean ok = res != null && res.length > 0
                    && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            Toast.makeText(this, ok ? "提醒已开启" : "没有通知权限，到期不会弹提醒", Toast.LENGTH_LONG).show();
            return;
        }
        if (req == REQ_CAM) {
            boolean ok = res != null && res.length > 0
                    && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (pendingCam != null) {
                if (ok) pendingCam.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else pendingCam.deny();
                pendingCam = null;
            }
            notifyCam(ok);
            return;
        }
        super.onRequestPermissionsResult(req, perm, res);
    }

    private static WebResourceResponse empty() {
        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".webmanifest") || p.endsWith(".json")) return "application/manifest+json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_PICK) {
            if (fileCb == null) return;
            Uri[] out = null;
            if (res == Activity.RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    out = new Uri[n];
                    for (int i = 0; i < n; i++) out[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    out = new Uri[]{data.getData()};
                }
            }
            fileCb.onReceiveValue(out);
            fileCb = null;
            return;
        }
        if (req == REQ_OVERLAY) {
            notifyOverlay();
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onBackPressed() {
        // 先让页面处理（关浮层 / 退回上一页），页面说没处理才退到系统
        if (web == null) {
            moveTaskToBack(true);
            return;
        }
        final MainActivity self = this;
        web.evaluateJavascript("!!(window.__back && window.__back())", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (value == null || !value.contains("true")) {
                    self.runOnUiThread(new Runnable() {
                        public void run() {
                            moveTaskToBack(true);
                        }
                    });
                }
            }
        });
    }
}



















