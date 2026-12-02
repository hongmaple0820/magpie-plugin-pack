# 鹊巢 / 鹊楼 部署与双轨发版手册（`magpie-plugin-pack`）

> 适用版本：`v0.3.1` 及以上 · 双插件协同仓库：`magpie-nest`（27 渠道） + `magpie-hud`（桌面 HUD / WebApp / 7 个 MCP 工具）

本手册面向仓库维护者，说明 **npm 本地轻量直发 + GitHub Actions 云端四平台 Rust 编发** 的双轨解耦发版架构、前置授权、标准发版步骤、上线验收及常见故障排查方法。

---

## 1. 双轨解耦架构总览

为彻底解决传统「本机全平台交叉编译慢、npm 包塞入多平台 `.exe`/二进制体积臃肿、Windows 原生进程文件锁冲突」三大痛点，自 `v0.3.1` 起仓库采用**双轨解耦发布架构**：

```text
                        ┌──────────────────────────────────────────────┐
                        │        维护者本机运行 .\release.ps1         │
                        │        （或 ./release.sh / release.mjs）     │
                        └───────────────┬──────────────┬───────────────┘
                                        │              │
          轨道 A：npm 轻量轨（10 秒内） │              │ 轨道 B：Rust 云端轨（~5 分钟）
                                        ▼              ▼
                     ┌───────────────────────┐  ┌─────────────────────────────┐
                     │ 1. 单测 & 烟雾 & 契约检查 │  │ 1. git push origin main     │
                     │ 2. npm pack -> dist/   │  │ 2. git tag hud-v<ver>       │
                     │    (HUD < 1 MB，零二进制)│  │ 3. git push origin tag      │
                     │ 3. npm publish --access│  └──────────────┬──────────────┘
                     │    public --registry=  │                 │ 触发 hud-native.yml
                     │    registry.npmjs.org  │                 ▼
                     └──────────┬────────────┘  ┌─────────────────────────────┐
                                │               │ GitHub Actions 4 平台并行构建 │
                                │               │ - win32-x64 (+WebView2Loader)│
                                │               │ - darwin-arm64               │
                                │               │ - darwin-x64                 │
                                │               │ - linux-x64                  │
                                │               │ -> 生成 SHA256SUMS.txt       │
                                │               │ -> 发布 GitHub Release       │
                                │               └──────────────┬──────────────┘
                                │                              │
                                ▼                              ▼
                 ┌────────────────────────────────────────────────────────────┐
                 │                 终端用户安装并运行 magpie-hud                │
                 │ 1. 从 npm 安装纯 JS/WebApp/MCP（无文件锁、升级秒级完成）       │
                 │ 2. lib/desktop.mjs 按 OS/Arch 从 Release 下载单平台二进制    │
                 │ 3. SHA-256 校验后存入 ~/.magpie-agents/bin/v<ver>/          │
                 │    （支持 MAGPIE_HUD_GITHUB_MIRROR 镜像；404 自动回退最新）   │
                 └────────────────────────────────────────────────────────────┘
```

### 三段核心职责边界

1. **轨道 A — npm 轻量轨（本地直发）**：
   - 仅打包纯 JS、WebApp 与 MCP 工具源码：`magpie-nest` 约 **279 KB**，`magpie-hud` 约 **402 KB**。
   - `plugins/magpie-hud/tools/check/packaging.mjs` 与 `scripts/release.mjs` 硬性校验 HUD tarball **小于 1 MB**，且禁止携带任何 `.exe` / `.dll` / `magpie-hud-native*` 二进制；同时会在独立临时目录解压执行 `import()` 自检。
2. **轨道 B — Rust 原生轨（GitHub Actions 云端编发）**：
   - `.github/workflows/hud-native.yml` 监听 `hud-v*` 标签推送（或手动 `workflow_dispatch`），在 GitHub Hosted Runners 上并行执行：
     - `windows-latest` (`x86_64-pc-windows-msvc`)：`cargo test` + `cargo build --release` → `magpie-hud-native.exe` + `WebView2Loader.dll`
     - `macos-15` (`aarch64-apple-darwin`)：`cargo test` + `cargo build --release` → `magpie-hud-native-darwin-arm64`
     - `macos-15` (`x86_64-apple-darwin`)：`cargo build --release` → `magpie-hud-native-darwin-x64`
     - `ubuntu-24.04` (`x86_64-unknown-linux-gnu`)：安装 GTK3 / WebKit2GTK 依赖后 `cargo test` + `cargo build --release` → `magpie-hud-native-linux-x64`
   - 构建结束后自动汇总并计算 `SHA256SUMS.txt`，发布 6 个产物到对应的 GitHub Release `hud-v<ver>`。
