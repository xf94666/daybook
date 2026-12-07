package com.planbook.local;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Locale;

/**
 * 计时悬浮窗：一个可拖动的小胶囊，显示「分类 + 已计时」。
 * 点按回到应用计时页，右上角 × 关闭。位置记在偏好里，下次原地出现。
 */
public class FloatTimer extends Service {

    private static final String PREF = "planbook.float";
    private static boolean running = false;

    private WindowManager wm;
    private LinearLayout box;
    private TextView timeView;
    private TextView titleView;
    private WindowManager.LayoutParams lp;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private long startMs;
    private String label = "计时";

    private final Runnable tick = new Runnable() {
        public void run() {
            if (timeView != null) timeView.setText(fmt(Math.max(0, System.currentTimeMillis() - startMs)));
            ui.postDelayed(this, 500);
        }
    };

    static boolean isRunning() { return running; }

    static void show(Context c, String json) {
        try {
            if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(c)) return;
        } catch (Throwable t) { return; }
        Intent i = new Intent(c, FloatTimer.class);
        i.putExtra("json", json == null ? "{}" : json);
        try { c.startService(i); } catch (Throwable ignored) {}
    }

    static void hide(Context c) {
        try { c.stopService(new Intent(c, FloatTimer.class)); } catch (Throwable ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        buildView();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) applyJson(intent.getStringExtra("json"));
        if (box == null) buildView();
        if (box == null) { stopSelf(); return START_NOT_STICKY; }
        showView();
        ui.removeCallbacks(tick);
        ui.post(tick);
        return START_NOT_STICKY;
    }

    private void applyJson(String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            long s = o.optLong("start", 0);
            if (s > 0) startMs = s;
            String t = o.optString("title", "");
            if (t != null && t.length() > 0) label = t;
        } catch (Exception ignored) {}
        if (titleView != null) titleView.setText(label);
        if (timeView != null) timeView.setText(fmt(Math.max(0, System.currentTimeMillis() - startMs)));
    }

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void buildView() {
        if (wm == null) return;
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.HORIZONTAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#F21B2437"));
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        box.setBackground(bg);
        box.setPadding(dp(13), dp(8), dp(8), dp(8));
        box.setElevation(dp(6));

        View dot = new View(this);
        GradientDrawable dg = new GradientDrawable();
        dg.setColor(Color.parseColor("#F5A623"));
        dg.setShape(GradientDrawable.OVAL);
        dot.setBackground(dg);
        LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dlp.rightMargin = dp(9);
        box.addView(dot, dlp);

        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        titleView = new TextView(this);
        titleView.setText(label);
        titleView.setTextColor(Color.parseColor("#C7D3E6"));
        titleView.setTextSize(11);
        titleView.setSingleLine(true);
        titleView.setMaxWidth(dp(118));
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        timeView = new TextView(this);
        timeView.setText("00:00");
        timeView.setTextColor(Color.WHITE);
        timeView.setTextSize(17);
        timeView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        timeView.setIncludeFontPadding(false);
        texts.addView(titleView);
        texts.addView(timeView);
        box.addView(texts);

        TextView close = new TextView(this);
        close.setText("×");
        close.setTextColor(Color.parseColor("#9FB0C9"));
        close.setTextSize(16);
        close.setGravity(Gravity.CENTER);
        close.setPadding(dp(9), dp(2), dp(4), dp(2));
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                getSharedPreferences(PREF, MODE_PRIVATE).edit().putBoolean("on", false).apply();
                stopSelf();
            }
        });
        box.addView(close);

        box.setOnTouchListener(new View.OnTouchListener() {
            float downX, downY;
            int sx, sy;
            boolean moved;

            public boolean onTouch(View v, MotionEvent e) {
                if (lp == null) return false;
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = e.getRawX(); downY = e.getRawY();
                        sx = lp.x; sy = lp.y; moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int dx = (int) (e.getRawX() - downX), dy = (int) (e.getRawY() - downY);
                        if (Math.abs(dx) > dp(4) || Math.abs(dy) > dp(4)) moved = true;
                        lp.x = sx + dx; lp.y = sy + dy;
                        try { wm.updateViewLayout(box, lp); } catch (Throwable ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved) openApp();
                        else savePos();
                        return true;
                    default:
                        return false;
                }
            }
        });

        SharedPreferences sp = getSharedPreferences(PREF, MODE_PRIVATE);
        lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.x = sp.getInt("x", dp(24));
        lp.y = sp.getInt("y", dp(120));
    }

    private void showView() {
        if (box.getParent() != null) return;
        try { wm.addView(box, lp); } catch (Throwable t) { stopSelf(); }
    }

    private void savePos() {
        if (lp == null) return;
        getSharedPreferences(PREF, MODE_PRIVATE).edit().putInt("x", lp.x).putInt("y", lp.y).apply();
    }

    private void openApp() {
        try {
            Intent i = new Intent(this, MainActivity.class);
            i.setData(Uri.parse("planbook://timer"));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        } catch (Throwable ignored) {}
    }

    private String fmt(long ms) {
        long s = ms / 1000;
        long h = s / 3600, m = (s % 3600) / 60, sec = s % 60;
        if (h > 0) return String.format(Locale.US, "%d:%02d:%02d", h, m, sec);
        return String.format(Locale.US, "%02d:%02d", m, sec);
    }

    @Override
    public void onDestroy() {
        running = false;
        ui.removeCallbacks(tick);
        if (box != null && box.getParent() != null) {
            try { wm.removeView(box); } catch (Throwable ignored) {}
        }
        box = null;
        super.onDestroy();
    }
}
