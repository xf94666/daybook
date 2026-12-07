package com.planbook.local;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONObject;

/**
 * 计时进行中的常驻通知：用系统秒表样式显示「已计时多久」，点按回到应用计时页。
 * 秒数由系统按 start 时间自己走，不依赖页面在后台存活。
 */
public class TimerNotice extends Service {

    private static final String CH = "timer.live";
    private static final int ID = 4101;
    private static final String EXTRA_START = "start";
    private static final String EXTRA_TITLE = "title";

    static void start(Context c, String json) {
        long start = 0;
        String title = "计时";
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            start = o.optLong("start", 0);
            String t = o.optString("title", "");
            if (t != null && t.length() > 0) title = t;
        } catch (Exception ignored) {}
        if (start <= 0) { stop(c); return; }
        Intent i = new Intent(c, TimerNotice.class);
        i.putExtra(EXTRA_START, start);
        i.putExtra(EXTRA_TITLE, title);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Throwable ignored) {}
    }

    static void stop(Context c) {
        try { c.stopService(new Intent(c, TimerNotice.class)); } catch (Throwable ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { stopSelf(); return START_NOT_STICKY; }
        long start = intent.getLongExtra(EXTRA_START, 0);
        String title = intent.getStringExtra(EXTRA_TITLE);
        if (title == null || title.length() == 0) title = "计时";
        if (start <= 0) { stopSelf(); return START_NOT_STICKY; }
        ensureChannel();
        try {
            startForeground(ID, build(start, title));
        } catch (Throwable t) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CH) != null) return;
        NotificationChannel ch = new NotificationChannel(CH, "计时进行中", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("计时进行中的常驻通知");
        ch.setShowBadge(false);
        ch.enableVibration(false);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private Notification build(long start, String title) {
        Intent open = new Intent(this, MainActivity.class);
        open.setData(Uri.parse("planbook://timer"));
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int pflags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) pflags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, pflags);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(this, CH);
        else b = new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.ic_menu_recent_history)
                .setContentTitle(title)
                .setContentText("正在计时 · 点按回到应用")
                .setUsesChronometer(true)
                .setWhen(start)
                .setShowWhen(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_STOPWATCH)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_LOW);
        return b.build();
    }
}