3. **运行时按需拉取与版本化缓存（`plugins/magpie-hud/lib/desktop.mjs`）**：
   - 优先级：**1)** 本地开发目录 `desktop-rust/`（`cargo build` 即编即测） → **2)** 用户缓存目录 `~/.magpie-agents/bin/v<ver>/`（可通过 `MAGPIE_AGENTS_HOME` 重定向） → **3)** 历史兜底 `desktop-native/`。
   - 均不存在时，插件后台静默拉取当前 OS/Arch 对应的单个二进制（Windows 附带 `WebView2Loader.dll`）及 `SHA256SUMS.txt`，**先验证 SHA-256 再原子落盘**，彻底避免锁住 `node_modules`。
   - 若对应 `hud-v<ver>` 尚未上传或返回 404，自动回退查询 GitHub 最新 `hud-v*` Release；国内网络环境可配置环境变量 `MAGPIE_HUD_GITHUB_MIRROR` 加速下载。

---

## 2. 发版前置条件与账号授权

发版前请确认本机环境已满足以下要求：

| 检查项 | 要求与校验命令 |
| --- | --- |
| Node.js | `>= 22.0.0`（`node -v`） |
| Git 远端推送权限 | 具备 `hongmaple0820/magpie-plugin-pack` 仓库 `main` 分支及 Tag 推送权限（`git ls-remote origin refs/heads/main`） |
| npmjs 官方源授权 | **必须显式指定 `--registry=https://registry.npmjs.org/`** 绕开国内只读镜像（如 `npmmirror.com`） |
| GitHub CLI（可选） | 已安装 `gh` 并拥有 `repo`、`workflow` 权限（`gh auth status`），用于 `--wait-ci` 或查看产物 |

### 强制校验 / 登录 npmjs 官方源

由于国内开发者本机全局 `registry` 常设为淘宝镜像（`https://registry.npmmirror.com`），而镜像站**只读不可写**，请始终带上 `--registry=https://registry.npmjs.org/`（`scripts/release.mjs` 已默认强制注入该参数）：

```powershell
# 查看当前 npmjs 登录账号
npm whoami --registry=https://registry.npmjs.org/

# 如未登录或 token 过期，执行交互式登录（支持浏览器 WebAuth）
npm login --registry=https://registry.npmjs.org/
```

### 校验 GitHub CLI 登录态（用于监听云端编译）

```powershell
gh auth status
```

确认输出包含 `Logged in to github.com` 且 scopes 含 `repo` 与 `workflow`。

---

## 3. 标准发版操作指南

根目录已封装跨平台入口脚本，底层统一调用 [`scripts/release.mjs`](../scripts/release.mjs)：
- Windows：`.\release.ps1`
- macOS / Linux / Git Bash：`./release.sh`（或直接 `node scripts/release.mjs`）

### 发版模式与常用参数速查

| 参数 / 模式 | 说明 |
| --- | --- |
| 默认（`-Mode split` / `--mode split`） | **推荐**：本地运行全测 + 轻量打包推 npmjs + 推送 `main` 与 `hud-v<ver>` 标签交由 GitHub 云端编发 Rust（别名 `ci`） |
| `-Mode npm-only` / `--mode npm-only` | 仅本地验证、打包并发布 npmjs，不推送 Git / 不打标签（别名 `local`） |
| `-Mode rust-only` / `--mode rust-only` | 仅推送 `main` 与 `hud-v<ver>` 标签触发 GitHub 云端编发 4 平台 Rust，不发 npm |
| `-Mode pack` / `--mode pack` | **纯演练打包**：运行全部测试与契约检验并产出 `dist/*.tgz`，不推 Git、不发 npm |
| `-Target all \| hud \| nest` | 控制发布目标（默认 `all` 同时发布两插件） |
| `-Version <x.y.z>` | 自动同步 4 处版本号（根 `package.json`、两插件 `package.json`、`Cargo.toml`）并刷新 `package-lock.json` |
| `-WaitCi` / `--wait-ci` | 推送标签后阻塞等待 GitHub Actions `hud-native.yml` 编译完成并检查退出码 |
| `-BuildRust` / `--build-rust` | 在本地额外运行 Windows `cargo test`、`cargo build --release` 与 `--selftest-chrome`（默认跳过以加快本地发版） |
| `-DryRun` / `--dry-run` | 完整走完测试与打包流程，但不执行 `npm publish` 与 `git push` / `git tag` |
| `-Otp <6位数字>` / `--otp <code6>` | npm 账号开启 2FA TOTP 验证时透传一次性验证码 |
| `-SkipTests` / `-SkipGit` / `-AllowDirty` | 跳过测试 / 跳过 Git 推送 / 允许工作区存在未提交改动（仅紧急补发使用） |

