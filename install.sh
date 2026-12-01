#!/usr/bin/env bash
# 每日计划 · 一键部署（Linux / x86_64）
# 幂等：重复执行只会更新服务定义并重启，不会清数据、不会重复下载 Node。
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"
PORT="${PORT:-8899}"
NODE_VER="v22.11.0"
NODE_DIR="$APP_DIR/runtime/node"

echo "==> 安装目录: $APP_DIR"
echo "==> 端口: $PORT"

# ---------- 1. 准备 Node 运行时 ----------
# 优先用系统 node（18+），否则在项目目录内放一个免安装版本，不污染系统
NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  major="$(node -v | tr -d 'v' | cut -d. -f1)"
  if [ "$major" -ge 18 ] 2>/dev/null; then
    NODE_BIN="$(command -v node)"
    echo "==> 使用系统 node $(node -v)"
  fi
fi

if [ -z "$NODE_BIN" ]; then
  if [ -x "$NODE_DIR/bin/node" ]; then
    NODE_BIN="$NODE_DIR/bin/node"
    echo "==> 使用已就绪的 node $("$NODE_BIN" -v)"
  else
    echo "==> 系统没有可用的 node，下载免安装版 $NODE_VER（约 30MB）"
    mkdir -p runtime
    tmp="$(mktemp -d)"
    url="https://npmmirror.com/mirrors/node/$NODE_VER/node-$NODE_VER-linux-x64.tar.xz"
    if ! curl -fsSL --connect-timeout 15 "$url" -o "$tmp/node.tar.xz"; then
      echo "!! 下载失败，请检查服务器网络，或手动把 node 放到 $NODE_DIR"
      exit 1
    fi
    tar -xf "$tmp/node.tar.xz" -C runtime
    mv "runtime/node-$NODE_VER-linux-x64" "$NODE_DIR"
    rm -rf "$tmp"
    NODE_BIN="$NODE_DIR/bin/node"
    # 本项目零依赖，用不到 npm / npx / corepack / 头文件，裁掉能省约 80MB 磁盘
    rm -rf "$NODE_DIR/lib/node_modules" "$NODE_DIR/include" "$NODE_DIR/share" \
           "$NODE_DIR/bin/npm" "$NODE_DIR/bin/npx" "$NODE_DIR/bin/corepack"
    echo "==> node $("$NODE_BIN" -v) 就绪（占用约 $(( $(du -sm "$NODE_DIR" | cut -f1) )) MB 磁盘）"
  fi
fi

# 已存在的运行时也顺手裁一次（幂等）
if [ -d "$NODE_DIR/lib/node_modules" ]; then
  rm -rf "$NODE_DIR/lib/node_modules" "$NODE_DIR/include" "$NODE_DIR/share" \
         "$NODE_DIR/bin/npm" "$NODE_DIR/bin/npx" "$NODE_DIR/bin/corepack"
  echo "==> 清理运行时冗余，当前占用 $(( $(du -sm "$NODE_DIR" | cut -f1) )) MB"
fi

# ---------- 2. 运行用户与数据目录 ----------
if ! id plan >/dev/null 2>&1; then
  echo "==> 创建系统用户 plan"
  useradd -r -M -s /usr/sbin/nologin plan
fi
mkdir -p "$APP_DIR/data"
chown -R plan:plan "$APP_DIR/data"
chmod 750 "$APP_DIR/data"

# ---------- 3. 安装 systemd 服务 ----------
echo "==> 写入 systemd 服务"
sed -e "s#__APP_DIR__#$APP_DIR#g" \
    -e "s#__NODE__#$NODE_BIN#g" \
    -e "s#__PORT__#$PORT#g" \
    daily-plan.service > /tmp/daily-plan.service.new
install -m 644 /tmp/daily-plan.service.new /etc/systemd/system/daily-plan.service
rm -f /tmp/daily-plan.service.new
systemctl daemon-reload
systemctl enable daily-plan >/dev/null 2>&1 || true
systemctl restart daily-plan
sleep 1

# ---------- 4. 自检 ----------
if ! systemctl is-active --quiet daily-plan; then
  echo "!! 服务没起来，日志如下："
  journalctl -u daily-plan -n 30 --no-pager || true
  exit 1
fi

code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/" || true)"
if [ "$code" != "200" ]; then
  echo "!! 端口 $PORT 没有正常响应（返回 $code），请检查端口占用：ss -ltnp | grep $PORT"
  exit 1
fi

PW="$(cat "$APP_DIR/data/password.txt" 2>/dev/null || echo '(启动后生成)')"
echo ""
echo "==> 部署完成"
echo "    首页:   http://127.0.0.1:$PORT/   （HTTP $code）"
echo "    登录口令: $PW"
echo "    内存:   $(systemctl show -p MemoryCurrent --value daily-plan 2>/dev/null | awk '{printf "%.0f MB", $1/1048576}')"
echo ""
echo "常用命令："
echo "  状态: systemctl status daily-plan"
echo "  日志: journalctl -u daily-plan -f"
echo "  重启: systemctl restart daily-plan"
echo "  改口令: echo '新口令' > $APP_DIR/data/password.txt && systemctl restart daily-plan"
