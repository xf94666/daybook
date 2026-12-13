package com.planbook.local;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.webkit.ValueCallback;
import android.webkit.WebView;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 局域网同步（第一版）：
 *   - 开着「允许被发现」时起一个极简 HTTP 服务（默认 8731）和一个 UDP 应答口（8732），
 *     别的设备广播过来就回一个「我是每日计划、端口多少」。
 *   - 真正把数据合在一起的是页面里的 __lanMerge，这里只负责搬字节：拉对方的快照、
 *     交给页面合并、再把合并后的快照推回对方。
 *   - 没有加密，只靠 6 位配对码；只走局域网。
 */
public class LanSync {
    private static final int BASE_PORT = 8731;
    private static final int DISCOVERY_PORT = 8732;
    private static final String MAGIC = "PLANBOOK_DISCOVER";
    private static final String APP = "planbook";
    private static final String PREF_DEV = "planbook.device";

    private final Context ctx;
    private final WebView web;

    private ServerSocket server;
    private DatagramSocket beacon;
    private volatile boolean running = false;
    private String pairingCode = "";
    private volatile String snapshot = "{}";
    private volatile int port = 0;

    private final List<String> devices = Collections.synchronizedList(new ArrayList<String>());
    private volatile String status = "{\"state\":\"idle\"}";

    /* 被动接收确认：别的设备 POST /import 或 GET /export 时先挂起，等本机用户点确认 */
    private final Object pendLock = new Object();
    private volatile String pendingId = "";
    private volatile String pendingFrom = "";
    private volatile String pendingKind = "";
    private volatile int pendingAdded = 0;
    private volatile int pendingChanged = 0;
    private volatile String pendingDecision = "";

    public LanSync(Context c, WebView w) {
        ctx = c;
        web = w;
    }

    /** 设备名：设置里填过的就用填的，没填就用机型；别的设备看到的就是这个 */
    public String deviceName() {
        return nameOf(ctx);
    }

    public static String nameOf(Context c) {
        String n = "";
        try {
            n = c.getSharedPreferences(PREF_DEV, Context.MODE_PRIVATE).getString("name", "");
        } catch (Exception ignored) {}
        n = cleanName(n);
        if (n.length() == 0) {
            try {
                n = cleanName(android.os.Build.MODEL);
            } catch (Exception ignored) {}
        }
        return n.length() == 0 ? "每日计划" : n;
    }

    public static void saveName(Context c, String n) {
        try {
            c.getSharedPreferences(PREF_DEV, Context.MODE_PRIVATE).edit().putString("name", cleanName(n)).apply();
        } catch (Exception ignored) {}
    }

    /** 名字要走 JSON 和广播，先去掉引号反斜杠，截到 16 个字 */
    public static String cleanName(String s) {
        if (s == null) return "";
        String t = s.replace("\"", "").replace("\\", "").replace("\n", "").replace("\r", "").trim();
        if (t.length() > 16) t = t.substring(0, 16);
        return t;
    }

    public boolean isRunning() {
        return running;
    }

    public int port() {
        return port;
    }

    public void setSnapshot(String json) {
        if (json == null || json.length() == 0) return;
        snapshot = json;
    }

    public String status() {
        return status;
    }

    public String devices() {
        StringBuilder sb = new StringBuilder("[");
        synchronized (devices) {
            for (int i = 0; i < devices.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append(devices.get(i));
            }
        }
        return sb.append(']').toString();
    }

    /** 开始被发现；端口被占就从 8731 往上找。返回端口号，失败返回空串 */
    public synchronized String start(String code) {
        stop();
        pairingCode = code == null ? "" : code.trim();
        ServerSocket ss = null;
        for (int p = BASE_PORT; p < BASE_PORT + 10 && ss == null; p++) {
            try {
                ss = new ServerSocket(p);
                port = p;
            } catch (IOException busy) {
                // 端口被占，试下一个
            }
        }
        if (ss == null) {
            port = 0;
            return "";
        }
        server = ss;
        running = true;
        Thread t = new Thread(new Runnable() {
            public void run() {
                acceptLoop();
            }
        }, "lan-http");
        t.setDaemon(true);
        t.start();
        startBeacon();
        return String.valueOf(port);
    }

