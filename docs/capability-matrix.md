# 能力矩阵（Capability Matrix）

> 作者：鸿枫 / hongmaple
> 本文件是 `magpie-plugin-pack`（含唯一桌面 HUD/灵动岛/桌宠插件 `magpie-hud`）各形态能力差异的唯一事实来源。
> 图例：`[完全支持]` ｜ `[降级可用]`（含可执行替代路径） ｜ `[不支持]`（明示原因与替代形态） ｜ `[未实现]`（已给出版本窗口）

## 1. 形态清单

| 形态 | 标识 | 运行位置与职责 | 获取方式 |
| :--- | :--- | :--- | :--- |
| Windows 桌面 HUD / 桌宠 | `desktop-win` | `magpie-hud/desktop-rust` 原生桌面悬浮 HUD（横条/刘海/竖条/圆球）与小鹊桌宠 | npm 插件按需拉取 / 本地构建 |
| macOS 桌面 HUD / 桌宠 | `desktop-macos` | 跨平台桌面引擎与 HUD 面板 | npm 插件 / 本地构建 |
| Linux 桌面 HUD / 桌宠 | `desktop-linux` | 跨平台桌面引擎与 HUD 面板 | npm 插件 / 本地构建 |
| npm 插件与 CLI | `plugin-npm` | `magpie-hud` / `magpie-nest` 等 Node.js `>=22` 插件与 MCP 工具 | npm / 宿主市场 |
| Kestrel 协议桥接 | `kestrel-bridge` | `plugins/magpie-hud/lib/kestrel-bridge.mjs` 对接本地 Kestrel · 隼枢网关（默认 `:3333`） | 内置于 `magpie-hud` |

## 2. 能力矩阵

| 能力 | desktop-win | desktop-macos | desktop-linux | plugin-npm | kestrel-bridge | 备注 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 105+ Agent 发现与 27+ 会话扫描 | [完全支持] | [完全支持] | [完全支持] | [完全支持] | [完全支持] | Kestrel 作为独立 `events` 证据源接入 |
| Kestrel 实时会话/审批/提问/用量桥接 | [完全支持] | [完全支持] | [完全支持] | [完全支持] | [完全支持] | 与 `magpie-hub-x` 共享同一模块 |
| 原生全局热键与 SAPI 离线语音 | [完全支持] | [降级可用] | [降级可用] | [不支持] | [不支持] | macOS/Linux 使用浏览器/云端转写替代 |
| 置顶 HUD（横条/刘海/竖条/圆球） | [完全支持] | [降级可用] | [降级可用] | [降级可用] | [不支持] | 无桌面二进制时降级为面板网页 |
| 物理桌宠小鹊（Pip）与双脑对话 | [完全支持] | [降级可用] | [降级可用] | [降级可用] | [不支持] | 依赖宿主 WebView 与窗口管理能力 |
| 本地额度与双口径 Token 计量 | [完全支持] | [完全支持] | [完全支持] | [完全支持] | [完全支持] | 网关账簿 + 本地转录 + Kestrel 缓存用量 |
| 外部 MCP 工具与多 Agent 消息投递 | [完全支持] | [完全支持] | [完全支持] | [完全支持] | [完全支持] | 支持向 Kestrel 会话直接投递指令 |

## 3. 降级路径登记

| 能力 | 形态 | 降级原因 | 替代路径 | 界面话术 |
| :--- | :--- | :--- | :--- | :--- |
| SAPI 离线语音识别 | `desktop-macos` / `desktop-linux` | System.Speech 为 Windows 专属接口 | 使用 Whisper / OpenAI 兼容端点或文本指令 | 「当前平台不支持系统内置 SAPI，已切换为兼容转写 API」 |
| 原生桌面 HUD 窗口 | `plugin-npm` | 离线或未下载对应平台桌面二进制 | 使用宿主内嵌面板或浏览器打开本地服务端口 | 「离线模式未下载桌面引擎，请使用面板视图」 |
| Kestrel 桥接 | `kestrel-bridge` | 本机未启动 Kestrel 网关或未配置目录 | 静默退避 8 秒，不影响其他 Agent 监控 | 「Kestrel 未在线，已保持其他 Agent 正常监控」 |

## 4. 未实现项与版本窗口

| 能力 | 形态 | 计划版本 | 追踪说明 |
| :--- | :--- | :--- | :--- |
| macOS / Linux 原生离线语音常驻后端 | `desktop-macos` / `desktop-linux` | v0.6.0 | 当前通过兼容转写 API 降级 |

## 5. 核对记录

- 2027-01-01：首版矩阵，同步记录 `magpie-hud` 新增 Kestrel · 隼枢协议桥接能力；全平台（Windows / macOS / Linux）均兼容插件层与远程端共享适配器。
- 发版前由维护者签字确认：矩阵已更新（是）。
