package com.planbook.local;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.app.DownloadManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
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

    /** 下载 release 里的 apk，完成后拉起系统安装器 */
    public void download(final String url) {
        if (url == null || url.length() == 0) return;
        try {
            final DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle("每日计划更新");
            req.setDescription("正在下载新版本");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalFilesDir(ctx, "updates", "daybook-update.apk");
            final long id = dm.enqueue(req);

            new Thread(new Runnable() {
                public void run() {
                    while (true) {
                        int status = -1;
                        DownloadManager.Query q = new DownloadManager.Query().setFilterById(id);
                        Cursor cur = dm.query(q);
                        if (cur != null) {
                            if (cur.moveToFirst()) {
                                status = cur.getInt(cur.getColumnIndex(DownloadManager.COLUMN_STATUS));
                            }
                            cur.close();
                        }
                        if (status == DownloadManager.STATUS_SUCCESSFUL) {
                            final Uri u = dm.getUriForDownloadedFile(id);
                            ui.post(new Runnable() {
                                public void run() {
                                    install(u);
                                }
                            });
                            return;
                        }
                        if (status == DownloadManager.STATUS_FAILED) {
                            push("window.__updateFailed && window.__updateFailed()");
                            return;
                        }
                        try {
                            Thread.sleep(700);
                        } catch (Exception e) {
                            return;
                        }
                    }
                }
            }).start();
        } catch (Exception e) {
            push("window.__updateFailed && window.__updateFailed()");
        }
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
        } catch (Exception e) {
            push("window.__updateFailed && window.__updateFailed()");
        }
    }
}