    public synchronized void stop() {
        running = false;
        port = 0;
        if (server != null) {
            try { server.close(); } catch (IOException ignored) {}
            server = null;
        }
        if (beacon != null) {
            try { beacon.close(); } catch (Exception ignored) {}
            beacon = null;
        }
        status = "{\"state\":\"idle\"}";
    }

    private void acceptLoop() {
        while (running) {
            Socket s = null;
            try {
                s = server.accept();
                final Socket cs = s;
                Thread h = new Thread(new Runnable() {
                    public void run() {
                        handle(cs);
                    }
                }, "lan-http-conn");
                h.setDaemon(true);
                h.start();
            } catch (Exception e) {
                if (!running) break;
                try { Thread.sleep(200); } catch (InterruptedException ignored) {}
            }
        }
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(10000);
            InputStream in = s.getInputStream();
            String head = readHead(in);
            if (head == null) { s.close(); return; }
            String[] lines = head.split("\r\n");
            if (lines.length == 0) { s.close(); return; }
            String reqLine = lines[0];
            String[] parts = reqLine.split(" ");
            if (parts.length < 2) { s.close(); return; }
            String method = parts[0];
            String target = parts[1];

            int len = 0;
            for (int i = 1; i < lines.length; i++) {
                String l = lines[i];
                int c = l.indexOf(':');
                if (c < 0) continue;
                if (l.substring(0, c).trim().equalsIgnoreCase("Content-Length")) {
                    try { len = Integer.parseInt(l.substring(c + 1).trim()); } catch (Exception ignored) {}
                }
            }
            byte[] body = new byte[0];
            if (len > 0) {
                body = new byte[len];
                DataInputStream din = new DataInputStream(in);
                din.readFully(body);
            }

            String path = target;
            String query = "";
            int q = target.indexOf('?');
            if (q >= 0) {
                path = target.substring(0, q);
                query = target.substring(q + 1);
            }
            String code = param(query, "code");

            if ("/info".equals(path)) {
                reply(s, 200, "{\"app\":\"" + APP + "\",\"name\":" + JSONObject.quote(deviceName()) +
                        ",\"port\":" + port + ",\"code\":" + JSONObject.quote(pairingCode) + "}");
                return;
            }
            // 不再在服务端拦配对码：本机自己就是「允许被发现」，
            // 带码连接由发起方比对 /info 里的 code 来判断，不带码则完全靠本机弹窗确认。
            // 读也一样：别人要拉走整份数据，本机必须先确认，否则同一 Wi-Fi 下谁都能静默读走。
            if ("/export".equals(path) && "GET".equals(method)) {
                String from = param(query, "from");
                String op = param(query, "op");
                if (!askRead(from, op)) {
                    reply(s, 403, "{\"ok\":false,\"err\":\"rejected\"}");
                    return;
                }
                reply(s, 200, snapshot);
                return;
            }
            if ("/import".equals(path) && "POST".equals(method)) {
                String payload = new String(body, "UTF-8");
                String from = param(query, "from");
                String op = param(query, "op");
                // 静默覆盖属于危险操作：先在本机弹出确认，用户点了才写入
                if (!askImport(payload, from, op)) {
                    reply(s, 403, "{\"ok\":false,\"err\":\"rejected\"}");
                    return;
                }
                String result = mergeWithPage(payload);
                if (result == null) {
                    reply(s, 500, "{\"ok\":false,\"err\":\"merge\"}");
                    return;
                }
                JSONObject r = new JSONObject(result);
                reply(s, 200, "{\"ok\":true,\"added\":" + (r.optInt("added", 0) + r.optInt("changed", 0)) + "}");
                return;
            }
            reply(s, 404, "{\"ok\":false,\"err\":\"404\"}");
        } catch (Exception e) {
            try { s.close(); } catch (Exception ignored) {}
        }
    }

    /** 读 HTTP 头，直到空行 */
    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int b;
        int state = 0;
        while ((b = in.read()) != -1) {
            bos.write(b);
            if (b == '\r') state = 1;
            else if (b == '\n' && state == 1) {
                state = 2;
                if (bos.toString("UTF-8").endsWith("\r\n\r\n")) return bos.toString("UTF-8");
            } else state = 0;
            if (bos.size() > 16384) break;
        }
        String s = bos.toString("UTF-8");
        return s.contains("\r\n\r\n") ? s : null;
    }

    /** URL 参数里的中文设备名要先解码，否则确认框会显示成 %E5… */
    private static String decode(String s) {
        if (s == null || s.length() == 0) return "";
        try { return java.net.URLDecoder.decode(s, "UTF-8"); } catch (Exception e) { return s; }
    }

    private static String param(String query, String key) {
        if (query == null || query.length() == 0) return "";
        for (String kv : query.split("&")) {
            int i = kv.indexOf('=');
            if (i < 0) continue;
            if (kv.substring(0, i).equals(key)) return kv.substring(i + 1);
        }
        return "";
    }

    private static void reply(Socket s, int code, String json) {
        try {
            byte[] body = json.getBytes("UTF-8");
            OutputStream out = s.getOutputStream();
            String head = "HTTP/1.1 " + code + " " + (code == 200 ? "OK" : "ERR") + "\r\n"
                    + "Content-Type: application/json; charset=utf-8\r\n"
                    + "Content-Length: " + body.length + "\r\n"
                    + "Connection: close\r\n\r\n";
            out.write(head.getBytes("UTF-8"));
            out.write(body);
            out.flush();
        } catch (Exception ignored) {
        } finally {
            try { s.close(); } catch (Exception ignored) {}
        }
    }

    /** 只算「会新增/更新多少」，不写库；给确认弹窗用 */
    private int[] previewCount(String payload) {
        final CountDownLatch latch = new CountDownLatch(1);
        final int[] res = new int[]{0, 0};
        final String js = "__lanPreview(" + JSONObject.quote(payload) + ")";
        try {
            web.post(new Runnable() {
                public void run() {
                    try {
                        web.evaluateJavascript(js, new ValueCallback<String>() {
                            public void onReceiveValue(String value) {
                                try {
                                    JSONObject o = new JSONObject(unquote(value));
                                    res[0] = o.optInt("added", 0);
                                    res[1] = o.optInt("changed", 0);
                                } catch (Exception ignored) {}
                                latch.countDown();
                            }
                        });
                    } catch (Exception e) {
                        latch.countDown();
                    }
                }
            });
            latch.await(4, TimeUnit.SECONDS);
        } catch (Exception ignored) {}
        return res;
    }

    /** 把收到的数据挂起，等本机用户确认；最多等 28 秒，超时按拒绝处理 */
    private boolean askImport(String payload, String from, String op) {
        int[] cnt = previewCount(payload);
        return ask("write", from, op, cnt[0], cnt[1]);
    }

    /** 别人要 GET /export 拉走整份数据：同样先让本机用户点一下 */
    private boolean askRead(String from, String op) {
        return ask("read", from, op, 0, 0);
    }

    private boolean ask(String kind, String from, String op, int added, int changed) {
        synchronized (pendLock) {
            String id = String.valueOf(System.currentTimeMillis());
            pendingId = id;
            pendingFrom = decode(from == null ? "" : from);
            pendingKind = kind;
            pendingAdded = added;
            pendingChanged = changed;
            pendingDecision = "";
            status = "{\"state\":\"awaiting\",\"pending\":{\"id\":\"" + id + "\",\"from\":" + JSONObject.quote(pendingFrom) +
                ",\"op\":" + JSONObject.quote(op == null ? "" : op) +
                ",\"kind\":" + JSONObject.quote(kind) +
                ",\"added\":" + pendingAdded + ",\"changed\":" + pendingChanged + "}}";
            long end = System.currentTimeMillis() + 28000;
            while (System.currentTimeMillis() < end) {
                if ("allow".equals(pendingDecision)) {
                    pendingId = "";
                    pendingKind = "";
                    status = "{\"state\":\"idle\"}";
                    return true;
                }
                if ("deny".equals(pendingDecision)) {
                    pendingId = "";
                    pendingKind = "";
                    status = "{\"state\":\"idle\",\"err\":\"rejected\"}";
                    return false;
                }
                try { Thread.sleep(150); } catch (InterruptedException ignored) {}
            }
            pendingId = "";
            pendingKind = "";
            status = "{\"state\":\"idle\",\"err\":\"timeout\"}";
            return false;
        }
    }

    /** 页面里点了「允许写入 / 拒绝」 */
    public void answerImport(String id, boolean allow) {
        if (id == null || !id.equals(pendingId)) return;
        pendingDecision = allow ? "allow" : "deny";
    }

    /** 把一段快照交给页面合并，返回页面给出的 {json, added, changed} */
    private String mergeWithPage(String payload) {
        final CountDownLatch latch = new CountDownLatch(1);
        final String[] out = new String[1];
        final String js = "__lanMerge(" + JSONObject.quote(payload) + ")";
        try {
            web.post(new Runnable() {
                public void run() {
                    try {
                        web.evaluateJavascript(js, new ValueCallback<String>() {
                            public void onReceiveValue(String value) {
                                out[0] = unquote(value);
                                latch.countDown();
                            }
                        });
                    } catch (Exception e) {
                        latch.countDown();
                    }
                }
            });
            if (!latch.await(10, TimeUnit.SECONDS)) return null;
            return out[0];
        } catch (Exception e) {
            return null;
        }
    }

    private static String unquote(String v) {
        if (v == null) return null;
        try {
            Object o = new JSONTokener(v).nextValue();
            if (o instanceof String) return (String) o;
            return o == null ? null : o.toString();
        } catch (Exception e) {
            return null;
        }
    }

    /** 开始扫描局域网里的其它设备，2.5 秒后停止 */
    public void scan() {
        devices.clear();
        Thread t = new Thread(new Runnable() {
            public void run() {
                DatagramSocket sock = null;
                try {
                    sock = new DatagramSocket();
                    sock.setBroadcast(true);
                    sock.setSoTimeout(250);
                    byte[] hello = MAGIC.getBytes("UTF-8");
                    InetAddress all = InetAddress.getByName("255.255.255.255");
                    String selfIp = localIp();
                    for (int i = 0; i < 3; i++) {
                        sock.send(new DatagramPacket(hello, hello.length, all, DISCOVERY_PORT));
                        InetAddress subnet = subnetBroadcast(selfIp);
                        if (subnet != null) {
                            sock.send(new DatagramPacket(hello, hello.length, subnet, DISCOVERY_PORT));
                        }
                    }
                    long end = System.currentTimeMillis() + 2600;
                    byte[] buf = new byte[1024];
                    while (System.currentTimeMillis() < end) {
                        try {
                            DatagramPacket p = new DatagramPacket(buf, buf.length);
                            sock.receive(p);
                            String text = new String(p.getData(), 0, p.getLength(), "UTF-8");
                            JSONObject j = new JSONObject(text);
                            if (!APP.equals(j.optString("app"))) continue;
                            String host = p.getAddress().getHostAddress();
                            if (host.equals(selfIp)) continue;
                            int prt = j.optInt("port", 0);
                            if (prt <= 0) continue;
                            String item = "{\"name\":" + JSONObject.quote(j.optString("name", deviceName()))
                                    + ",\"host\":" + JSONObject.quote(host)
                                    + ",\"port\":" + prt + "}";
                            synchronized (devices) {
                                boolean dup = false;
                                for (String d : devices) {
                                    if (d.contains("\"host\":" + JSONObject.quote(host))) { dup = true; break; }
                                }
                                if (!dup) devices.add(item);
                            }
                        } catch (SocketTimeoutException te) {
                            // 继续等到点
                        } catch (Exception ignored) {}
                    }
                } catch (Exception ignored) {
                } finally {
                    if (sock != null) sock.close();
                }
            }
        }, "lan-scan");
        t.setDaemon(true);
        t.start();
    }

    private volatile String previewJson = "";
    private volatile String previewHost = "";
    private volatile int previewPort = 0;
    private volatile String previewCode = "";

    /** 预检：只把对方快照拉回来交给页面算「会新增多少」，不写入、不推回 */
    public void preview(final String host, final int prt, final String code, final String mode) {
        status = "{\"state\":\"previewing\"}";
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    // 走「配对码」方式时，先比对对方 /info 里公布的码；不带码就直接读快照
                    if (code != null && code.length() > 0) {
                        String info = httpGet("http://" + host + ":" + prt + "/info", 5000);
                        if (info == null || info.length() == 0) {
                            status = "{\"state\":\"fail\",\"err\":\"net\"}";
                            return;
                        }
                        String remoteCode;
                        try {
                            remoteCode = new JSONObject(info).optString("code", "");
                        } catch (Exception e) {
                            remoteCode = "";
                        }
                        if (!code.equals(remoteCode)) {
                            status = "{\"state\":\"fail\",\"err\":\"code\"}";
                            return;
                        }
                    }
                    // 单向发送用不到对方的数据，就不去碰 /export，免得对面白弹一次读确认
                    if ("push".equals(mode)) {
                        previewJson = "";
                        previewHost = host;
                        previewPort = prt;
                        previewCode = code;
                        status = "{\"state\":\"previewed\",\"json\":\"\"}";
                        return;
                    }
                    String from = "";
                    try { from = java.net.URLEncoder.encode(deviceName(), "UTF-8"); } catch (Exception ignored) {}
                    // 对面要先点「允许读取」，读超时给到 35 秒；拒了会回 403
                    int[] codeOut = new int[1];
                    String remote = httpGetCode("http://" + host + ":" + prt + "/export?code=" + code +
                            "&from=" + from + "&op=" + (mode == null ? "pull" : mode), 35000, codeOut);
                    if (codeOut[0] == 403) {
                        status = "{\"state\":\"fail\",\"err\":\"reject\"}";
                        return;
                    }
                    if (remote == null || remote.length() == 0) {
                        status = "{\"state\":\"fail\",\"err\":\"net\"}";
                        return;
                    }
                    previewJson = remote;
                    previewHost = host;
                    previewPort = prt;
                    previewCode = code;
                    status = "{\"state\":\"previewed\",\"json\":" + JSONObject.quote(remote) + "}";
                } catch (Exception e) {
                    status = "{\"state\":\"fail\",\"err\":" + JSONObject.quote(e.getMessage() == null ? "io" : e.getMessage()) + "}";
                }
            }
        }, "lan-preview");
        t.setDaemon(true);
        t.start();
    }

    /** 用户确认后：用刚才那份快照合并（写入本机）再推回对方 */
    public void commit() {
        final String remote = previewJson;
        final String host = previewHost;
        final int prt = previewPort;
        final String code = previewCode;
        if (remote == null || remote.length() == 0) {
            status = "{\"state\":\"fail\",\"err\":\"preview\"}";
            return;
        }
        status = "{\"state\":\"merging\"}";
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    String merged = mergeWithPage(remote);
                    if (merged == null) {
                        status = "{\"state\":\"fail\",\"err\":\"merge\"}";
                        return;
                    }
                    JSONObject r = new JSONObject(merged);
                    String out = r.optString("json", "");
                    int added = r.optInt("added", 0) + r.optInt("changed", 0);
                    if (out.length() == 0) {
                        status = "{\"state\":\"fail\",\"err\":\"merge\"}";
                        return;
                    }
                    status = "{\"state\":\"pushing\",\"added\":" + added + "}";
                    String res = httpPost("http://" + host + ":" + prt + "/import?code=" + code, out, 8000);
                    if (res == null) {
                        status = "{\"state\":\"fail\",\"err\":\"push\"}";
                        return;
                    }
                    status = "{\"state\":\"done\",\"added\":" + added + "}";
                } catch (Exception e) {
                    status = "{\"state\":\"fail\",\"err\":" + JSONObject.quote(e.getMessage() == null ? "io" : e.getMessage()) + "}";
                }
            }
        }, "lan-commit");
        t.setDaemon(true);
        t.start();
    }

    /** 用户确认后：按方向执行。mode = push（只发）/ pull（只收）/ both（双向） */
    public void apply(final String mode) {
        final String remote = previewJson;
        final String host = previewHost;
        final int prt = previewPort;
        final String code = previewCode;
        final boolean pull = "pull".equals(mode) || "both".equals(mode);
        final boolean push = "push".equals(mode) || "both".equals(mode);
        if (!pull && !push) {
            status = "{\"state\":\"fail\",\"err\":\"mode\"}";
            return;
        }
        if (pull && (remote == null || remote.length() == 0)) {
            status = "{\"state\":\"fail\",\"err\":\"preview\"}";
            return;
        }
        status = "{\"state\":\"merging\"}";
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    String out = snapshot;
                    int added = 0;
                    if (pull) {
                        String merged = mergeWithPage(remote);
                        if (merged == null) {
                            status = "{\"state\":\"fail\",\"err\":\"merge\"}";
                            return;
                        }
                        JSONObject r = new JSONObject(merged);
                        out = r.optString("json", "");
                        added = r.optInt("added", 0) + r.optInt("changed", 0);
                        if (out.length() == 0) {
                            status = "{\"state\":\"fail\",\"err\":\"merge\"}";
                            return;
                        }
                    }
                    if (push) {
                        status = "{\"state\":\"pushing\",\"added\":" + added + "}";
                        String from = "";
                        try { from = java.net.URLEncoder.encode(deviceName(), "UTF-8"); } catch (Exception ignored) {}
                        // 对方会弹确认，最长等 28 秒，这里读超时给到 35 秒
                        String res = httpPost("http://" + host + ":" + prt + "/import?code=" + code + "&from=" + from + "&op=" + mode, out, 35000);
                        if (res == null) {
                            status = "{\"state\":\"fail\",\"err\":\"push\"}";
                            return;
                        }
                    }
                    status = "{\"state\":\"done\",\"added\":" + added + ",\"mode\":" + JSONObject.quote(mode) + "}";
                } catch (Exception e) {
                    status = "{\"state\":\"fail\",\"err\":" + JSONObject.quote(e.getMessage() == null ? "io" : e.getMessage()) + "}";
                }
            }
        }, "lan-apply");
        t.setDaemon(true);
        t.start();
    }

    /** 主动同步：拉对方 → 页面合并 → 推回对方（附近设备列表那条路走这个） */
    public void sync(final String host, final int prt, final String code) {
        status = "{\"state\":\"pulling\"}";
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    String from = "";
                    try { from = java.net.URLEncoder.encode(deviceName(), "UTF-8"); } catch (Exception ignored) {}
                    int[] codeOut = new int[1];
                    String remote = httpGetCode("http://" + host + ":" + prt + "/export?code=" + code +
                            "&from=" + from + "&op=both", 35000, codeOut);
                    if (codeOut[0] == 403) {
                        status = "{\"state\":\"fail\",\"err\":\"reject\"}";
                        return;
                    }
                    if (remote == null || remote.length() == 0) {
                        status = "{\"state\":\"fail\",\"err\":\"net\"}";
                        return;
                    }
                    status = "{\"state\":\"merging\"}";
                    String merged = mergeWithPage(remote);
                    if (merged == null) {
                        status = "{\"state\":\"fail\",\"err\":\"merge\"}";
                        return;
                    }
                    JSONObject r = new JSONObject(merged);
                    String out = r.optString("json", "");
                    int added = r.optInt("added", 0) + r.optInt("changed", 0);
                    if (out.length() == 0) {
                        status = "{\"state\":\"fail\",\"err\":\"merge\"}";
                        return;
                    }
                    status = "{\"state\":\"pushing\",\"added\":" + added + "}";
                    String res = httpPost("http://" + host + ":" + prt + "/import?code=" + code + "&from=" + from + "&op=both", out, 35000);
                    if (res == null) {
                        status = "{\"state\":\"fail\",\"err\":\"push\"}";
                        return;
                    }
                    status = "{\"state\":\"done\",\"added\":" + added + "}";
                } catch (Exception e) {
                    status = "{\"state\":\"fail\",\"err\":" + JSONObject.quote(e.getMessage() == null ? "io" : e.getMessage()) + "}";
                }
            }
        }, "lan-sync");
        t.setDaemon(true);
        t.start();
    }

    /** GET，但把状态码带出来：403 表示对面拒绝了读取，要能和「连不上」分开提示 */
    private static String httpGetCode(String url, int timeout, int[] codeOut) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(timeout);
            c.setRequestMethod("GET");
            int code = c.getResponseCode();
            codeOut[0] = code;
            if (code != 200) return null;
            return readAll(c.getInputStream());
        } catch (Exception e) {
            codeOut[0] = codeOut[0] == 0 ? -1 : codeOut[0];
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String httpGet(String url, int timeout) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(timeout);
            c.setRequestMethod("GET");
            if (c.getResponseCode() != 200) return null;
            return readAll(c.getInputStream());
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String httpPost(String url, String body, int timeout) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(timeout);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            OutputStream os = c.getOutputStream();
            os.write(body.getBytes("UTF-8"));
            os.flush();
            os.close();
            if (c.getResponseCode() != 200) return null;
            return readAll(c.getInputStream());
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return new String(bos.toByteArray(), "UTF-8");
    }

    /** 被发现：占着 8732 等广播，收到就回一条 */
    private void startBeacon() {
        try {
            beacon = new DatagramSocket(DISCOVERY_PORT);
            beacon.setBroadcast(true);
            Thread t = new Thread(new Runnable() {
                public void run() {
                    byte[] buf = new byte[512];
                    while (running && beacon != null && !beacon.isClosed()) {
                        try {
                            DatagramPacket p = new DatagramPacket(buf, buf.length);
                            beacon.receive(p);
                            String text = new String(p.getData(), 0, p.getLength(), "UTF-8");
                            if (!MAGIC.equals(text)) continue;
                            String back = "{\"app\":\"" + APP + "\",\"name\":" + JSONObject.quote(deviceName()) + ",\"port\":" + port + "}";
                            byte[] out = back.getBytes("UTF-8");
                            beacon.send(new DatagramPacket(out, out.length, p.getAddress(), p.getPort()));
                        } catch (Exception e) {
                            if (!running) break;
                        }
                    }
                }
            }, "lan-beacon");
            t.setDaemon(true);
            t.start();
        } catch (Exception e) {
            beacon = null;
        }
    }

    /** 本机在 Wi-Fi 上的 IPv4 */
    public static String localIp() {
        try {
            Enumeration<NetworkInterface> nis = NetworkInterface.getNetworkInterfaces();
            while (nis.hasMoreElements()) {
                NetworkInterface ni = nis.nextElement();
                if (!ni.isUp()) continue;
                String n = ni.getName();
                if (n == null || !(n.startsWith("wlan") || n.startsWith("ap") || n.startsWith("eth"))) continue;
                Enumeration<InetAddress> as = ni.getInetAddresses();
                while (as.hasMoreElements()) {
                    InetAddress a = as.nextElement();
                    if (a instanceof Inet4Address) return a.getHostAddress();
                }
            }
        } catch (Exception ignored) {}
        return "";
    }

    /** 按 /24 猜一个子网广播地址；猜不到就返回 null，靠 255.255.255.255 兜底 */
    private static InetAddress subnetBroadcast(String ip) {
        try {
            if (ip == null || ip.length() == 0) return null;
            String[] q = ip.split("\\.");
            if (q.length != 4) return null;
            return InetAddress.getByName(q[0] + "." + q[1] + "." + q[2] + ".255");
        } catch (Exception e) {
            return null;
        }
    }
}
