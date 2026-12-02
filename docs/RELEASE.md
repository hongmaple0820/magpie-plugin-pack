# 鹊巢 / 鹊楼 部署、双轨发版与纯 GitHub 离线分发手册（`magpie-plugin-pack`）

> 适用版本：`v0.3.1` 及以上 · 双插件协同仓库：`magpie-nest`（27 渠道） + `magpie-hud`（桌面 HUD / WebApp / 7 个 MCP 工具）

本手册面向**终端部署用户**与**仓库维护者**，系统说明三种部署形态（在线 npm、纯 GitHub 离线整包、离线 `.tgz`）、**npm 浏览器一键授权直发 + GitHub Actions 云端四平台 Rust & 纯离线整包分发**架构、标准发版步骤、上线验收及实战故障排查。

---

## 1. 架构总览：双轨解耦 + 纯 GitHub 离线分发

为同时满足「**npmjs 在线秒级轻量更新**」与「**GitHub Releases 彻底断网开箱即用**」，自 `v0.3.1` 起仓库采用双轨 + 离线整包统一分发架构：

```text
                  ┌────────────────────────────────────────────────────────┐
                  │   维护者本机双击 .\release.cmd 或运行 .\release.ps1    │
                  └──────────────┬─────────────────────────┬───────────────┘
                                 │                         │
    轨道 A：npm 轻量轨（~10 秒）  │                         │  轨道 B：GitHub 云端 Rust + 离线整包轨
    （-Mode split / npm-only）   │                         │  （-Mode split / -Mode github）
                                 ▼                         ▼
             ┌──────────────────────────┐    ┌─────────────────────────────────────────┐
             │ 1. 全量单测 & 烟雾 & 检查 │    │ 1. git push origin main                 │
             │ 2. npm pack (< 1 MB)     │    │ 2. git tag hud-v<ver> & push tag        │
             │ 3. 跳转浏览器一键确认 2FA │    └────────────────────┬────────────────────┘
             │ 4. 发布至 npmjs.org       │                         │ 触发 hud-native.yml
             └───────────┬──────────────┘                         ▼
                         │                    ┌─────────────────────────────────────────┐
                         │                    │ GitHub Actions 4 平台并行编译 Rust      │
                         │                    │ + node scripts/pack-offline.mjs         │
                         │                    │   ├─ 4 平台开箱离线整包 (.zip / .tar.gz)│
                         │                    │   │  (内置 plugins + fzstd + 原生二进制)│
                         │                    │   ├─ 2 份离线 npm tarball (.tgz)        │
                         │                    │   ├─ 5 个单平台原生文件 (供在线按需下载) │
                         │                    │   └─ 统一 SHA256SUMS.txt                │
                         │                    └────────────────────┬────────────────────┘
                         ▼                                         ▼
           ┌───────────────────────────┐            ┌───────────────────────────────┐
           │    在线 npm 用户体验      │            │       纯 GitHub 离线用户体验   │
           │ 安装轻量 JS 后按需从       │            │ Release 下载对应平台整包压缩包 │
           │ Release 拉取单一二进制     │            │ 解压后运行 install.ps1 / .sh   │
           │ 存入 ~/.magpie-agents/bin │            │ 全程 0 联网、无需 npm/Rust 编译 │
           └───────────────────────────┘            └───────────────────────────────┘
```

### 各组件与分发边界

1. **轨道 A — npm 轻量轨（本机直发）**：
   - 仅打包纯 JS、WebApp 与 MCP 工具源码：`magpie-nest` 约 **279 KB**，`magpie-hud` 约 **402 KB**。
   - [`plugins/magpie-hud/tools/check/packaging.mjs`](../plugins/magpie-hud/tools/check/packaging.mjs) 与 [`scripts/release.mjs`](../scripts/release.mjs) 硬性校验 HUD tarball **小于 1 MB**，且禁止携带 `.exe` / `.dll` / `magpie-hud-native*`；同时会在临时目录独立解压执行 `import()` 自检。
