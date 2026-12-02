package com.planbook.local;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.FileInputStream;
import java.util.Calendar;

/**
 * 夜间守卫：到点提醒，或者干脆把网络掐掉。
 *
 * 断网用的是系统给的 VpnService：把 0.0.0.0/0 全导进一个本地隧道，隧道里只读不转，
 * 于是所有流量都发不出去。不需要 root、不装第三方库，用户授权一次「允许 VPN」就行。
 * 到点/收工靠 AlarmManager 排，通知里可以「临时放行 10 分钟」或「关掉守卫」。
 */
public class NightGuard extends VpnService {

    static final String PREF = "planbook.guard";
    static final String CH = "planbook.guard.ch";
    static final int NID = 8801;

    static final String ACT_START = "com.planbook.local.GUARD_START";
    static final String ACT_STOP = "com.planbook.local.GUARD_STOP";
    static final String ACT_WIN_START = "com.planbook.local.GUARD_WIN_START";
    static final String ACT_WIN_END = "com.planbook.local.GUARD_WIN_END";
    static final String ACT_PAUSE = "com.planbook.local.GUARD_PAUSE";
    static final String ACT_RESUME = "com.planbook.local.GUARD_RESUME";

    private static final int RC_START = 8801;
    private static final int RC_END = 8802;
    private static final int RC_RESUME = 8803;

    private static volatile boolean live = false;
    private Thread pump;
    private ParcelFileDescriptor tun;

    static boolean isLive() { return live; }

