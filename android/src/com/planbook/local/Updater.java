package com.planbook.local;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 走 GitHub Releases 做更新：读 latest release 的 tag 当版本号，下载里面对应的 .apk，
 * 再交给系统安装器（用户点一下「安装」即可，不需要连电脑）。
 */
public class Updater {

    private static final String OWNER = "xf94666";
    private static final String REPO = "daybook";
    private static final String API =
            "https://api.github.com/repos/" + OWNER + "/" + REPO + "/releases/latest";

    private final Context ctx;
    private final WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private static final String CH_UPDATE = "planbook.update";
    private static final int ID_UPDATE = 9101;

    public Updater(Context c, WebView w) {
        ctx = c;
        web = w;
    }

    public int currentCode() {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    public String currentName() {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionName == null ? "?" : pi.versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    /** 把 "v12" / "v1.12" 这类 tag 变成可比较的数字 */
    private static int codeFromTag(String tag) {
        if (tag == null) return 0;
        String s = tag.trim();
        if (s.startsWith("v") || s.startsWith("V")) s = s.substring(1);
        StringBuilder digits = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') {
                digits.append(c);
            } else if (digits.length() > 0) {
                break;
            }
        }
        if (digits.length() == 0) return 0;
        try {
            return Integer.parseInt(digits.toString());
        } catch (Exception e) {
            return 0;
        }
    }

    private void push(String js) {
        final String code = js;
        ui.post(new Runnable() {
            public void run() {
                web.evaluateJavascript(code, null);
            }
        });
    }