2. **轨道 B — GitHub 云端 Rust + 纯离线整包轨（[`.github/workflows/hud-native.yml`](../.github/workflows/hud-native.yml) + [`scripts/pack-offline.mjs`](../scripts/pack-offline.mjs)）**：
   - 监听 `hud-v*` 标签推送（或手动 `workflow_dispatch`），云端并行编译 4 平台 Rust 原生桌面 HUD：
     - `windows-latest` (`x86_64-pc-windows-msvc`)：`cargo test` + `cargo build --release` → `magpie-hud-native.exe` + `WebView2Loader.dll`
     - `macos-15` (`aarch64-apple-darwin`)：`cargo test` + `cargo build --release` → `magpie-hud-native-darwin-arm64`
     - `macos-15` (`x86_64-apple-darwin`)：`cargo build --release` → `magpie-hud-native-darwin-x64`
     - `ubuntu-24.04` (`x86_64-unknown-linux-gnu`)：安装 GTK3 / WebKit2GTK 依赖后 `cargo test` + `cargo build --release` → `magpie-hud-native-linux-x64`
   - 汇总调用 [`scripts/pack-offline.mjs`](../scripts/pack-offline.mjs) 生成 4 平台离线整包、2 份离线 `.tgz` 与统一 `SHA256SUMS.txt`（共 **12 个 Release 资产**），并在独立临时环境跑通 `import()` 与 `resolveDesktopBinary()` 自检。
3. **运行时二进制解析优先级（[`plugins/magpie-hud/lib/desktop.mjs`](../plugins/magpie-hud/lib/desktop.mjs)）**：
   - **1)** 插件目录 `desktop-rust/`（**离线整包与本地开发命中此层，全程 0 联网**） → **2)** 用户缓存 `~/.magpie-agents/bin/v<ver>/`（在线 npm 安装自动拉取单一平台二进制并验证 SHA-256 原子落盘，彻底避免 `node_modules` 文件锁，可通过 `MAGPIE_AGENTS_HOME` 重定向） → **3)** 历史兜底 `desktop-native/`。
   - 若对应 `hud-v<ver>` 返回 404，自动回退查询最新 `hud-v*` Release；国内网络可配置 `MAGPIE_HUD_GITHUB_MIRROR` 加速下载。
4. **静态官网自动部署（[`.github/workflows/pages.yml`](../.github/workflows/pages.yml)）**：
   - 推送 `main` 且改动 `docs/**` 时，自动部署 GitHub Pages 文档站点（含本手册与官网前端页面）。

---

## 2. 终端部署与离线安装（面向使用方 / 内网环境）

| 部署方式 | 适用场景 | 网络要求 | 安装入口 |
| --- | --- | --- | --- |
| **GitHub 离线整包**（推荐内网/零配置） | 隔离网络、无 npm 环境、开箱即用 | **彻底 0 联网** | 下载对应系统 `.zip` / `.tar.gz`，解压运行 `install.ps1` / `install.sh` |
| **npmjs 在线轻量安装** | 常联网环境、支持 Magpie 自动更新 | 需访问 npmjs + GitHub（可设镜像） | `magpie plugin add magpie-nest` / `magpie plugin add magpie-hud` |
| **离线 `.tgz` 导入** | 内网已有 Node/npm 私服或缓存 | 解压导入零外网 | `npm install ./magpie-nest-<ver>.tgz ./magpie-hud-<ver>.tgz` |

### 方式一：纯 GitHub 离线整包安装（零联网、内置 `fzstd` 与原生 HUD）

