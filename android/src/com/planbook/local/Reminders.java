package com.planbook.local;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/**
 * 倒计时到期提醒：页面把「要提醒的事项」丢过来，这里按截止日那天早上 9 点排系统闹钟，
 * 到点由 Rcv 发一条系统通知。全部用系统 API，不引第三方库。
 */
public final class Reminders {

    private static final String CH = "planbook.reminders";
    private static final int BASE = 7000;      // 闹钟 requestCode 起点
    private static final int SLOTS = 64;       // 最多同时排 64 个
    private static final int HOUR = 9;         // 当天 9:00 提醒

    private Reminders() {}

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CH) != null) return;
        NotificationChannel ch = new NotificationChannel(CH, "倒计时提醒", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("截止日期到了会提醒你");
        nm.createNotificationChannel(ch);
    }

    /** json: [{"id":1,"due":"2026-12-13","title":"交房租"}, ...] */
    static void schedule(Context c, String json) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        ensureChannel(c);

        // 先清掉上一轮的排期
        for (int i = 0; i < SLOTS; i++) {
            PendingIntent old = alarmPi(c, BASE + i, null, 0);
            if (old != null) {
                am.cancel(old);
                old.cancel();
            }
        }
        if (json == null || json.length() == 0) return;

        try {
            JSONArray arr = new JSONArray(json);
            long now = System.currentTimeMillis();
            int slot = 0;
            for (int k = 0; k < arr.length() && slot < SLOTS; k++) {
                JSONObject o = arr.getJSONObject(k);
                String due = o.optString("due", "");
                String title = o.optString("title", "");
                if (due.length() < 10 || title.length() == 0) continue;
                long at = at9(due);
                if (at <= now + 60_000L) continue; // 今天 9 点已经过了就不再排
                PendingIntent pi = alarmPi(c, BASE + slot, title, 0);
                slot++;
                if (pi == null) continue;
                am.set(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (Exception ignored) {
        }
    }

    /** "2026-12-13" → 那天的 9:00 的毫秒时间戳 */
    private static long at9(String due) {
        int y = Integer.parseInt(due.substring(0, 4));
        int m = Integer.parseInt(due.substring(5, 7));
        int d = Integer.parseInt(due.substring(8, 10));
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.YEAR, y);
        cal.set(Calendar.MONTH, m - 1);
        cal.set(Calendar.DAY_OF_MONTH, d);
        cal.set(Calendar.HOUR_OF_DAY, HOUR);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    private static PendingIntent alarmPi(Context c, int code, String title, int flags) {
        Intent it = new Intent(c, Rcv.class);
        it.setAction("com.planbook.local.REMIND." + code);
        if (title != null) it.putExtra("title", title);
        int f = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) f |= PendingIntent.FLAG_IMMUTABLE;
        try {
            return PendingIntent.getBroadcast(c, code, it, f);
        } catch (Exception e) {
            return null;
        }
    }

    public static class Rcv extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent it) {
            String title = it != null ? it.getStringExtra("title") : null;
            if (title == null || title.length() == 0) title = "倒计时到期";
            ensureChannel(c);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            Intent open = new Intent(c, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int f = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) f |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pio = PendingIntent.getActivity(c, 9001, open, f);

            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(c, CH);
            else b = new Notification.Builder(c);
            int icon = c.getResources().getIdentifier("ic_launcher", "mipmap", c.getPackageName());
            if (icon == 0) icon = android.R.drawable.ic_dialog_info;
            b.setSmallIcon(icon)
                    .setContentTitle(title)
                    .setContentText("今天是截止日期，记得处理一下")
                    .setAutoCancel(true)
                    .setContentIntent(pio);
            try {
                nm.notify(title.hashCode(), b.build());
                android.util.Log.i("PlanBook", "reminder notified: " + title);
            } catch (Exception e) {
                android.util.Log.e("PlanBook", "reminder notify failed", e);
            }
        }
    }
}
