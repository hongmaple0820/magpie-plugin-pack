#!/usr/bin/env sh
# 安全卸载脚本（薄封装转发至 install.sh uninstall）
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/install.sh" uninstall "$@"
