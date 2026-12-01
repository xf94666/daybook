# 每日计划 · Daily Plan

以「天」为单位的极简计划本。单进程、零依赖、一个 JSON 文件存全部数据。

- 常驻内存 **约 50–65 MB**
- 依赖 **0 个**：`package.json` 里没有任何第三方包，不用 `npm install`
- 前端单文件，内联 CSS/JS，无框架无构建

![界面](preview.png)

点顶部日期可以打开日历：有记录的日子带底色和圆点，直接点某天跳过去。

![日历](preview-calendar.png)

## 分支说明

| 分支 | 放什么 |
|---|---|
| `main` | 只放可运行的服务器程序（本分支） |
| `server` | 服务器部署版：在程序基础上加 `deploy.ps1` / `deploy.json` 等推送工具 |
| `mobile` | 手机版前端（PWA）+ Android 壳工程（`mobile/`、`android/`） |

日常改功能请在新分支上做，`main` 只合入能直接跑起来的版本。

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

## 部署

`install.sh` 负责把服务装到一台 Linux 服务器上（幂等，重复执行安全）：

1. 系统有 Node 18+ 就直接用；没有就在项目目录里放一个免安装的 `v22.11.0`（`runtime/node/`），不污染系统
2. 建系统用户 `plan`、建 `data/` 目录
3. 写入 systemd 服务（`MemoryMax=150M` 是内存保险丝），启动并自检首页返回 200
4. 打印登录口令与实测内存

```bash
sudo sh install.sh
```

需要「本地一键推到服务器」的自动化脚本，见 `server` 分支里的 `deploy.ps1` / `deploy.bat` / `deploy.json`。

## 结构

```
plan/
├── server.js            # HTTP 服务 + 接口 + 鉴权（一个文件，只暴露 index.html）
├── store.js             # JSON 文件存储（先写 .tmp 再 rename，原子写）
├── index.html           # 前端单文件，内联 CSS/JS
├── install.sh           # 服务器端安装 / 更新脚本
├── daily-plan.service   # systemd 模板（install.sh 里替换占位符）
├── Dockerfile           # 备用容器化方案
└── data/                # 运行时生成：plans.json + password.txt
```

## 配置

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 3000 | 监听端口 |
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
cp ./data/plans.json ~/plan-$(date +%F).json      # 备份
cp ~/plan-2026-12-01.json ./data/plans.json       # 恢复
```

或登录后访问 `/api/export` 下载全量数据。

## Docker（备用）

```bash
docker build -t daily-plan .
docker run -d --name daily-plan --restart unless-stopped \
  -p 8899:3000 -e PLAN_PASSWORD='你的口令' \
  -v $PWD/data:/app/data --memory 150m daily-plan
```