    /** 查最新 release，结果回传给页面里的 window.__updateResult */
    public void check() {
        new Thread(new Runnable() {
            public void run() {
                String payload;
                try {
                    HttpURLConnection conn = (HttpURLConnection) new URL(API).openConnection();
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);
                    conn.setRequestProperty("Accept", "application/vnd.github+json");
                    conn.setRequestProperty("User-Agent", "daybook-updater");
                    int code = conn.getResponseCode();
                    if (code != 200) {
                        throw new RuntimeException("HTTP " + code);
                    }
                    BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream(), "utf-8"));
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                    r.close();

                    JSONObject rel = new JSONObject(sb.toString());
                    String tag = rel.optString("tag_name", "");
                    String apkUrl = "";
                    JSONArray assets = rel.optJSONArray("assets");
                    if (assets != null) {
                        for (int i = 0; i < assets.length(); i++) {
                            JSONObject a = assets.getJSONObject(i);
                            if (a.optString("name", "").endsWith(".apk")) {
                                apkUrl = a.optString("browser_download_url", "");
                                break;
                            }
                        }
                    }
                    JSONObject res = new JSONObject();
                    res.put("ok", true);
                    res.put("tag", tag);
                    res.put("url", apkUrl);
                    res.put("current", currentName());
                    res.put("hasUpdate", codeFromTag(tag) > currentCode() && apkUrl.length() > 0);
                    payload = res.toString();
                } catch (Exception e) {
                    try {
                        JSONObject res = new JSONObject();
                        res.put("ok", false);
                        res.put("error", e.getMessage() == null ? "网络错误" : e.getMessage());
                        payload = res.toString();
                    } catch (Exception ignored) {
                        payload = "{\"ok\":false,\"error\":\"网络错误\"}";
                    }
                }
                push("window.__updateResult && window.__updateResult(" + payload + ")");
            }
        }).start();
    }

    /** 自己下载 apk（不碰系统 DownloadManager，避免被厂商下载器接管），完成后拉起系统安装器 */
    public void download(final String url) {
        if (url == null || url.length() == 0) return;
        new Thread(new Runnable() {
            public void run() {
                doDownload(url);
            }
        }).start();
    }

    private void doDownload(String url) {
        notifyProgress(0);   // 先亮一下，让用户立刻知道开始下载了
        File dir = new File(ctx.getCacheDir(), "updates");
        if (!dir.exists() && !dir.mkdirs()) {
            fail("建目录失败");
            return;
        }
        File out = new File(dir, "daybook-update.apk");
        if (out.exists() && !out.delete()) {
            fail("旧包删不掉");
            return;
        }
        HttpURLConnection conn = null;
        FileOutputStream fos = null;
        try {
            String u = url;
            for (int hop = 0; hop < 5; hop++) {
                conn = (HttpURLConnection) new URL(u).openConnection();
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(20000);
                conn.setRequestProperty("User-Agent", "daybook-updater");
                conn.setInstanceFollowRedirects(true);
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (loc == null || loc.length() == 0) throw new RuntimeException("跳转没给地址");
                    u = loc.startsWith("http") ? loc : new URL(new URL(url), loc).toString();
                    continue;
                }
                if (code != 200) throw new RuntimeException("HTTP " + code);
                break;
            }
            if (conn == null) throw new RuntimeException("没连上");

            long total = -1;
            try {
                total = conn.getContentLengthLong();
            } catch (Exception ignored) {
            }
            InputStream in = conn.getInputStream();
            fos = new FileOutputStream(out);
            byte[] buf = new byte[8192];
            long got = 0;
            int lastStep = -1;
            int n;
            while ((n = in.read(buf)) > 0) {
                fos.write(buf, 0, n);
                got += n;
                if (total > 0) {
                    int pct = (int) (got * 100 / total);
                    int step = pct / 5;
                    if (step != lastStep) {
                        lastStep = step;
                        notifyProgress(pct);
                    }
                }
            }
            fos.flush();
            fos.close();
            fos = null;
            in.close();
            conn.disconnect();
            conn = null;

            if (out.length() < 1024) throw new RuntimeException("下载内容为空");
            notifyProgress(100);
            final Uri uri = ApkProvider.uriFor(out);
            ui.post(new Runnable() {
                public void run() {
                    install(uri);
                }
            });
            push("window.__log && window.__log('update','App 内下载完成')");
        } catch (Exception e) {
            fail(e.getMessage() == null ? "下载失败" : e.getMessage());
        } finally {
            try {
                if (fos != null) fos.close();
            } catch (Exception ignored) {
            }
            try {
                if (conn != null) conn.disconnect();
            } catch (Exception ignored) {
            }
        }
    }

    private void fail(String why) {
        if (why != null && why.length() > 0) {
            String w = why.replace("'", " ");
            if (w.length() > 40) w = w.substring(0, 40);
            push("window.__log && window.__log('error','下载失败：" + w + "')");
        }
        push("window.__updateFailed && window.__updateFailed()");
    }

    private int smallIcon() {
        int id = ctx.getResources().getIdentifier("ic_launcher", "mipmap", ctx.getPackageName());
        if (id == 0) id = android.R.drawable.stat_sys_download;
        return id;
    }

    private void notifyProgress(int pct) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(new NotificationChannel(
                        CH_UPDATE, "更新下载", NotificationManager.IMPORTANCE_LOW));
            }
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(ctx, CH_UPDATE)
                    : new Notification.Builder(ctx);
            int p = Math.max(0, Math.min(100, pct));
            b.setContentTitle("每日计划更新")
                    .setContentText(p >= 100 ? "下载完成，正在打开安装器" : "正在下载 " + p + "%")
                    .setSmallIcon(smallIcon())
                    .setProgress(100, p, false)
                    .setOngoing(p < 100)
                    .setOnlyAlertOnce(true);
            nm.notify(ID_UPDATE, b.build());
        } catch (Exception ignored) {
        }
        // 页面里也显示一条进度，免得只靠通知栏
        push("window.__updateProgress && window.__updateProgress(" + Math.max(0, Math.min(100, pct)) + ")");
    }

    private void cancelProgress() {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(ID_UPDATE);
        } catch (Exception ignored) {
        }
    }

    /** 回到前台时清掉下载通知，避免没装更新却在图标上一直留红点 */
    public void clearNotice() {
        cancelProgress();
    }

    private void install(Uri uri) {
        if (uri == null) {
            push("window.__updateFailed && window.__updateFailed()");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            ctx.startActivity(i);
            // 安装器已经起来了，通知栏那条进度留 3 秒再撤（下载完成的信息别一闪就没）
            ui.postDelayed(new Runnable() {
                public void run() {
                    cancelProgress();
                }
            }, 3000);
            // 装完新版本后把旧进程收掉：否则从安装器返回时会带着旧的 WebView 恢复到半死状态，
            // 表现就是「更新后第一次打开长时间白屏，彻底退出重进才正常」
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
                public void run() {
                    try {
                        if (ctx instanceof android.app.Activity) {
                            ((android.app.Activity) ctx).finishAffinity();
                        }
                        android.os.Process.killProcess(android.os.Process.myPid());
                    } catch (Exception ignored) {
                    }
                }
            }, 1500);
        } catch (Exception e) {
            push("window.__updateFailed && window.__updateFailed()");
        }
    }
}
