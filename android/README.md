# android · 平板 APK 壳

把 `../mobile/` 的前端打进一个极简 WebView 壳，产出可直接安装的 `dist/daily-plan.apk`（约 41 KB，完全离线、不依赖电脑）。

## 构建

```powershell
cd D:\Code\Project\vibe\plan\android
pwsh -File .\build.ps1              # 只打包
pwsh -File .\build.ps1 -Install     # 打完直接 adb install
pwsh -File .\build.ps1 -Serial 6b12428 -Install   # 指定设备
```

## 工具链（别重复下载）

本机工具统一放在 `D:\Code\Develop`，构建脚本会按 `ANDROID_HOME` → `D:\Code\Develop\AndroidSdk` → `%LOCALAPPDATA%\Android\Sdk` 的顺序自动找 SDK，**不需要在项目里再下一份 build-tools / platform**。

装东西前先查：

```powershell
pwsh -File D:\Code\Develop\check-tools.ps1
```

需要的是：JDK 17（`java`/`javac`/`keytool` 在 PATH）、SDK 里的 `build-tools/*/aapt2.exe`、`d8.bat`、`zipalign.exe`、`apksigner.bat`、`platforms/*/android.jar`。

## 安装到平板

小米 / HyperOS 设备对 `adb install` 有额外限制，直接装会报 `INSTALL_FAILED_USER_RESTRICTED: Install canceled by user`。两条可行路径：

1. **系统安装器**：把 APK 推到 `/sdcard/Download/`，再触发
   `am start -a android.intent.action.VIEW -d "file:///sdcard/Download/每日计划.apk" -t application/vnd.android.package-archive`
   然后依次处理：ICP 备案提示 →「继续安装」、安全提醒勾选 →「继续安装」、最后指纹/密码「验证身份」。
2. **开发者选项**里打开「USB 调试（安全设置）」，之后 `adb install` 才能免交互。

## 产物

- `dist/daily-plan.apk`：签名后的安装包
- `.build/planbook.keystore`：签名密钥，**别删**，删了以后升级会装不上（签名不一致）
- `.build/gen`：打包中间产物，可随时清理

## 自动更新（不再需要连电脑）

App 内置了更新检查，走 GitHub Releases：

1. 构建时读 `android/version.txt`：`versionName` 就是文件里的值（如 `1.27`），`versionCode` 取最后一段数字（27）。**只有发版时手动 +1**，跟 commit 数无关
2. App 启动 1.5 秒后（6 小时内最多查一次）静默请求 `releases/latest`
3. 版本比当前新，就在底部弹提示「发现新版本 vN · 点此下载」
4. 点一下，选「App 内下载并安装」后开始下载：页面顶部会出现进度条（`window.__updateProgress`），通知栏里同时有一条带百分比的通知（Android 13 起会先弹通知授权）；下载完拉起系统安装器
5. 统计页底部也有一个「检查更新」按钮，手动触发；诊断页能看下载留痕

发版只要一条命令：

```powershell
# 首次：把 GitHub token 写进 dev/github.token（已在 .gitignore 里）
pwsh -File .\release.ps1                  # 构建 + 建 Release + 传 apk
pwsh -File .\release.ps1 -Push            # 顺带推分支和 tag
pwsh -File .\release.ps1 -Draft           # 先发草稿
```

注意：**Release 必须公开可读**。私有仓库的 release 资产需要鉴权，App 拿不到；也不要把 token 塞进 App（能被反编译出来）。所以要么仓库公开，要么另建一个只放 apk 的公开仓库，改 `Updater.java` 里的 `OWNER/REPO` 常量。

覆盖安装保留数据，签名一致（`planbook.keystore`）所以升级不会冲突。

## 局域网同步（LanSync.java）

`LanSync.java` 在 App 里起一个极小的 HTTP 服务 + UDP 发现，**只有用户手动打开「允许被发现」才启动**，关掉就停、App 退出也会停（设置里开着的话，下次开 App 会自动恢复）。

- UDP `8732`：应答 `PLANBOOK_DISCOVER` 广播，回自己的名字与端口
- TCP `8731`（被占就试到 8740）：`/info`、`/export?code=`、`/import?code=`；配对码不符返回 403
- 合并逻辑不在 Java 里：拉回来的快照交给页面（`window.__lanMerge`）合并，再把合并后的整份推回对方，这样规则只有一份
- 走明文 HTTP，所以清单里开了 `android:usesCleartextTraffic="true"`

联调用的电脑端假设备（Node，HTTP 9000 + UDP 8732）在 `dist/t/peer.js`，只用于本地测试，不进包。

## 不发 token 的发版方式（网页）

不想在本机存 token 时，直接在网页上发也一样：

1. 打开 `https://github.com/<owner>/<repo>/releases/new`
2. Tag 选「Create new tag」，填 `v<version.txt 里的号>`（例如 `v27`），Target 选 `mobile`
3. 标题随意（例如「每日计划 1.27」），把 `android/dist/daily-plan.apk` 拖进 Attach binaries
4. 点 Publish release

App 只认三件事：这个 release 是 latest、tag 是 `v<数字>`、里面有一个 `.apk` 资产。三者对上就会提示更新。