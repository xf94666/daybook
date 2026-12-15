# 每日计划 · 手机版

手机端每日计划本：一份无依赖的前端（`index.html` + `style.css` + 若干 `app-*.js`，外加 `model.js` / `store.js` / `platform.js` 三层）+ 一个 Android WebView 壳，数据默认全存在本机。另带一个零依赖的多用户服务器 `server/`，可选开启「同一账号多台设备同步」。当前版本 **2.0.2**。

界面分五页：今天 / 任务 / 记录 / 统计 / 设置；皮肤两套：flat（默认）与 card。

| 分支 / 标签 | 内容 |
|---|---|
| `main` | 唯一主线：手机版前端 `mobile/` + Android 壳 `android/` |
| `archive/*`（tag） | 服务器版历史存档，只读，不再维护 |

## 目录

```
mobile/                 # PWA 前端（原生 JS，无框架、无构建）
  index.html            # 外壳：五个页面容器 + 详情浮层 + 计时条 + toast
  model.js              # 领域模型：Plan 五形态、分组、进度、计时、随笔、每日回顾、设置；迁移与校验
  store.js              # 存储：localStorage 分片读写 + 写队列
  platform.js           # 原生桥：PlanApp 接口与壳层回调
  app.js                # 界面与交互：今天 / 任务 / 记录 / 统计 / 设置
  style.css             # flat 皮肤
  skin-card.css         # card 皮肤
  app-cloud.js          # 账户与云同步：登录 / 比对哈希 / 上传 / 拉取合并 / 设备列表
  e2ee.js               # 端到端加密：AES-256-CTR + HMAC-SHA256，纯 JS，http 下也能用
  sha256.js             # 纯 JS SHA-256，云同步比对与 HMAC 用
  sw.js                 # 离线缓存
  serve.js              # 本地起个静态服务，方便调试
  manifest.webmanifest  # 添加到主屏幕用
  test/                 # 领域层单测、种子数据页、交互冒烟脚本
server/                 # 多用户账号与同步服务器（零依赖，可选）
  server.js             # 注册 / 登录 / 比对哈希 / 上传下载 / 设备列表 + 托管 mobile/
  store.js              # 账号、会话、每账号快照与哈希、设备记录（JSON 文件）
  data/                 # 运行时数据，已 gitignore
android/                # Android WebView 壳
  build.ps1             # 用 SDK 工具链手工打包（不需要 Gradle）
  release.ps1           # 打包 + 建 GitHub Release + 上传 APK
  src/com/planbook/local/MainActivity.java   # WebView 壳 + 与前端通信的桥
  src/com/planbook/local/Updater.java        # 从 GitHub Releases 检查/下载更新
  src/com/planbook/local/ApkProvider.java    # 最小 FileProvider，把安装包交给系统安装器
  src/com/planbook/local/LanSync.java        # 局域网同步：UDP 发现 + HTTP 拉取/推回
  src/com/planbook/local/Reminders.java      # 倒计时闹钟与通知
```

> 五个页面共用一套 DOM 和状态，切页只重渲染内容区。打包时 `mobile/` 下的 HTML、CSS 和全部 JS 都要进 APK 的 assets，只拷 `index.html` 会缺样式和脚本。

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

App 内自带更新检查：启动后静默查一次，也可以在「设置」页手动点「检查更新」。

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
- 「设置 → 数据」有「导出备份 / 导入备份」，导出的是 zip（内含 `planbook.json`），也认 zip 导入，建议定期导一份到网盘或电脑
- 从 1.x 首次启动会自动迁移旧数据，迁移前把原库备份到 `planbook.v1.bak`

## 局域网同步（实验）

两台设备连同一个 Wi-Fi，在「设置 → 局域网」里：一台点「开始广播」，另一台点「搜索」，然后在设备列表里点「同步」。数据按 id 合并，同一条以修改时间较新的为准；同步前建议先导出一份备份。

旧版的二维码扫码与 6 位配对码流程在这一版没有搬过来，只保留了启动、搜索、停止和同步四个入口。

## 账号与云同步（可选）

默认不联网、不用登录。想在同一账号的多台设备间同步时，跑自带的多用户服务器：

```bash
node server/server.js          # 默认 8788，同时把 mobile/ 作为页面发出去
```

电脑打开 `http://localhost:8788/`，手机在同一 Wi-Fi 下打开 `http://<电脑IP>:8788/`（启动时终端会把这些地址打出来）。

**不需要域名**：客户端「服务器」一栏直接填 `IP:8788` 或 `http://IP:8788` 都能识别；公网服务器就填公网 IP，并放行对应端口。只有想上 HTTPS 时才需要域名或证书。

### 传输加密（没有域名）