    // ───────────────────────── 对外接口（Bridge 调） ─────────────────────────

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    static JSONObject state(Context c) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis();
        JSONObject o = new JSONObject();
        try {
            o.put("on", p.getBoolean("on", false));
            o.put("mode", p.getString("mode", "block"));
            o.put("start", p.getInt("start", 1410));
            o.put("end", p.getInt("end", 390));
            o.put("scope", p.getString("scope", "all"));
            o.put("apps", p.getString("apps", "[]"));
            o.put("live", live);
            o.put("pause", Math.max(0L, p.getLong("pause", 0) - now));
            o.put("inWin", inWin(p.getInt("start", 1410), p.getInt("end", 390)));
        } catch (Exception ignored) {}
        return o;
    }

    static String infoJson(Context c) { return state(c).toString(); }

    /** 存规则并排下一次闹钟；返回 need_start 表示「现在正好在时段里，该开始断网了」 */
    static String save(Context c, String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            SharedPreferences.Editor e = prefs(c).edit();
            if (o.has("on")) e.putBoolean("on", o.optBoolean("on"));
            if (o.has("mode")) e.putString("mode", "remind".equals(o.optString("mode")) ? "remind" : "block");
            if (o.has("start")) e.putInt("start", clampMin(o.optInt("start", 1410)));
            if (o.has("end")) e.putInt("end", clampMin(o.optInt("end", 390)));
            if (o.has("scope")) e.putString("scope", "picked".equals(o.optString("scope")) ? "picked" : "all");
            if (o.has("apps")) e.putString("apps", o.optString("apps", "[]"));
            e.putLong("pause", 0);
            e.apply();
            schedule(c, prefs(c));
            SharedPreferences p = prefs(c);
            if (p.getBoolean("on", false) && "block".equals(p.getString("mode", "block")) && inWin(p.getInt("start", 1410), p.getInt("end", 390))) {
                return "need_start";
            }
            if (!p.getBoolean("on", false)) stopService(c);
            return "ok";
        } catch (Exception ex) {
            return "err";
        }
    }

    static void startNow(Context c) {
        Intent i = new Intent(c, NightGuard.class).setAction("start");
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Throwable t) {
            try { c.startService(i); } catch (Throwable ignored) {}
        }
    }

    static void stopService(Context c) {
        try { c.startService(new Intent(c, NightGuard.class).setAction("stop")); } catch (Throwable ignored) {}
    }

    /** 临时放行：关掉隧道，minutes 分钟后再自动接上 */
    static void release(Context c, int minutes) {
        stopService(c);
        long until = System.currentTimeMillis() + Math.max(1, minutes) * 60_000L;
        prefs(c).edit().putLong("pause", until).apply();
        schedule(c, prefs(c));
    }

    static void off(Context c) {
        prefs(c).edit().putBoolean("on", false).putLong("pause", 0).apply();
        stopService(c);
        schedule(c, prefs(c));
    }

    // ───────────────────────── VpnService ─────────────────────────

    @Override
    public int onStartCommand(Intent it, int flags, int startId) {
        String act = it == null || it.getAction() == null ? "start" : it.getAction();
        if ("stop".equals(act) || ACT_STOP.equals(act)) {
            shutDown();
            return START_NOT_STICKY;
        }
        if (live) {
            try { startForeground(NID, notif(this, true, 0)); } catch (Throwable ignored) {}
            return START_STICKY;
        }
        try { startForeground(NID, notif(this, true, 0)); } catch (Throwable ignored) {}
        try {
            Builder b = new Builder();
            b.setSession("夜间守卫");
            b.addAddress("10.88.0.2", 32);
            b.addRoute("0.0.0.0", 0);
            try {
                b.addAddress("fd00:1::2", 128);
                b.addRoute("::", 0);
            } catch (Throwable ignored) {}
            // 「只掐选中的 App」：把它们的流量单独导进来，其他应用照常上网
            int allowed = 0;
            SharedPreferences sp = prefs(this);
            if ("picked".equals(sp.getString("scope", "all"))) {
                try {
                    JSONArray arr = new JSONArray(sp.getString("apps", "[]"));
                    for (int i = 0; i < arr.length(); i++) {
                        try {
                            b.addAllowedApplication(arr.getString(i));
                            allowed++;
                        } catch (Throwable ignored) {}
                    }
                } catch (Throwable ignored) {}
            }
            ParcelFileDescriptor fd = b.establish();
            if (fd == null) {
                shutDown();
                return START_NOT_STICKY;
            }
            tun = fd;
            live = true;
            try { startForeground(NID, notif(this, true, allowed)); } catch (Throwable ignored) {}
            pump = new Thread(new Runnable() {
                @Override public void run() { drain(); }
            }, "nightguard-drain");
            pump.start();
        } catch (Throwable t) {
            shutDown();
        }
        return START_STICKY;
    }

    /** 隧道里只读不写：包到了这里就被吞掉，等于没网 */
    private void drain() {
        byte[] buf = new byte[32768];
        try {
            FileInputStream in = new FileInputStream(tun.getFileDescriptor());
            while (live) {
                int n = in.read(buf);
                if (n < 0) break;
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onRevoke() {
        shutDown();
        super.onRevoke();
    }

    @Override
    public void onDestroy() {
        live = false;
        try { if (tun != null) tun.close(); } catch (Throwable ignored) {}
        tun = null;
        super.onDestroy();
    }

    private void shutDown() {
        live = false;
        try { if (tun != null) tun.close(); } catch (Throwable ignored) {}
        tun = null;
        Thread t = pump;
        pump = null;
        if (t != null) t.interrupt();
        try { stopForeground(true); } catch (Throwable ignored) {}
        stopSelf();
    }

    // ───────────────────────── 通知 ─────────────────────────

    static void channel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CH) != null) return;
        NotificationChannel ch = new NotificationChannel(CH, "夜间守卫", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("到点提醒、断网时的常驻通知");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private static Notification notif(Context c, boolean live, int allowed) {
        channel(c);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(c, CH);
        else b = new Notification.Builder(c);
        int icon = c.getResources().getIdentifier("ic_launcher", "mipmap", c.getPackageName());
        if (icon == 0) icon = android.R.drawable.ic_lock_lock;
        String text;
        if (!live) text = "准备中";
        else if (allowed > 0) text = "已掐掉 " + allowed + " 个 App 的网 · 到点自动解除";
        else text = "到点自动解除 · 真要上网就点下面临时放行";
        b.setSmallIcon(icon)
                .setContentTitle(live ? (allowed > 0 ? "夜间守卫 · 部分断网" : "夜间守卫 · 已断网") : "夜间守卫")
                .setContentText(text)
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(openPi(c));
        b.addAction(0, "临时放行 10 分钟", bcast(c, ACT_PAUSE, 8891, 0));
        b.addAction(0, "关掉守卫", bcast(c, ACT_STOP, 8892, 0));
        return b.build();
    }

    static void notifyText(Context c, String title, String text) {
        channel(c);
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(c, CH);
        else b = new Notification.Builder(c);
        int icon = c.getResources().getIdentifier("ic_launcher", "mipmap", c.getPackageName());
        if (icon == 0) icon = android.R.drawable.ic_dialog_info;
        b.setSmallIcon(icon).setContentTitle(title).setContentText(text)
                .setAutoCancel(true).setContentIntent(openPi(c));
        try { nm.notify(title.hashCode(), b.build()); } catch (Throwable ignored) {}
    }

    private static PendingIntent openPi(Context c) {
        Intent open = new Intent(c, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int f = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) f |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(c, 8890, open, f);
    }

    private static PendingIntent bcast(Context c, String act, int code, int extra) {
        Intent i = new Intent(c, Rcv.class).setAction(act);
        if (extra > 0) i.putExtra("min", extra);
        int f = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) f |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(c, code, i, f);
    }

    // ───────────────────────── 定时 ─────────────────────────

    static int clampMin(int m) {
        if (m < 0) return 0;
        if (m > 1439) return 1439;
        return m;
    }

    static boolean inWin(int s, int e) {
        Calendar cal = Calendar.getInstance();
        int now = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
        if (s == e) return false;
        if (s < e) return now >= s && now < e;
        return now >= s || now < e;
    }

    private static long nextAt(int minute) {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, minute / 60);
        cal.set(Calendar.MINUTE, minute % 60);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        long at = cal.getTimeInMillis();
        if (at <= System.currentTimeMillis() + 20_000L) at += 24L * 3600 * 1000;
        return at;
    }

    static void schedule(Context c, SharedPreferences p) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent ps = bcast(c, ACT_WIN_START, RC_START, 0);
        PendingIntent pe = bcast(c, ACT_WIN_END, RC_END, 0);
        PendingIntent pr = bcast(c, ACT_RESUME, RC_RESUME, 0);
        am.cancel(ps); am.cancel(pe); am.cancel(pr);
        if (!p.getBoolean("on", false)) return;
        set(am, nextAt(p.getInt("start", 1410)), ps);
        set(am, nextAt(p.getInt("end", 390)), pe);
        long pu = p.getLong("pause", 0);
        if (pu > System.currentTimeMillis()) set(am, pu, pr);
    }

    private static void set(AlarmManager am, long at, PendingIntent pi) {
        boolean done = false;
        if (Build.VERSION.SDK_INT >= 23) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                done = true;
            } catch (Throwable t) {
                android.util.Log.w("PlanBook", "exact alarm: " + t);
            }
        }
        if (!done && Build.VERSION.SDK_INT >= 21) {
            // 厂商不给「精准闹钟」权限时，闹钟型定时不需要授权也是准点的
            try {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, pi), pi);
                done = true;
            } catch (Throwable t) {
                android.util.Log.w("PlanBook", "alarm clock: " + t);
            }
        }
        if (!done) {
            try { am.set(AlarmManager.RTC_WAKEUP, at, pi); } catch (Throwable ignored) {}
        }
    }

    static String hhmm(int m) {
        return (m / 60 < 10 ? "0" : "") + (m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60);
    }

    // ───────────────────────── 闹钟接收 ─────────────────────────

    public static class Rcv extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent it) {
            String a = it == null || it.getAction() == null ? "" : it.getAction();
            SharedPreferences p = prefs(c);
            try {
                if (ACT_WIN_START.equals(a)) {
                    if (p.getBoolean("on", false) && p.getLong("pause", 0) <= System.currentTimeMillis()) {
                        if ("block".equals(p.getString("mode", "block"))) startNow(c);
                        else notifyText(c, "该收工了", "已经 " + hhmm(p.getInt("start", 1410)) + "，记一条就去睡");
                    }
                } else if (ACT_WIN_END.equals(a)) {
                    stopService(c);
                    p.edit().putLong("pause", 0).apply();
                    if (p.getBoolean("on", false)) notifyText(c, "守卫解除", "天亮了，网络恢复正常");
                } else if (ACT_RESUME.equals(a)) {
                    if (p.getBoolean("on", false) && inWin(p.getInt("start", 1410), p.getInt("end", 390))
                            && "block".equals(p.getString("mode", "block"))) {
                        p.edit().putLong("pause", 0).apply();
                        startNow(c);
                    }
                } else if (ACT_PAUSE.equals(a)) {
                    release(c, it.getIntExtra("min", 10));
                } else if (ACT_STOP.equals(a)) {
                    off(c);
                }
            } catch (Throwable ignored) {}
            try { schedule(c, prefs(c)); } catch (Throwable ignored) {}
        }
    }
}