### 四类典型发版场景命令示例

#### 场景 A：当前版本已准备好，执行完整双轨发版（最常用）

```powershell
# Windows
.\release.ps1 -Mode split

# macOS / Linux
./release.sh --mode split
```

如需在终端内一直等到 GitHub Actions 云端 4 平台编译完成后再退出：

```powershell
.\release.ps1 -Mode split -WaitCi
```

#### 场景 B：升级新版本号后发版（例如升级至 `0.3.2`）

1. 先更新对应插件的 `CHANGELOG.md`（及必要文档）并提交；
2. 若需让脚本统一写版本号，可运行：

```powershell
# 先演练打包并同步 4 处版本号 + lockfile（DryRun 不会修改 lockfile 或推远端）
.\release.ps1 -Mode pack -Version 0.3.2
```

3. 运行 `--version 0.3.2 --mode pack` 同步版本号并刷新 `package-lock.json` 后，提交版本改动，再执行 `.\release.ps1 -Mode split`。

#### 场景 C：仅 JS/WebApp 热修，只需重发 npm（不重编 Rust 二进制）

> 当仅修改了 JS/WebApp 逻辑、未改 `desktop-rust/` 时，因为 `lib/desktop.mjs` 在 `hud-v<新版本>` 返回 404 时会自动回退最新可用的 `hud-v*` GitHub Release，可只发 npm 快速热修：

```powershell
# 仅发 magpie-hud（或 all）到 npm，不推 hud-v* 标签
.\release.ps1 -Mode npm-only -Target hud
```

#### 场景 D：仅重编或补发 GitHub 云端 4 平台 Rust 原生二进制

```powershell
.\release.ps1 -Mode rust-only
```

或者通过 GitHub Actions 手动重跑 `hud-native.yml`（`workflow_dispatch`）。

---

## 4. 发版前检查清单 & 发版后验收

### 发版前检查清单

- [ ] **版本号四处统一**：根 `package.json`、`plugins/magpie-hud/package.json`、`plugins/magpie-nest/package.json`、`plugins/magpie-hud/desktop-rust/Cargo.toml` 版本一致（`validateVersionSync` 自动校验）。
- [ ] **锁文件同步**：`package-lock.json` 与子包一致，无缺包冲突（`npm ci` 可干净通过）。
- [ ] **更新日志到位**：`plugins/magpie-hud/CHANGELOG.md`（如有渠道变动同步相关 README）已记录本版本变更。
- [ ] **全量测试与打包契约通过**：
  - `npm test`（`magpie-hud` + `magpie-nest` 全套单测）
  - `npm run smoke:nest`（27 渠道离线加载与元数据巡检）
  - `npm --workspace=plugins/magpie-hud run check`（`honesty.mjs` 诚实性检查 + `packaging.mjs` `< 1 MB` 轻量包与独立解压 `import()` 检查）
  - `node --test scripts/release.test.mjs`（发版脚本自身单测）
- [ ] **Git 工作区干净**：`git status --short` 无未提交脏文件。

### 发版后上线验收

1. **验证 npmjs 仓库已生效**：
   - `https://registry.npmjs.org/magpie-nest/<ver>` 返回 HTTP `200`
   - `https://registry.npmjs.org/magpie-hud/<ver>` 返回 HTTP `200`
   - 或命令行核验：`npm view magpie-hud version --registry=https://registry.npmjs.org/`
