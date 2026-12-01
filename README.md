# 每日计划 · 手机版

手机端每日计划本：一份无依赖的前端（`index.html` + `style.css` + `app.js`）+ 一个 70 KB 级的 Android WebView 壳，数据全存在本机，不依赖服务器。

| 分支 | 内容 |
|---|---|
| `main` | 服务器程序（单进程 Node 服务） |
| `server` | 服务器部署版（程序 + 一键推送脚本） |
| `mobile` | 本分支：手机版前端 `mobile/` + Android 壳 `android/` |

## 目录

```
mobile/                 # PWA 前端（原生 JS，无框架、无构建）
  index.html            # 结构：今天 / 倒计时 / 历史 / 统计 / 设置 五个页面 + 各弹层
  style.css             # 全部样式
  app.js                # 全部逻辑（本地存储、渲染、提醒同步、日志）
  serve.js              # 本地起个静态服务，方便调试
  manifest.webmanifest  # 添加到主屏幕用
android/                # Android WebView 壳
  build.ps1             # 用 SDK 工具链手工打包（不需要 Gradle）
  release.ps1           # 打包 + 建 GitHub Release + 上传 APK
  src/com/planbook/local/MainActivity.java   # WebView 壳 + 与前端通信的桥
  src/com/planbook/local/Updater.java        # 从 GitHub Releases 检查/下载更新
  src/com/planbook/local/ApkProvider.java    # 最小 FileProvider，把安装包交给系统安装器
  src/com/planbook/local/LanSync.java        # 局域网同步：UDP 发现 + HTTP 拉取/推回
  src/com/planbook/local/Reminders.java      # 倒计时闹钟与通知
```

> 三个前端文件是一套，打包时都会进 APK 的 assets；只 `index.html` 单独拷走会缺样式和脚本。

## 两种用法

**1. 纯浏览器（免安装）**

```bash
node mobile/serve.js          # 默认 8080
```

手机浏览器打开后「添加到主屏幕」，行为与 App 一致；数据存在浏览器的 localStorage 里。

**2. 装成 App**

```powershell
cd android
.\build.ps1                   # 产物：android\dist\daily-plan.apk
```

版本号只读 `android/version.txt`（`versionName` 即文件内容，`versionCode` 取最后一段数字），**只有发版时才手动 +1**。构建与安装的细节（含国产 ROM 的安装器限制）见 `android/README.md`。

## 自动更新

App 内自带更新检查：启动后静默查一次，也可以在「统计」页手动点「检查更新」。

- 检查地址：`https://api.github.com/repos/<owner>/<repo>/releases/latest`
- 版本比对：Release 的 `tag_name` 必须是 `v<数字>`（如 `v27`），与 App 内置的 `versionCode` 比较
- 下载安装：取该 Release 里第一个 `.apk` 资产。点「下载」会先让你选下载方式：
  - **App 内下载并安装**：App 自己用 `HttpURLConnection` 流式下载到 `cache/updates`（走通知栏进度），下完由自建的 `ApkProvider`（最小 FileProvider）交给系统安装器 —— 全程不经过系统 `DownloadManager`，不会被厂商下载器接管
  - **用浏览器下载**：把直链交给系统选择器，自己挑浏览器或别的下载工具
  - **复制下载链接**：粘到任意浏览器手动下
- 三种方式最后都需要用户点一下「安装」，Android 不允许静默安装

发一版新版本：

```powershell
cd android
.\release.ps1 -Token $env:GITHUB_TOKEN     # 建 Release + 传 APK
```

## 数据与备份

- App 数据在 `/data/data/com.planbook.local/app_webview/Local Storage/leveldb`（origin `https://app.local`）
- 清浏览器缓存、手机管家清理都不会动它；只有「清除应用数据 / 卸载 / 恢复出厂」才会丢
- 「统计」页有「导出备份 / 导入备份」，导出的是 zip（内含 `planbook.json`），也认 zip 导入，建议定期导一份到网盘或电脑

## 局域网同步（两台设备互相补条目）

两台设备连同一个 Wi-Fi，就能把计划互相补齐，不需要账号、不需要云。

1. 两边都在「设置 → 局域网」打开「允许被发现」（第一次打开时会显示本机 IP + 端口，如 `192.168.31.129 : 8731`）
2. 在任一台点「附近设备 → 搜索」，会列出同一 Wi-Fi 里开着被发现的设备
3. 点对方的设备 → 输入对方屏幕上那 6 位配对码 → 同步
4. 更省事的办法：让对方「本机二维码 → 显示」，自己点「局域网 → 扫码连接」用相机扫一下，地址、端口、配对码一次带过来
5. 扫到之后不会立刻写入，先弹出「确认同步」，写明对方地址、配对码和这次会新增几条、有几条会被标记为已完成；点「同步」才真正合并
6. 扫完会把对方记进「已配对」，下次从列表里直接选，不用再输码

二维码是手写的编码器（`app.js` 的 `qrMatrix`，只做版本 4 / 纠错 L / 掩码 0，装 40 字节左右），不引第三方库。扫码用的是 WebView 自带的 `BarcodeDetector` 加 `getUserMedia`，相机权限走 `onPermissionRequest`（只放行视频采集），第一次会弹系统的「是否允许拍摄」。

同步做的事是「合并」，不是覆盖：按「日期 + 内容」去重补齐条目，对方完成的条目本机会变完成，缺失的每日小结会补上，倒计时按「标题 + 截止日」去重。所以两边各写各的，合完是并集，重复同步也不会重复添加。

协议很简单，方便以后换通道：

- UDP `8732` 应答广播 `PLANBOOK_DISCOVER`，让对方搜到自己
- HTTP `8731`（被占就顺序往后试到 8740）三个接口：`/info`、`/export?code=六位码`、`/import?code=六位码`，配对码不对一律 403
- 因为走的是明文 HTTP，`AndroidManifest.xml` 里开了 `usesCleartextTraffic`
