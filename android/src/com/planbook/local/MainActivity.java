package com.planbook.local;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 极简外壳：把 index.html 从 assets 里通过 https://app.local 这个虚拟域名喂给 WebView。
 * 走 https 虚拟域名是为了让 localStorage 有稳定的 origin，数据才能长期留存。
 */
public class MainActivity extends Activity {

    private static final String HOST = "app.local";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int REQ_PICK = 1001;
    private static final int REQ_NOTIFY = 1002;

    private WebView web;
    private ValueCallback<Uri[]> fileCb;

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

        web = new WebView(this);
        web.setBackgroundColor(bg);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);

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
                    return new WebResourceResponse(mime(p), "utf-8", in);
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
        });

        // 页面里的 <input type=file>（「导入」按钮）需要原生放行，否则点了没有任何反应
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
                    startActivityForResult(Intent.createChooser(it, "选择备份文件"), REQ_PICK);
                    return true;
                } catch (Exception e) {
                    fileCb = null;
                    Toast.makeText(MainActivity.this, "没有可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        setContentView(web);
        web.addJavascriptInterface(new Bridge(this, new Updater(this, web)), "PlanApp");
        if (state == null) web.loadUrl(START);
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

        @JavascriptInterface
        public void check() {
            up.check();
        }

        @JavascriptInterface
        public void update(final String url) {
            if (url == null || url.length() == 0) return;
            String[] items = new String[]{"用浏览器下载（可自己选下载器）", "App 内下载并安装", "复制下载链接"};
            try {
                new android.app.AlertDialog.Builder(act)
                        .setTitle("选择下载方式")
                        .setItems(items, new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int which) {
                                if (which == 0) openInBrowser(url);
                                else if (which == 1) up.download(url);
                                else copyLink(url);
                            }
                        })
                        .setNegativeButton("取消", null)
                        .show();
                uiLog("打开下载方式选择");
            } catch (Exception e) {
                up.download(url);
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
    }

    /** Android 13 起通知要单独授权，开关一开就来要一次 */
    void askNotify() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                == android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIFY);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perm, int[] res) {
        if (req == REQ_NOTIFY) {
            boolean ok = res != null && res.length > 0
                    && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            Toast.makeText(this, ok ? "提醒已开启" : "没有通知权限，到期不会弹提醒", Toast.LENGTH_LONG).show();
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
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
