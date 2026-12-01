# 每日计划 · Daily Plan

以「天」为单位的极简计划本。单进程、零依赖、一个 JSON 文件存全部数据。

> **本分支 = 服务器部署版**：在程序基础上多了 `deploy.ps1` / `deploy.bat` / `deploy.json` 与 `dev/deploy.local.example.json`，用于把程序一键推到自己的服务器。文中服务器地址一律用 `your-server` 占位，复制 `dev/deploy.local.example.json` 为 `dev/deploy.local.json` 并填入真实信息即可（该文件已被 gitignore）。
>
> - 只想要程序本身：见 `main` 分支
> - 想要手机版前端与 Android 壳：见 `mobile` 分支


- 常驻内存 **约 50–65 MB**（服务器实测 64 MB）
- 部署目录 **113 MB**（其中 110 MB 是自带的 Node 运行时），**数据文件不到 10 MB**
- 依赖 **0 个**：`package.json` 里没有任何第三方包，服务器上不用 `npm install`

![界面](preview.png)

点顶部日期可以打开日历：有记录的日子带底色和圆点，直接点某天跳过去。

![日历](preview-calendar.png)

## 本地跑起来

```bash
node server.js
```

浏览器打开 http://localhost:3000 。首次启动会在终端打印登录口令，同时写入 `data/password.txt`。

```bash
PORT=8080 node server.js              # 换端口
PLAN_PASSWORD=你的口令 node server.js  # 指定口令（不写则自动生成）
DATA_DIR=/srv/plan-data node server.js # 指定数据目录
```

## 部署（一键）

服务器 **root@your-server**，目录 **/opt/daily-plan**，端口 **8899**，systemd 服务名 `daily-plan`。

```bash
.\deploy.bat          # 双击也可，推完自动重启服务
```

或者用 PowerShell 直接跑：

```powershell
.\deploy.ps1            # 推送到默认目标并重启
.\deploy.ps1 -DryRun    # 只看看要传哪些文件
.\deploy.ps1 -Diff      # 连服务器比对差异，不传不改
.\deploy.ps1 -All       # 跳过哈希比对，全部重传
.\deploy.ps1 -List      # 列出所有部署目标
```

脚本流程：`include` 里的文件按 sha256 比对 → 只传有变化的 → 执行 `post_command`（`sh install.sh`）。

`install.sh` 做的事（幂等，重复执行安全）：

1. 系统有 Node 18+ 就直接用；没有就在项目目录里放一个免安装的 `v22.11.0`（`runtime/node/`），不污染系统
2. 建系统用户 `plan`、建 `data/` 目录
3. 写入 systemd 服务（`MemoryMax=150M` 是内存保险丝），启动并自检首页返回 200
4. 打印登录口令与实测内存

部署完访问 `http://your-server:8899/`，用打印出来的口令登录。手机浏览器「添加到主屏幕」即可当 App 用。

首次访问前确认云服务器安全组已放行 8899 端口。

## 结构

```
plan/
├── server.js            # HTTP 服务 + 接口 + 鉴权（一个文件，只暴露 index.html）
├── store.js             # JSON 文件存储（先写 .tmp 再 rename，原子写）
├── index.html           # 前端单文件，内联 CSS/JS，无框架无构建
├── install.sh           # 服务器端安装 / 更新脚本
├── daily-plan.service   # systemd 模板（install.sh 里替换占位符）
├── deploy.ps1 / .bat    # 本地推送工具（配置驱动，不含项目信息）
├── deploy.json          # 项目结构：目录、文件清单、重启命令
├── dev/
│   ├── deploy.local.json         # 本地凭据（gitignore）
│   └── deploy.local.example.json
└── data/                # 运行时生成：plans.json + password.txt
```

## 配置

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 3000（服务里是 8899） | 监听端口 |
| `HOST` | 0.0.0.0 | 监听地址 |
| `PLAN_PASSWORD` | 自动生成 | 登录口令，改后需重启 |
| `DATA_DIR` | `./data` | 数据目录 |

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/login` | `{password}` → 下发 HttpOnly Cookie |
| GET | `/api/plans?day=2026-12-01` | 当天计划 |
| POST | `/api/plans` | `{day, content}` 新增 |
| PATCH | `/api/plans/:id` | `{done?}` / `{content?}` |
| DELETE | `/api/plans/:id` | 删除 |
| GET | `/api/days` | 最近有记录的日期及完成数（日历打点用） |
| GET | `/api/export` | 全量数据（备份用） |

## 备份与恢复

```bash
cp /opt/daily-plan/data/plans.json ~/plan-$(date +%F).json      # 备份
cp ~/plan-2026-12-01.json /opt/daily-plan/data/plans.json       # 恢复
systemctl restart daily-plan
```

或直接登录后访问 `/api/export` 下载全量数据。

## 运维

```bash
systemctl status daily-plan
journalctl -u daily-plan -f
systemctl restart daily-plan
echo '新口令' > /opt/daily-plan/data/password.txt && systemctl restart daily-plan
```

## Docker（备用）

```bash
docker build -t daily-plan .
docker run -d --name daily-plan --restart unless-stopped \
  -p 8899:3000 -e PLAN_PASSWORD='你的口令' \
  -v /opt/daily-plan/data:/app/data --memory 150m daily-plan
```