1. 前往 [GitHub Releases](https://github.com/hongmaple0820/magpie-plugin-pack/releases) 下载当前系统压缩包及 `SHA256SUMS.txt`：
   - Windows x64：`magpie-plugin-pack-v<ver>-win32-x64.zip`
   - macOS Apple Silicon：`magpie-plugin-pack-v<ver>-darwin-arm64.tar.gz`
   - macOS Intel x64：`magpie-plugin-pack-v<ver>-darwin-x64.tar.gz`
   - Linux x64：`magpie-plugin-pack-v<ver>-linux-x64.tar.gz`
2. （可选但推荐）校验完整性：
   ```powershell
   # Windows PowerShell
   Get-FileHash .\magpie-plugin-pack-v<ver>-win32-x64.zip -Algorithm SHA256
   ```
   ```sh
   # macOS / Linux
   sha256sum -c --ignore-missing SHA256SUMS.txt
   ```
3. 解压后运行一键安装脚本（或在 Magpie 桌面端「插件 → 添加插件」依次添加解压目录下的 `plugins/magpie-nest` 与 `plugins/magpie-hud`）：
   ```powershell
   # Windows
   powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
   ```
   ```sh
   # macOS / Linux
   chmod +x ./install.sh ./uninstall.sh && ./install.sh
   ```
4. 日常体检、无锁更新与安全卸载：
   ```powershell
   .\install.ps1 -Action status
   .\install.ps1 -Action update
   .\uninstall.ps1                    # 默认保留个人设置；加 -PurgeData 一并清除
   ```

### 方式二：npmjs 在线安装与国内加速

```powershell
magpie plugin add magpie-nest
magpie plugin add magpie-hud
```

若首次启动 `magpie-hud` 拉取 GitHub 原生二进制较慢，可配置下载镜像前缀（以 `/` 结尾）：

```powershell
$env:MAGPIE_HUD_GITHUB_MIRROR = "https://ghfast.top/"
```

---

## 3. 维护者发版前置条件与账号授权

| 检查项 | 要求与校验命令 |
| --- | --- |
| Node.js | `>= 22.0.0`（`node -v`） |
| Git 远端推送权限 | 具备 `hongmaple0820/magpie-plugin-pack` 仓库 `main` 分支与 Tag 推送权限（`git ls-remote origin refs/heads/main`） |
| npmjs 官方源授权 | **必须显式指定 `--registry=https://registry.npmjs.org/`** 绕开国内只读镜像（如 `npmmirror.com`） |
| GitHub CLI（可选） | 已安装 `gh` 并拥有 `repo`、`workflow` 权限（`gh auth status`），用于 `--wait-ci` 或验收 Release 产物 |

### 强制校验 / 登录 npmjs 官方源

由于国内开发者本机全局 `registry` 常设为淘宝镜像（`https://registry.npmmirror.com`），而镜像站**只读不可写**，请始终显式指定官方源（[`scripts/release.mjs`](../scripts/release.mjs) 已默认强制注入 `--registry=https://registry.npmjs.org/`）：

```powershell
# 查看当前 npmjs 登录账号
npm whoami --registry=https://registry.npmjs.org/

# 如未登录或 token 过期，使用浏览器 Web 授权登录
npm login --auth-type=web --registry=https://registry.npmjs.org/
```

### 校验 GitHub CLI 登录态

```powershell
gh auth status
```

确认输出包含 `Logged in to github.com` 且 scopes 含 `repo` 与 `workflow`。

---

## 4. 维护者发版操作指南

根目录已封装跨平台统一入口，底层全部调用 [`scripts/release.mjs`](../scripts/release.mjs)：
- Windows 鼠标双击一键发版：**[`release.cmd`](../release.cmd)**
- Windows PowerShell：`.\release.ps1`
- macOS / Linux / Git Bash：`./release.sh`（或 `npm run release` / `node scripts/release.mjs`）

### 发版模式与常用参数速查

| 参数 / 模式 | 说明 |
| --- | --- |
| 默认（`-Mode split` / `--mode split`） | **推荐**：全量单测 & 契约检查 → 轻量打包并在浏览器一键确认发布 npm → 推 `main` 与 `hud-v<ver>` 标签交 GitHub 云端编发 Rust 与 4 平台离线整包（别名 `ci`） |
| `-Mode github` / `--mode github` | **纯 GitHub 离线分发（不发 npm）**：跑全测后推送 `main` & `hud-v<ver>` 标签，由 GitHub 云端产出 4 平台离线整包 + `.tgz` + 二进制（别名 `github-only`、`rust-only`） |
| `-Mode npm-only` / `--mode npm-only` | 仅在本地检验、打包并跳转浏览器授权发 npm，不推 Git / 不打标签（别名 `local`） |
| `-Mode pack` / `--mode pack` | **纯演练打包**：跑全测与契约检查并输出 `dist/*.tgz`（不删除 `dist/`），不推 Git、不发 npm |
| `-Target all \| hud \| nest` | 控制发布目标（默认 `all` 同时发布两插件） |
| `-Version <x.y.z>` | 自动同步 4 处版本号（根 `package.json`、两插件 `package.json`、`Cargo.toml`）并刷新 `package-lock.json` |
| `-WaitCi` / `--wait-ci` | 推送标签后阻塞等待 GitHub Actions `hud-native.yml` 编译与离线打包完成并校验退出码 |
| `-BuildRust` / `--build-rust` | 在本地额外运行 Windows `cargo test`、`cargo build --release` 与 `--selftest-chrome`（默认跳过） |
| `-DryRun` / `--dry-run` | 完整走完测试与打包流程，但不执行 `npm publish` 与 `git push` / `git tag` |
| `-KeepDist` / `--keep-dist` | 保留临时 `dist/` 目录（默认在 `split` / `npm-only` 发布完成后自动清理） |
| `-Otp <6位数字>` / `--otp <code6>` | 非交互环境传入 2FA 动态码；在本机真实终端运行 `.\release.cmd` / `.\release.ps1` 留空即可自动跳转浏览器确认 |
| `-SkipTests` / `-SkipGit` / `-AllowDirty` | 跳过测试 / 跳过 Git 推送 / 允许工作区存在未提交改动（仅紧急补发使用） |

### 四类典型发版场景命令

> 在仓库根目录运行以下任一命令（Windows 也可传 `<仓库路径>\release.ps1` 跨目录直接执行）。

#### 场景 A：一键完整双轨发版（你只需在弹出浏览器点确认）

```powershell
# Windows：双击 release.cmd，或执行：
powershell -NoProfile -ExecutionPolicy Bypass -File .\release.ps1
```
```sh
# macOS / Linux
./release.sh --mode split
```

#### 场景 B：纯 GitHub 离线分发（彻底不碰 npmjs）

```powershell
.\release.ps1 -Mode github
# 等价 npm 脚本: npm run release:github
```
```sh
./release.sh --mode github
```

#### 场景 C：升级新版本号后发版（例如升级至 `0.3.2`）

```powershell
# 1. 先更新 plugins/magpie-hud/CHANGELOG.md，再同步 4 处版本号 + lockfile 并本地验包
.\release.ps1 -Mode pack -Version 0.3.2
git add -A
git commit -m "chore(release): bump version to 0.3.2"

# 2. 执行完整双轨发版（推送前务必保证工作区干净）
.\release.ps1 -Mode split
```

#### 场景 D：仅 JS/WebApp 热修补发 npm（不重复编发 Rust 与离线整包）

> 当仅修改 JS/WebApp 且版本未变或允许 `lib/desktop.mjs` 回退到最新可用 `hud-v*` Release 二进制时使用：

```powershell
.\release.ps1 -Mode npm-only -SkipTests
```

---

## 5. 发版前检查清单 & 发版后验收

### 发版前检查清单

- [ ] **版本号四处统一**：根 `package.json`、`plugins/magpie-hud/package.json`、`plugins/magpie-nest/package.json`、`plugins/magpie-hud/desktop-rust/Cargo.toml` 版本一致（`validateVersionSync` 自动校验）。
- [ ] **锁文件同步**：`package-lock.json` 与子包一致，无缺包冲突（`npm ci` 可干净通过）。
- [ ] **更新日志与文档到位**：`plugins/magpie-hud/CHANGELOG.md`（及渠道 README）已记录本版本变更。
- [ ] **全量测试与契约校验通过**：
  - `node --test scripts/release.test.mjs`（发版工具与离线整包构建、SHA-256、独立加载自检）
  - `npm test`（`magpie-hud` + `magpie-nest` 全套单测）
  - `npm run smoke:nest`（27 渠道离线巡检）
  - `npm --workspace=plugins/magpie-hud run check`（`honesty.mjs` 诚实性检查 + `packaging.mjs` `< 1 MB` 轻量包检验）
- [ ] **Git 工作区干净**：`git status --short` 无未提交改动或测试残留标记。

### 发版后上线验收

1. **验证 npmjs 仓库已生效**：
   - `https://registry.npmjs.org/magpie-nest/<ver>` 返回 HTTP `200`
   - `https://registry.npmjs.org/magpie-hud/<ver>` 返回 HTTP `200`
   - 命令行核验：`npm view magpie-hud version --registry=https://registry.npmjs.org/`
2. **验证 GitHub Actions 工作流全绿**：
   ```powershell
   gh run list --limit 6
   ```
   重点核查：
   - `hud-native.yml`（Tag `hud-v<ver>`）：4 个 `build` 任务（`windows-latest`、`macos-15 arm64`、`macos-15 x64`、`ubuntu-24.04`）与 `release` 任务全部 `success`。
   - `test.yml`（Branch `main` & Tag）：Ubuntu + Windows 全量单测全部 `success`。
   - `pages.yml`（若改动了 `docs/`）：官网静态站点部署 `success`。
3. **验证 GitHub Release 产物完整**：
   ```powershell
   gh release view hud-v<ver>
   ```
   确认包含以下 **12 个资产** 且 `SHA256SUMS.txt` 与实际文件完全匹配：
   - **4 平台开箱离线整包**：`magpie-plugin-pack-v<ver>-win32-x64.zip`、`magpie-plugin-pack-v<ver>-darwin-arm64.tar.gz`、`magpie-plugin-pack-v<ver>-darwin-x64.tar.gz`、`magpie-plugin-pack-v<ver>-linux-x64.tar.gz`
   - **2 份离线 `.tgz`**：`magpie-nest-<ver>.tgz`、`magpie-hud-<ver>.tgz`
   - **5 个在线按需拉取原生文件**：`magpie-hud-native.exe`、`WebView2Loader.dll`、`magpie-hud-native-darwin-arm64`、`magpie-hud-native-darwin-x64`、`magpie-hud-native-linux-x64`
   - **校验清单**：`SHA256SUMS.txt`
4. **临时 `dist/` 目录确认**：
   `split` / `npm-only` 成功后脚本默认自动清理 `dist/`；仅 `pack` 模式或传入 `-KeepDist` 时保留。

---

## 6. 实战故障排查、补发与回滚

### 1) 非交互终端执行 `npm publish` 报 `EOTP` 且 URL 被打码 `https://www.npmjs.com/auth/cli/***`

- **原因**：npm CLI 在 `!process.stdin.isTTY || !process.stdout.isTTY` 时不会等待浏览器 WebAuth 确认，而是直接抛出 `EOTP` 并将 URL 中的 authId 脱敏显示为 `***`。
- **处理**：在本机真实交互终端双击 [`release.cmd`](../release.cmd) 或运行 `.\release.ps1`（终端提示时按一次回车即会打开真实授权网页）；如必须在自动化/非交互环境执行，请传 `-Otp <6位TOTP码>`，或在 [npmjs Token 页面](https://www.npmjs.com/settings/hongmaple0820/tokens) 使用勾选 **Bypass two-factor authentication** 的 Granular Access Token。
- **幂等续发**：`scripts/release.mjs` 会先查询目标版本是否已在 npmjs 返回 `200`，若 `magpie-nest` 已发完而 `magpie-hud` 中断，重跑时会自动跳过已发布包只补发剩余包。

### 2) `npm publish` 报 `401 Unauthorized` / `403` / 推到了国内镜像

- **原因**：全局 `npm config get registry` 指向只读镜像（如 `https://registry.npmmirror.com`）。
- **处理**：使用 `.\release.ps1` 会强制注入 `--registry=https://registry.npmjs.org/`；如账号凭证过期，重新执行：
  ```powershell
  npm login --auth-type=web --registry=https://registry.npmjs.org/
  ```

### 3) GitHub Actions Job 无日志直接 `cancelled`（如 `The configuration 'macos-14-...' is not supported`）

- **原因**：GitHub 周期性下线旧版托管 Runner 镜像（如 `macos-14` 已于 2026-11 退役），会导致对应矩阵任务刚入队即被平台取消且无 step 日志。
- **排查与处理**：
  ```powershell
  # 查看 check-run 级系统报错注释
  gh api /repos/hongmaple0820/magpie-plugin-pack/check-runs/<job-database-id>/annotations
  ```
  核实后将 [`.github/workflows/hud-native.yml`](../.github/workflows/hud-native.yml) 中对应 `os:` 升级为受支持镜像（例如 `macos-15`），提交后更新 Tag 重跑。

### 4) 工作区出现未跟踪残留 `.magpie-hud-native.exe.failed` 导致发版脚本拒绝执行

- **原因**：本地或桌面测试触发失败标记文件写入且未提交进 Git。
- **处理**：确认无异常后直接删除该标记文件即可恢复干净工作区：
  ```powershell
  Remove-Item -Force plugins/magpie-hud/.magpie-hud-native.exe.failed -ErrorAction SilentlyContinue
  ```

### 5) npmjs 已发布版本不可覆盖 / 回滚策略

- **规则**：npmjs 禁止同版本号覆盖重推。
- **标准做法**：递增补丁版本号（如 `0.3.1` → `0.3.2`）重新发版；必要时使用 `npm deprecate magpie-hud@0.3.1 "请升级至 0.3.2" --registry=https://registry.npmjs.org/` 标明弃用。

### 6) GitHub Actions `hud-native.yml` 补跑或同 Tag 重发

- 偶发网络波动：
  ```powershell
  gh run list --workflow=hud-native.yml --limit 3
  gh run rerun <run-id> --failed
  ```
- 修改源码后在同一尚未对外扩散的 Tag 重新生成全部 12 个资产：
  ```powershell
  git push origin main
  git tag -f hud-v<ver>
  git push --force origin hud-v<ver>
  ```

### 7) Windows 本机 `--build-rust` 报 `.exe` 被占用

- `release.mjs` 的 `stopRepoHudProcess` 会精确停止从仓库 `desktop-rust/` 拉起的旧进程以释放文件锁，**绝不触碰宿主 `magpie.exe` / `magpie-bun.exe`**。
- 终端用户通过 npm 安装运行时固定落盘在独立版本目录 `~/.magpie-agents/bin/v<ver>/`，更新或卸载时零文件锁冲突。
