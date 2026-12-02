# 鹊巢 / 鹊楼 部署、双轨发版与纯 GitHub 离线分发手册（`magpie-plugin-pack`）

> 适用版本：`v0.3.1` 及以上 · 双插件协同仓库：`magpie-nest`（27 渠道） + `magpie-hud`（桌面 HUD / WebApp / 7 个 MCP 工具）

本手册面向仓库维护者，说明 **npm 浏览器一键授权直发 + GitHub Actions 云端四平台 Rust & 纯离线整包分发** 的完整体系、命令清单、上线验收及常见故障排查方法。

---

## 1. 双轨解耦 + 纯 GitHub 离线分发架构

为同时满足「**npmjs 在线秒级轻量更新**」与「**GitHub Releases 彻底断网开箱即用**」，自 `v0.3.1` 起仓库同时支持双轨分发与纯 GitHub 离线分发：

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

### 轨道与产物分工

1. **轨道 A — npm 轻量轨（本机直发）**：
   - 仅打包纯 JS、WebApp 与 MCP 工具源码：`magpie-nest` 约 **279 KB**，`magpie-hud` 约 **402 KB**。
   - `plugins/magpie-hud/tools/check/packaging.mjs` 与 `scripts/release.mjs` 硬性校验 HUD tarball **小于 1 MB**，且禁止携带任何 `.exe` / `.dll` / `magpie-hud-native*` 二进制；同时会在独立临时目录解压执行 `import()` 自检。
2. **轨道 B — GitHub 云端 Rust + 纯离线整包轨（`.github/workflows/hud-native.yml` + `scripts/pack-offline.mjs`）**：
   - 监听 `hud-v*` 标签推送，云端并行编译 4 平台 Rust 原生桌面 HUD：
     - `windows-latest` (`x86_64-pc-windows-msvc`)：`cargo test` + `cargo build --release` → `magpie-hud-native.exe` + `WebView2Loader.dll`
     - `macos-15` (`aarch64-apple-darwin`)：`cargo test` + `cargo build --release` → `magpie-hud-native-darwin-arm64`
     - `macos-15` (`x86_64-apple-darwin`)：`cargo build --release` → `magpie-hud-native-darwin-x64`
     - `ubuntu-24.04` (`x86_64-unknown-linux-gnu`)：安装 GTK3 / WebKit2GTK 依赖后 `cargo test` + `cargo build --release` → `magpie-hud-native-linux-x64`
   - 构建完成后调用 [`scripts/pack-offline.mjs`](../scripts/pack-offline.mjs)，为 4 个平台各打包一份**开箱即用离线整包**（`magpie-plugin-pack-v<ver>-win32-x64.zip`、`darwin-arm64.tar.gz`、`darwin-x64.tar.gz`、`linux-x64.tar.gz`），其中已预装 `plugins/magpie-nest/`、`plugins/magpie-hud/node_modules/fzstd`、对应平台 Rust 二进制及安装卸载脚本，并通过独立子进程 `import()` 与 `resolveDesktopBinary()` 自检；同时在 Release 附上 `.tgz` 与全量 `SHA256SUMS.txt`（共 **12 个资产**）。
3. **运行时二进制解析优先级（`plugins/magpie-hud/lib/desktop.mjs`）**：
   - **1)** 插件同目录 `desktop-rust/`（**离线整包与本地开发命中此层，全程 0 联网**） → **2)** 用户缓存 `~/.magpie-agents/bin/v<ver>/`（在线 npm 安装自动下载单文件并验证 SHA-256 存入此目录） → **3)** 历史兜底 `desktop-native/`。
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
- Windows 鼠标双击一键发版：**[`release.cmd`](../release.cmd)**
- Windows PowerShell：`.\release.ps1`
- macOS / Linux / Git Bash：`./release.sh`（或直接 `node scripts/release.mjs`）

### 发版模式与常用参数速查