推荐用 Tailscale（WireGuard）把服务器和手机组成一个加密内网，不需要域名和证书：

1. 服务器安装 Tailscale 并登录：Windows 用托盘图标登录；Linux `curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`
2. 手机安装 Tailscale，登录同一个账号
3. 服务器执行 `tailscale ip -4` 拿到 `100.x.x.x`，手机端服务器地址填 `100.x.x.x:8788`
4. 不要把 8788 映射或放行到公网；更严格时可以只监听 Tailscale 网卡：`HOST=100.x.x.x node server/server.js`

Tailscale 在 WireGuard 层加密，保护的是「手机 → 服务器」这段链路；服务器硬盘上的快照仍然是明文。想再要 HTTPS，可以开启 Tailscale Serve/HTTPS 证书，使用 `https://<机器名>.<tailnet>.ts.net`。

账号名称直接复用「我的」页里的账户名：注册时用它作为服务器账号名，登录成功后本机账户名和局域网显示名也会跟随它。每台设备另有「本机名称」，只用于在云端设备列表里区分是哪台设备。

在「我的 → 账户与云同步」里填服务器地址，注册或登录后：

- **检查**：把本机数据的 SHA-256 发给服务端比对，返回一致 / 不一致；不一致时会显示云端最新版来自哪台设备、什么时候更新
- **上传本机**：用本机数据覆盖云端最新版
- **拉取并合并**：按 id 合并云端数据（同一条以 `updatedAt` 较新的为准，删除暂不同步），合并后把结果回传云端

服务端按账号隔离数据：每个账号一份最新快照 + 它的 SHA-256 + 登录过的设备（最近在线 / 最近同步 / 设备名）；密码只存 scrypt 哈希，会话令牌只存 SHA-256。数据在 `server/data/`，已 gitignore。**密码和令牌是哈希，但数据快照默认是明文 JSON**；公网使用请按上面的 Tailscale/HTTPS 方案保护传输，或者开启下面的端到端加密。

### 端到端加密（推荐开启）

在「账户与云同步 → 端到端加密」里点「开启端到端加密」：

- 手机随机生成一把 32 字节密钥，**只存在本机**；数据在手机上加密后才上传，服务器落盘的是密文，看不到任何内容
- 开启时会给你一串「恢复码」（`DP1-XXXXX-…`，52 个字符），**请抄到纸上或密码管理器**；换设备时输入它才能读到云端数据
- 换设备后登录账号，若云端是密文，页面会提示「输入恢复码」，输入后即可「拉取并合并」
- 恢复码丢了，云端密文就再也解不开；两台设备的「密钥指纹」一致，说明用的是同一把钥匙
- 算法是 AES-256-CTR + HMAC-SHA256（encrypt-then-MAC），纯 JS 实现，所以 http 访问也能用；同一份明文每次加密结果都不同
- 关闭加密后，需要再上传一次，云端才会从密文变回明文

开启后服务器仍然能看到：账号名、设备名、上传时间、数据大小、更新频率；也能删除或篡改密文（但改过就会解密失败）。另外，浏览器版页面本身是服务器发出的，严格意义上只有 APK 内置的 assets 才完全可信。

多设备测试：同一浏览器开一个无痕窗口（localStorage 不同）就是另一台设备；也可以手机和电脑各开一个页面。

## 开发与测试

```bash
node mobile/test/model.test.js        # 领域层单测
node mobile/test/e2ee.test.js         # 端到端加密：用 Node 标准库交叉验证 AES-CTR 与 HMAC

cd mobile
python -m http.server 8099 --bind 127.0.0.1
node test/smoke.js                    # 交互冒烟，需要 8099 上的静态服务
```

冒烟脚本用 CDP 驱动无头 Edge，覆盖新建、勾选、计时、草稿恢复、皮肤切换；截图落在 `mobile/test/out/`。种子数据页是 `mobile/test/seed.html`，支持 `?to=<hash>&skin=card`。

## 持续集成与自动合并

推送到 `main` 或 `feat/**`、创建或更新 Pull Request 时，GitHub Actions 会跑两组检查：`领域层单测`（Ubuntu + Node 22）和 `界面冒烟`（Windows + Edge）。

仓库设置里已允许 auto-merge，`main` 的保护规则把这两项设为必需检查。PR 上点 `Enable auto-merge` 后，GitHub 会等必需检查通过再自动合并；若以后开启“必须有人 approve”，则还会等待审批。自动合并只负责执行合并，不等于代码已经被证明正确。

普通 PR 和自动合并 PR 的创建方式完全相同，区别只在创建后是否点 `Enable auto-merge`：不点就停在等待人工合并；点了会进入等待队列，条件满足后由 GitHub 执行合并。每个 PR 都要单独开启，仓库开关不会替所有 PR 自动开启。
