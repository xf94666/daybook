package com.planbook.local;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * 极简外壳：把 index.html 从 assets 里通过 https://app.local 这个虚拟域名喂给 WebView。
 * 走 https 虚拟域名是为了让 localStorage 有稳定的 origin，数据才能长期留存。
 */
public class MainActivity extends Activity {

    private static final String HOST = "app.local";
    private static final String START = "https://" + HOST + "/index.html";

    private WebView web;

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

        setContentView(web);
        web.addJavascriptInterface(new Bridge(this, new Updater(this, web)), "PlanApp");
        if (state == null) web.loadUrl(START);
    }

    /** 暴露给页面的更新接口：PlanApp.version() / check() / update(url) */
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
        public void update(String url) {
            up.download(url);
        }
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
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