| 参数 / 模式 | 说明 |
| --- | --- |
| 默认（`-Mode split` / `--mode split`） | **推荐**：本地运行全测 + 轻量打包跳转浏览器授权发 npm + 推送 `main` 与 `hud-v<ver>` 标签交 GitHub 云端编发 Rust 与 4 平台离线包（别名 `ci`） |
| `-Mode github` / `--mode github` | **纯 GitHub 离线分发（不发 npm）**：运行全测并推送 `main` & `hud-v<ver>` 标签交 GitHub 云端产出 4 平台离线整包 + `.tgz` + 二进制（别名 `github-only`、`rust-only`） |
| `-Mode npm-only` / `--mode npm-only` | 仅本地验证、打包并跳转浏览器授权发布 npmjs，不推送 Git / 不打标签（别名 `local`） |
| `-Mode pack` / `--mode pack` | **纯演练打包**：运行全部测试与契约检验并产出 `dist/*.tgz`，不推 Git、不发 npm |
| `-Target all \| hud \| nest` | 控制发布目标（默认 `all` 同时发布两插件） |
| `-Version <x.y.z>` | 自动同步 4 处版本号（根 `package.json`、两插件 `package.json`、`Cargo.toml`）并刷新 `package-lock.json` |
| `-WaitCi` / `--wait-ci` | 推送标签后阻塞等待 GitHub Actions `hud-native.yml` 编译与离线打包完成并检查退出码 |
| `-BuildRust` / `--build-rust` | 在本地额外运行 Windows `cargo test`、`cargo build --release` 与 `--selftest-chrome`（默认跳过以加快本地发版） |
| `-DryRun` / `--dry-run` | 完整走完测试与打包流程，但不执行 `npm publish` 与 `git push` / `git tag` |
| `-KeepDist` / `--keep-dist` | 保留临时 `dist/` 目录（默认发布成功后自动清理） |
| `-Otp <6位数字>` / `--otp <code6>` | 非交互环境传入 2FA 动态码；在本机交互终端运行 `.\release.cmd` 或 `.\release.ps1` 留空即可直接跳转浏览器确认 |
| `-SkipTests` / `-SkipGit` / `-AllowDirty` | 跳过测试 / 跳过 Git 推送 / 允许工作区存在未提交改动（仅紧急补发使用） |

### 四类典型发版场景命令示例

#### 场景 A：一键完整双轨发版（你只需在弹出浏览器中点确认授权）

```powershell
# 方式 1：直接双击根目录 release.cmd（无需手敲任何参数）

# 方式 2：在任意 PowerShell 直接执行完整绝对路径命令
powershell -NoProfile -ExecutionPolicy Bypass -File E:\project\maple\magpie-plugin-pack\release.ps1
```

> 运行后：脚本自动跑完测试与打包，遇到 npm 两步验证时终端会提示「按回车打开浏览器」，在浏览器点确认授权后自动完成 `magpie-nest` + `magpie-hud` 上传，随后自动推 `main` 与 `hud-v<ver>` 标签交由 GitHub 云端编发 Rust 与 4 平台离线包。

#### 场景 B：纯 GitHub 离线分发（彻底不碰 npmjs）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File E:\project\maple\magpie-plugin-pack\release.ps1 -Mode github
```

#### 场景 C：升级新版本号后发版（例如升级至 `0.3.2`）

```powershell
# 1. 更新 plugins/magpie-hud/CHANGELOG.md 后，同步 4 处版本号 + lockfile 并本地打包验证
.\release.ps1 -Mode pack -Version 0.3.2
git add -A && git commit -m "chore(release): bump to 0.3.2"

# 2. 执行完整双轨发版（或双轨先推 GitHub 再浏览器确认 npm）
.\release.ps1 -Mode split
```

#### 场景 D：仅 JS/WebApp 补发 npm，不重复编 Rust 与离线包

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File E:\project\maple\magpie-plugin-pack\release.ps1 -Mode npm-only -SkipTests
```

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
   确认 Release 页面包含以下 **12 个核心资产** 且 `SHA256SUMS.txt` 与实际文件匹配：
   - **4 平台开箱离线整包**：
     - `magpie-plugin-pack-v<ver>-win32-x64.zip`
     - `magpie-plugin-pack-v<ver>-darwin-arm64.tar.gz`
     - `magpie-plugin-pack-v<ver>-darwin-x64.tar.gz`
     - `magpie-plugin-pack-v<ver>-linux-x64.tar.gz`
   - **2 份离线 `.tgz`**：`magpie-nest-<ver>.tgz`、`magpie-hud-<ver>.tgz`
   - **5 个在线按需拉取原生文件**：`magpie-hud-native.exe`、`WebView2Loader.dll`、`magpie-hud-native-darwin-arm64`、`magpie-hud-native-darwin-x64`、`magpie-hud-native-linux-x64`
   - **校验清单**：`SHA256SUMS.txt`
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
