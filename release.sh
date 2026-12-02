#!/usr/bin/env sh
# 鹊巢 / 鹊楼 一键打包与推送 npm 发版入口（macOS / Linux / Git Bash）
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
exec node scripts/release.mjs "$@"