2. **验证 GitHub Actions 云端工作流全绿**：
   ```powershell
   gh run list --limit 6
   ```
   重点核查：
   - `hud-native.yml`（Tag `hud-v<ver>`）：Windows / macOS arm64 / macOS x64 / Linux x64 四个 `build` 任务与 `release` 任务全部 `success`。
   - `test.yml`（Branch `main`）：Ubuntu + Windows 跨平台全量测试全部 `success`。
   - `pages.yml`（若改动了 `docs/`）：静态官网部署 `success`。
3. **验证 GitHub Release 产物完整**：
   ```powershell
   gh release view hud-v<ver>
   ```
   确认 Release 页面包含以下 **6 个核心资产** 且 `SHA256SUMS.txt` 与实际文件匹配：
   - `magpie-hud-native.exe`
   - `WebView2Loader.dll`
   - `magpie-hud-native-darwin-arm64`
   - `magpie-hud-native-darwin-x64`
   - `magpie-hud-native-linux-x64`
   - `SHA256SUMS.txt`
4. **清理本地临时构建产物**：
   发版完成后可删除本地生成的 `dist/` 目录（已加入 `.gitignore`，避免占用空间）。

---

## 5. 故障排查、补发与回滚

### 1) `npm publish` 报 `401 Unauthorized` / `403` / 推到了国内镜像

- **原因**：全局 `npm config get registry` 指向只读镜像（如 `https://registry.npmmirror.com`），导致 `whoami` 或 `publish` 鉴权失败。
- **处理**：使用 `.\release.ps1` 时默认已强制带 `--registry=https://registry.npmjs.org/`；手工命令也请显式追加该参数，并重新执行 `npm login --registry=https://registry.npmjs.org/`。

### 2) npm 开启了 2FA（WebAuthn 网页确认或 OTP 动态码）

- **WebAuthn 网页授权**：npm v11 执行 `npm publish` 时可能会打印一条 `https://www.npmjs.com/auth/cli/...` 授权链接等待浏览器确认，按终端提示打开链接完成确认即可自动继续。
- **TOTP 6 位动态码（`EOTP`）**：重新执行脚本并传入 `-Otp` 参数：
  ```powershell
  .\release.ps1 -Mode split -Otp 123456
  ```
  > 注：`scripts/release.mjs` 在发布前会自动检测目标版本是否已存在于 npmjs（`HTTP 200`）；若 `magpie-nest` 已先成功发布而 `magpie-hud` 中断，重跑时会自动跳过已成功包并只补发剩余包。

### 3) 版本号已发布到 npmjs，发现缺陷如何回滚或修补

- **规则**：npmjs 一旦发布成功某版本号，**禁止覆盖同版本号重推**（24 小时后亦无法 unpublish 已有依赖版本）。
- **标准做法**：递增补丁版本号（如 `0.3.1` → `0.3.2`）修复后重新发版；必要时可用 `npm deprecate magpie-hud@0.3.1 "请升级至 0.3.2" --registry=https://registry.npmjs.org/` 标明弃用。

### 4) GitHub Actions `hud-native.yml` 某单一平台编译失败

1. 查看失败日志：
   ```powershell
   gh run list --workflow=hud-native.yml --limit 3
   gh run view <run-id> --log-failed
   ```
2. 若为 runner 网络波动导致的偶发失败，直接重跑失败任务：
   ```powershell
   gh run rerun <run-id> --failed
   ```
3. 若需要修复 Rust 代码后在同一 Tag 重新出包（仅限 Release 尚未正式对外分发时）：
   ```powershell
   git commit -m "fix(desktop-rust): ..."
   git push origin main
   git tag -d hud-v<ver>
   git push origin :refs/tags/hud-v<ver>
   .\release.ps1 -Mode rust-only
   ```

### 5) Windows 本机打包或本地 `--build-rust` 报 `.exe` 被占用

- 开发自测前先确保已关闭从仓库 `desktop-rust/` 拉起的旧 `magpie-hud-native.exe` 进程（`release.mjs` 的 `stopRepoHudProcess` 会自动精确清理该路径进程，**绝不触碰宿主 `magpie.exe` / `magpie-bun.exe`**）。
- 用户端通过 npm 安装运行时完全使用 `~/.magpie-agents/bin/v<ver>/` 独立版本化缓存目录，不会对 `node_modules` 加锁。
