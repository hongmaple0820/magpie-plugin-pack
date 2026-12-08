# 鹊枢（Magpie Deck）全景产品与技术架构蓝图 v1.0

| 元数据项 | 规范定稿值 |
| :--- | :--- |
| **文档状态** | 定稿蓝图（Blueprint v1.0） |
| **目标仓库形态** | 独立旗舰 Monorepo（`magpie-deck`） + `magpie-hud` 薄桥接双栖演进 |
| **作者与官网** | **鸿枫 / hongmaple** · https://scale-os.hongmaple.top/ |
| **商业授权与交流** | 商业授权邮箱：`2496155694@qq.com` · 技术交流 QQ 群：`628043364`（仅限技术交流） |
| **许可基线** | `maple-strike` 开源规范（Community License v1.0：PolyForm Noncommercial 1.0.0 + Part II） |

> [!IMPORTANT]
> 本蓝图已锁定 9 项核心产品与架构决策：新建独立多端主仓并将 [plugins/magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs) 演进为薄桥接插件；采用 **Node.js 22+ TS 微内核守护进程 + Rust（Tauri 2 / tao + wry）原生壳**；严守「**绝不触碰 Agent 配置、API Key 与模型供应商**」底线，在此前提下以懒加载内置插件完整对齐 T3 Code 工作台能力；通过 Tailscale / mDNS / 隧道实现去中心化 P2P 多 PC 对等网格；移动端采用 React Native 并配合「**通用通知动作桥 + 厂商原生微应用**」双层手环适配；多桌宠采用单屏透明舞台 + 零大模型台词导演；IM 总线合规覆盖微信（企微/客服 + 隔离网关）、QQ（官方/OneBot v11）、B站（私信 + 直播 OBS 剧场）。

---

## 第 1 章：执行摘要与产品愿景（Executive Summary）

### 1.1 一句话定义与核心定位

**鹊枢（Magpie Deck）** 是一套面向多设备极客与 AI 原生开发者的 **跨端多 Agent 实时指挥甲板、桌面灵动 HUD 与多桌宠具身协作系统**。它把散落在多台 PC（家用台式机、公司工作站、云端开发机）与多款编码工具（Claude Code、Codex、DeepSeek Harness、Antigravity、OpenCode、Cursor 等）中的 AI 编程会话，收束到同一个低打扰、可证伪、高响应的统一控制面中——**在桌面上、在口袋里、在手腕上、在微信/QQ/B站里**，随时掌控所有 Agent 的脉搏并作出关键裁决。

### 1.2 三大核心价值支柱（The Golden Triangle）

1. **桌面环境层（0 秒扫视与无感交互）**
   - **四态灵动 HUD**：延续并升级 [magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/lib/settings.mjs) 的 `bar`（顶部灵动药丸）、`notch`（刘海双翼融合）、`orb`（双半环额度星体）与 `dock`（侧边磁吸竖条），在 0.5 秒余光内呈现全局会话状态、多源仲裁额度水位、Token/等值花费与官方重置雷达。
   - **多桌宠协作舞台**：升级单只「小鹊」为「主宠管家 + 活跃 Agent 伙伴编队（2–6 只）」同屏协作舞台。Agent 互相传话时折纸飞机飞递，需要审批时跳脚举牌，平时碰撞 Q 弹、零大模型消耗情景互动。
   - **毫秒级窗口直达与无失焦审批**：点击卡片即精准唤醒并前置原 IDE（VS Code / Cursor / Antigravity）或终端标签页（Windows Terminal / WezTerm / tmux）；按住 `Alt+1..9` 直接在当前编码焦点不丢失的前提下完成高/低风险审批。

2. **跨端远程与穿戴层（全场景随行接力）**
   - **去中心化 P2P 多 PC 网格**：原生识别本机 Tailscale（如 Windows `C:\Program Files\Tailscale\tailscale.exe`）与局域网 mDNS，并兼容 EasyTier / ZeroTier / WireGuard / FRP 隧道，零云端中转服务器成本即可从手机或主控 PC 统筹多台机器上的 Agent。
   - **React Native 移动驾驶舱**：与服务端共享 TypeScript 契约与状态同步引擎，出门在外随时查看实时转录流、浏览 Git Diff、操作终端或新建任务。
   - **全厂商智能手环/手表双层适配**：用第 1 层原生富通知动作覆盖小米、华为、OPPO、vivo、荣耀、一加、魅族等 95%+ 手环的抬腕告警与快捷回复；用第 2 层穿戴微应用插件为小米 Vela（小米手环 8 Pro / 9 / 10）、华为 Wear Engine、Apple Watch、Wear OS 与 Zepp OS 提供独立看盘、点按审批与语音下发能力。
   - **IM Bot 全局接管**：通过企微/微信客服（个人微信直连零封号）、QQ 官方 Bot / OneBot v11 与 B站私信/直播弹幕，将高频状态巡检与紧急审批无缝融入日常聊天软件。

3. **深度控制层（对标 T3 Code 且严守配置边界）**
   - **「双零干涉」铁律**：**绝不接管、修改或托管任何 Agent 的模型供应商、API Key、Prompt 模板或网关路由**。用户原本用什么 CLI、登录什么官方订阅或 Magpie 网关，鹊枢就原封不动复用其本地运行环境。
   - **T3 Code 级按需工作台**：以懒加载内置插件形式按需提供**项目文件树与流式 Diff 审查、基于隐藏 Git Ref 的每轮检查点快照（Turn-End Checkpoints）无损回滚、Git Worktree 并发隔离舱与远程 PTY 交互终端**——不用时不占内存，用时具备完整工程指挥力。

### 1.3 与现有 Magpie 生态的双栖关系

```text
[鹊巢 magpie-nest]  ── 27 家网页/IDE 渠道接入 + RiskGuard v2（负责「模型供给与渠道」）
        │
        ▼
[宿主 Magpie / 各独立 Agent CLI] ── 本地会话执行与转录产出（负责「干活」）
        │
        ├─(若已安装独立端)──▶ [鹊枢 magpie-deckd] ◀──▶ PC HUD / 多桌宠 / T3工作台 / 手机 / 手环 / IM
        │                        ▲
        └─(插件层薄桥接)─────────┴── [鹊楼 magpie-hud v1.x]（探测到 daemon.lock 即直连复用；未装则降级内嵌 @magpie-deck/core）
```

> [!NOTE]
> 对存量 Magpie 插件用户而言，未来升级 `magpie-hud` 不改变任何使用习惯；一旦在本机安装独立软件「鹊枢（Magpie Deck）」，`magpie-hud` 会自动退化为轻量化桥接层，避免两套扫描器同时读写本地转录文件导致双倍 CPU 与磁盘 IO 消耗。

---

## 第 2 章：七大参考标杆项目深度拆解与合规取舍矩阵

在正式定型架构前，我们系统调研并比对了工作区内既有资产及 6 个外部参考项目，形成严格的「吸收—舍弃—合规」三元决策矩阵：

| 参考项目 | 许可证 | 核心架构与强项 | 本蓝图吸收机制 | 明确舍弃 / 规避项 | 合规处理策略 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **[magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs)** | Community License | DSH 事件折叠真值模型、多源额度仲裁、`intel` 重置雷达、10 个 MCP 工具、`tao+wry` Rust 原生壳 | 完整继承真值模型（`source.kind` 闭集）、额度仲裁器、10 个 MCP 工具契约与 Win32 无边框窗口实践 | 舍弃单窗单桌宠耦合、纯 Loopback 无鉴权设计及 13h 长跑内存膨胀隐患 | 自有资产直接重构演进为 `@magpie-deck/core` 与薄桥接插件 |
| **Antigravity `Swarm` (`swarm_board`)** | 内置参考 | `needs_you > working > waiting_on > parked` 注意力排序、`board.jsonl` `@mention` 图回放、蜂后/工蜂隐喻、`NarratorFrameHost` 沙箱 | 吸收注意力排序、多机 `<identity>@<host>` 徽标、蜂群协作视觉语言及 `sandbox="allow-scripts"` + `userActivation` UI 槽安全模型 | 舍弃绑定特定 IDE 内部 `brain/` 目录路径的强耦合假定 | 抽象为通用协作事件总线与第三方插件安全 UI 宿主规范 |
| **`agent-hud-open`** | Apache-2.0 | Rust 多 Crate 分层、27+ 客户端 `PerOs` 能力矩阵、CI 诚实检查、纸飞机跨会话传话、10 轮熔断、Apple Watch 语音建任务 | 吸收能力矩阵声明、纸飞机可视化与 10 轮防循环熔断、Watch 语音触发链路与 CI 边界检查脚本 | 舍弃全 Rust 重内核（不利于 JS 插件热插拔）、每屏独立 Tauri WebView（每屏 70–170MB 内存）及 iCloud 单生态同步 | 遵循 Apache-2.0 声明并保留致谢，核心协议以 TS 重写 |
| **`t3code`** | MIT | `Orchestrator -> EventSink -> EffectWorker`、持久 `environmentId`、URL Fragment 配对密钥、隐藏 Git Ref 检查点、RN 移动端共享 `client-runtime` | 吸收事件溯源单事务提交、隐藏 Git Ref 检查点、防降级远程安全规则、`contracts + client-runtime` 跨端共享设计 | 舍弃其内置 Provider 模型配置界面与 Electron 大体积壳 | 遵循 MIT 许可，借力其服务端编排与远端配对安全架构 |
| **`usage-float`** | MIT | LiteLLM 历史快照计价（`Exact/Backfilled/Approximate`）、Claude `/usage` 无痕探针、双半环悬浮球 | 吸收事件时刻不可变计价快照、`/usage` 与状态栏双源互补、高信息密度双半环 Orb | 舍弃仅支持 macOS/双客户端的窄适配面与硬编码公网探测 | 遵循 MIT 许可，并入 `@magpie-deck/usage-ledger` |
| **`dsh-pet`** | 参考交互 | 提示词->视频->VP9-Alpha 管线、多宠物理碰撞甩抛、工具转口语化气泡、对外开放控制 API | 吸收 `PetPack` 透明视频/序列帧双轨管线、Q 弹物理与相互碰撞、口语化工具播报、第三方插件嘴替 API | 舍弃多只独立 Electron 透明进程（内存过大）与特定宿主 Cordis 强绑定 | 整合为单屏单舞台多宠物物理引擎 |
| **`Coopanion`** | **AGPL-3.0** | 鼠标租约穿透（`Mouse Lease`）、Windows `AttachThreadInput` 借键、全屏变淡、空间左右声道音效、OBS 透明源 | **仅黑盒借鉴交互理念**：智能点击穿透租约、全屏避让变淡、空间声道映射与 OBS 浏览器舞台 | **严禁**复制其任何源码、Cortico 框架、提示词或美术/音频资产 | **严格洁净室黑盒重写**，独立实现 Win32/Web 交互机制 |
| **`wechat-download-api`** | **AGPL-3.0** | **事实澄清**：实为公众号文章抓取与 RSS/多格式导出服务（非个人微信聊天协议），含 TLS 指纹与三层限频 | **仅黑盒借鉴**其反风控三层限频、凭证过期 24h/6h Webhook 预警思路，用于可选公众号情报订阅插件 | 不将其当作微信聊天 IM 通道（职责错位），不复用其 Python FastAPI 代码 | **严格洁净室实现**，剥离至可选 `@plugin/intel-mp-rss` |

---

## 第 3 章：六大角色全景深度剖析（Six-Perspective Deep Dive）

### 3.1 CEO 视角：战略卡位、护城河与商业化飞轮

1. **为什么不做模型网关与 IDE，而做「通用 Agent 控制面」？**
   - 模型路由（Magpie / OneAPI / OpenRouter）与 AI 编辑器（Cursor / Antigravity / Windsurf）均已进入巨头与重资产竞争区；但真实开发者的桌面正变得高度碎片化——**同一台电脑上可能同时运行着 Claude Code 终端、Codex App、Antigravity 与 DeepSeek Harness**，甚至横跨家里与公司的多台机器。
   - **绝不碰模型配置与 API Key** 是最高明的战略减法：消除用户最敏感的凭证信任顾虑，零安全背锅风险，让「鹊枢」成为任何 AI 编码工具链上**中立、轻量、零侵入的「指挥官仪表盘 + 情感化伴侣」**。
2. **双引擎增长飞轮（Growth Flywheel）**
   - **视觉与硬件破圈飞轮**：两条极具自发传播力的社交媒体内容主线——①「桌面养了一群对应不同 AI Agent 的小宠物，写代码时互相扔纸飞机、卡住时集体举牌抗议、还能连进 B站直播间让水友发弹幕喂食」；②「花一两百元的小米/华为手环在地铁上震动三下，抬腕点批准，家里 4090 台式机上的 Claude 继续跑单元测试」。
   - **插件长尾飞轮**：把桌面组件、Agent 适配器、IM 渠道、手环微端与桌宠皮肤全部标准插件化，创作者只需写几十行 JS 或打包 `PetPack` 即可上架生态市场。
3. **开源与商业化闭环（对齐 `maple-strike` 规范）**
   - 个人开发者与学术研究通过 **Community License v1.0（PolyForm Noncommercial 1.0.0）** 免费获得全部核心能力，快速积累装机量与社区口碑。
   - 企业研发团队与商业机构（如要求内部审计留痕、私有化多人协同审批看板、企业微信组织架构权限绑定、集中设备密钥吊销与定制 OEM 桌宠形象）通过邮箱 `2496155694@qq.com` 或官网 `https://scale-os.hongmaple.top/` 购买商业授权。

### 3.2 高级产品经理视角：核心用户旅程与防膨胀铁律

#### 四大高频黄金用户闭环

1. **桌面伴随流（Coding Flow · 0 秒打断）**
   - 场景：用户在 IDE 全神贯注编码，后台 3 个 Agent 在跑重构与测试。
   - 体验：HUD 自动触发「心流护盾」收窄贴边；小鹊与 Claude 分身静静趴在右下角敲迷你键盘。突然 Codex 需要执行 `rm -rf dist && npm test`，桌宠头顶亮起琥珀感叹号并轻响木鱼音；用户无需切窗口，看一眼悬浮条风险徽标 `LOW`，按下全局热键 `Alt+1` 批复放行，代码思路零中断。
2. **离席漫游流（Away Flow · 口袋与手腕接力）**
   - 场景：用户离开电脑去吃饭或通勤，电脑仍挂着长时任务。
   - 体验：手机后台网格服务保持 Tailscale 低功耗长连；任务完成或触发 `HIGH` 级变更审批时，手环按特定摩斯震动节律提醒（2 短 1 长）。低风险测试确认直接在小米/华为手环点「批准一次」；遇到高危命令手环主动锁止按钮并提示「请用手机查看 Diff」，用户掏出手机 React Native 客户端看清 12 行代码变更后通过生物识别（指纹/面容）放行，或直接发一段语音追问。
3. **跨机多节点统筹流（Multi-Rig Command）**
   - 场景：开发者在客厅轻薄本上连接卧室 GPU 主机和公司 Linux 服务器。
   - 体验：通过 Tailscale 自动扫描出 3 台主机，笔记本 HUD 顶部以彩色主机胶囊 `[MacBook] [Home-4090] [Office-Ubuntu]` 聚合全部会话；可直接从笔记本面板唤醒公司机器的 Git Worktree 新建一个 Codex 修复分支，并用内嵌终端盯住编译日志。
4. **IM 兜底与直播联动流（Chat & Stream）**
   - 场景：手机省电策略杀了后台 App，或用户在 B站开直播写代码。
   - 体验：企业微信机器人秒推结构化审批卡片，回复 `#1` 即刻生效；直播时开启「直播脱敏模式」，自动模糊项目目录名、API 账单与个人账号，并将多桌宠透明舞台直接作为 OBS 浏览器源叠加，观众发送特定弹幕可给桌宠投喂虚拟小鱼干（不干扰后台 Agent 工作）。

#### 「三做三不做」产品边界铁律

| 坚持要做（Must Do） | 坚决不做（Strict Non-Goals） |
| :--- | :--- |
| **真值可证伪**：每个 `running/waiting` 必须追溯到事件/Tap/签到/转录证据；仅有 `mtime` 一律诚实标为 `unknown` | **不假装全知**：绝不靠「文件 3 分钟前改过」硬猜正在运行，绝不把无价格表模型显示成 `$0.00` |
| **零侵入复用环境**：读取本机既有 CLI 认证与项目目录，提供完整 T3 工作台控制力 | **绝不触碰供应配置**：不存 API Key、不改 `~/.claude/settings` 供应商、不劫持大模型路由 |
| **微内核按需懒加载**：默认只启真值引擎与 HUD/桌宠，工作台/IM/手环按插件按需拉起 | **不做臃肿全家桶**：不默认常驻 500MB Electron 进程，不为每块屏幕塞入重型 WebView |

### 3.3 高级系统架构师视角：整体分层、双栖桥接与审批栅栏

#### 全局系统架构图

```mermaid
flowchart TB
    subgraph Surfaces["多端表现层 (Surfaces)"]
        S1["桌面 Rust 原生舞台壳 (Tauri 2 / tao + wry)"]
        S2["Web 驾驶舱 (Cockpit SPA / OBS 透明源)"]
        S3["移动端 App (React Native + Nitro)"]
        S4["穿戴设备 (通用富通知 / Vela / Harmony / WatchOS)"]
        S5["IM 渠道 (企业微信 / QQ OneBot / B站)"]
    end

    subgraph Kernel["Node.js 22+ 极简微内核 (magpie-deckd)"]
        K1["TruthEngine 状态真值与转录增量引擎"]
        K2["ApprovalGate 跨端幂等审批闸与风险分类器"]
        K3["UsageLedger 多源额度仲裁与快照计价账本"]
        K4["MeshNode P2P 加密网格 (Tailscale / mDNS / Tunnel)"]
        K5["PluginHost 双级隔离插件调度器"]
        K6["node:sqlite WAL 持久化与事件总线"]
    end

    subgraph Plugins["按需懒加载插件层 (Builtin Workers & Community Sandboxes)"]
        P1["@builtin/hud-stage (HUD四态 + 多桌宠导演)"]
        P2["@builtin/t3-workbench (Diff / Git Ref快照 / Worktree / PTY)"]
        P3["@builtin/im-bus (企微 / QQ / B站接入)"]
        P4["@builtin/wearable-bridge (手环双层通信压缩桥)"]
        P5["@community/* (受限子进程 + 沙箱 UI 槽)"]
    end

    subgraph Bridges["本机 Agent 与外部生态"]
        B1["magpie-hud 薄桥接插件 (检测 daemon.lock 自动复用)"]
        B2["本地 27+ Coding Agents (DSH / Claude / Codex / AGY / OpenCode)"]
    end

    Surfaces <-->|"WS/SSE + Ed25519 Mesh"| K4
    K4 <--> K1
    K4 <--> K2
    K1 <--> K6
    K2 <--> K6
    K3 <--> K6
    K5 <-->|"Worker IPC / Sandbox RPC"| Plugins
    Kernel <--> K5
    B1 <-->|"本地 IPC Token 直连"| Kernel
    B2 <-->|"Hook / 转录尾扫 / CLI"| K1
    B2 <-->|"Ask 队列 / PTY"| K2
```

#### 双栖桥接机制（Standalone `magpie-deckd` ↔ `magpie-hud` Thin Plugin）

为彻底消除独立软件与 Magpie 插件双开时的资源争抢与端口冲突，定义标准锁文件发现协议 `~/.magpie-deck/daemon.lock`：

```json
{
  "version": 1,
  "pid": 24816,
  "environmentId": "env_9f4c2a7b1e8d",
  "hostName": "WORKSTATION-4090",
  "httpPort": 3477,
  "wsPort": 3478,
  "ipcPipe": "\\\\.\\pipe\\magpie-deck-ipc",
  "tokenHash": "sha256:...",
  "capabilities": ["truth-v2", "multi-pet", "t3-workbench", "mesh-p2p"],
  "startedAt": 1796582400000
}
```

- **场景 A（已运行独立端）**：Magpie 启动加载 [plugins/magpie-hud/index.mjs](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs) 时，先探测 `daemon.lock` 并校验进程存活与本地管道握手。探测成功后，插件**跳过内部扫描器与桌面壳拉起**，仅将 `magpie.page` 与 10 个 MCP 工具（`list_sessions` 等）作为零拷贝代理转发至 `magpie-deckd`。
- **场景 B（仅安装插件，未装独立端）**：未检测到存活锁文件时，`magpie-hud` 无缝回退至内嵌 `@magpie-deck/core` 单机模式运行，保证零配置开箱体验不变。

### 3.4 高级开发工程师视角：四大硬核工程攻坚手册

#### 攻坚 1：每屏单透明舞台的像素级穿透与「零失焦」1–9 审批键租约

- **避免多窗内存爆炸**：`agent-hud-open` 每屏 WebView 占用 70–170MB，而多桌宠若每只宠开一个透明窗口则会再乘以 5 倍。本方案采用 **「每显示器至多 1 个全工作区透明舞台窗（含 HUD 与全部桌宠）」**，内部用 HTML5/SVG 图层合成渲染；空闲时暂停 `requestAnimationFrame`，GPU/CPU 趋近于 0。
- **精细碰撞盒鼠标穿透（Hitbox Leasing）**：
  - 平时窗口默认开启穿透（Windows `WS_EX_LAYERED | WS_EX_TRANSPARENT`；macOS `NSWindow.ignoresMouseEvents = true`；Linux X11 `XShapeCombineRectangles` 空区域）。
  - 前端舞台仅在元素发生位移/显隐变化时计算紧凑边界矩形列表 `HitRect[]`（例如 `[HUD条矩形, 小鹊身体矩形, 气泡矩形]`）通过 IPC 同步给 Rust 壳；Rust 壳每 `32ms` 检查一次系统全局光标坐标（Windows `GetCursorPos`），仅当光标落入任一 `HitRect` 内或用户按住「临时解锁键（默认右 Ctrl）」时瞬时解除穿透，移出后防抖 `180ms` 恢复穿透。
- **不抢主窗焦点的全局快批快捷键**：
  - 借鉴「借用输入不抢窗」理念，优先采用**非激活型无焦点窗口标记（`WS_EX_NOACTIVATE`）**配合全局组合热键（如 `Alt+1` 批准首个待处理卡、`Alt+2` 拒绝、`Alt+Shift+1` 始终允许），用户无需离开 VS Code / JetBrains 光标即可完成批复；仅当用户主动点击气泡内文本框打字回复时才临时允许窗口获取焦点，回车发送后调用 `SetForegroundWindow` 精准交还原窗口句柄。

#### 攻坚 2：跨 IDE 与多终端「毫秒级跳回原会话」策略链

实现 `WindowJumpResolver` 三级精准定位引擎（替换传统只能粗略拉起 exe 的做法）：

1. **IDE 类（VS Code / Cursor / Antigravity / Trae / Windsurf）**：
   - 从会话元数据读取 `projectPath` 与目标文件 `activeFile`；优先检索窗口句柄中标题包含项目目录名的顶级窗口并前置；若未命中或跨工作区，通过 `code --reuse-window <projectPath>` 或 URI Scheme 安全唤起（加注 Win32 `AllowSetForegroundWindow` 突破后台限制）。
2. **终端托管类（Claude Code / Codex / OpenCode / DSH CLI）**：
   - 向上追溯会话进程的父进程链（Windows 使用 `CreateToolhelp32Snapshot`，Unix 读取 `/proc/<pid>/stat`）直至识别宿主终端（`WindowsTerminal.exe`、`wezterm-gui.exe`、`Alacritty`、`iTerm2`、`tmux`）。
   - 若在 `tmux` / `WezTerm` 内，直接发控制命令（`tmux select-window` / `wezterm cli activate-pane`）切到精准分屏后再前置宿主终端窗口。
3. **跨机会话保护**：若该会话归属远端 PC 节点（`nodeId !== localNodeId`），面板点击「跳转」不会报错，而是提示「该会话位于 `[Home-4090]`，是否打开远程控制台或嵌入终端直连？」并无缝转入该会话的 PTY/转录实时流。

#### 攻坚 3：T3 Code 级无污染 Git Checkpoints 与隔离 PTY

- **隐藏引用 Git 快照（Zero-Pollution Checkpoints）**：
  - 每当一个 Turn 结束，异步 `EffectWorker` 在独立临时索引文件 `GIT_INDEX_FILE=.git/magpie-deck-tmp-idx.<pid>` 中执行 `git read-tree HEAD` → `git add -A` → `git write-tree` → `git commit-tree`，最后更新隐藏引用 `refs/magpie-deck/checkpoints/<sessionId>/<turnSeq>`。
  - **绝对收益**：完整记录含未追踪文件与未暂存修改在内的精确代码状态，同时**完全不干扰用户自己的 `.git/index` 暂存区与 `git log` 提交历史**。回滚前先校验目标 Agent 是否处于空闲态，避免文件被回滚而模型上下文错乱。
- **隔离 PTY 终端子进程**：使用独立 Worker 托管 `node-pty`，每个终端维护 `2MB` 环形历史输出字节缓冲（RingBuffer）；移动端重连时仅传输增量游标（`sinceByteOffset`），弱网环境下不重传整屏。

#### 攻坚 4：72 小时零泄漏长稳浸泡规范

吸取此前 [magpie-hud v7 规划文档](file:///e:/project/maple/magpie-plugin-pack/docs/magpie-hud-v7-plan.md) 复盘的 13h 浸泡内存涨至 683MB 教训，制定硬性开发守则：
- **严禁无界数组累加**：所有延迟统计、日志缓冲与动画历史必须使用固定容量环形缓冲区（`Float64Array` / `RingBuffer(512)`）。
- **大转录文件流式尾部游标扫描**：基于 `{ inode, size, offset, partialLine }` 书签仅 `fs.read` 新增字节，禁止对几十 MB 的 JSONL 文件全量 `readFileSync`。
- **SQLite WAL 定时截断**：每 30 分钟执行一次 `PRAGMA wal_checkpoint(TRUNCATE)` 并限制事件回放窗（7 天热数据，过期自动归档聚合为日统计）。

### 3.5 高级 UI/UX 设计师视角：注意力经济学与多形态微屏规范

1. **三级注意力预算模型（Attention Budget）**
   - **L0 心流态（Ambient）**：HUD 透明度降至 `0.62` 并可自动半隐吸边，桌宠静音静默工作，绝不弹出强模态。
   - **L1 扫视态（Glanceable）**：任务完成或额度跨过 70%/90% 阈值时，呼吸光晕温和切换琥珀/珊瑚色，桌面角落飘出 3 秒热敏状态胶囊。
   - **L2 裁决态（Actionable）**：阻塞型审批或提问到达时，对应桌宠跳动并举起风险牌，HUD 展开单卡片，手机端推送高优先级通知，手环按预设节律震动。
2. **多桌宠群像排版与防遮挡算法**
   - 屏幕底边按工作区划分「1D 活动轨道」，主宠「小鹊」尺度为 `1.0x`（默认 `84px`），活跃 Agent 分身尺度为 `0.82x`（默认 `68px`）。
   - 采用一维排斥力场（最小间距 `96px`）：当气泡弹出时动态将相邻桌宠的水平锚点向外微推 `40px`，保证**任何两只桌宠的台词气泡永不互相重叠遮挡**。
3. **手环「3 秒一瞥」微屏视觉规范**
   - **纯黑 OLED 省电基底**（`#000000`）+ 高对比度语义顶条（`#EF4444` 高危、`#F59E0B` 待批、`#10B981` 运行中）。
   - **超大触控安全区**：在小米手环 8/9/10 等窄长跑道屏（如 `192×490`）上，核心操作按钮高度不低于 `72px`、主文字不小于 `22px`；高危命令彻底禁用腕上「一键批准」按钮，防止袖口或误触滑屏导致删库。

### 3.6 核心终端用户视角：四类典型用户真实收益

- **多机极客开发者**：笔记本上同时看清家里 4090、公司主机、云服务器的 8 个 Agent 状态，不再为了找哪个终端在等回车而切 20 次 `Alt+Tab`。
- **高频移动的 Tech Lead**：开会、通勤、健身时手环一震即可知道「测试跑过了，等待 `git commit` 审批」，低风险顺手抬腕点过，复杂分歧拿出手机看高亮 Diff 直接打字纠正。
- **B站编码主播与效率玩家**：多只桌宠对应不同大模型 Agent 同台干活、互相递信，一键打开 OBS 脱敏舞台，既能作为个人桌面精神陪伴，又能成为直播间极具辨识度的交互奇观。
- **Magpie 老插件用户**：零迁移成本——原有 `magpie-hud` 的额度账本、历史统计与设置项 100% 自动迁移继承。

---

## 第 4 章：核心子系统技术方案详述（Core Subsystems Specification）

### 4.1 极简微内核与双级隔离插件系统（Microkernel & Dual-Tier Plugin Host）

微内核 `@magpie-deck/daemon` 本身保持极小体积与稳定接口，除 **5 大核心域（`TruthEngine`、`MeshNode`、`ApprovalGate`、`UsageLedger`、`PluginHost`）** 外，所有上层功能均通过标准插件契约声明与挂载。

#### 插件清单与能力契约（`DeckPluginManifest`）

```ts
export type PluginTier = "builtin-worker" | "community-sandbox";

export type PluginPermission =
  | "sessions:read"
  | "sessions:control"       // 新建/中断/传话
  | "approvals:read"
  | "approvals:decide"       // 仅官方/用户显式授权插件可拥有
  | "workspace:read"
  | "workspace:git-mutate"   // 仅 t3-workbench 拥有
  | "pty:spawn"
  | "network:outbound"       // 声明目标域名白名单
  | "pet:stage-control"      // 控制桌宠说话/动画
  | "ui:panel-slot";         // 注入沙箱化 iframe 面板

export interface DeckPluginManifest {
  id: string;                // 如 "@builtin/im-bus" 或 "community-feishu-bot"
  name: { en: string; zh: string };
  version: string;
  tier: PluginTier;
  main: string;
  activationEvents: string[]; // 如 ["onStartup"] | ["onView:workbench"] | ["onChannel:qq"]
  permissions: PluginPermission[];
  allowedHosts?: string[];    // 仅当包含 network:outbound 时生效
  contributes?: {
    agents?: string[];
    imChannels?: string[];
    wearables?: string[];
    petPacks?: string[];
    hudWidgets?: string[];
    cockpitTabs?: Array<{ id: string; title: { en: string; zh: string }; entry: string }>;
  };
}
```

#### 标准内置插件懒加载矩阵

| 插件 ID | 所属功能域 | 隔离级别 | 激活时机（Lazy Activation） | 预估内存上限 |
| :--- | :--- | :--- | :--- | :--- |
| `@builtin/agent-scanners` | 27+ 本地 Agent 转录扫描与 Hook 桥接 | `builtin-worker` | `onStartup`（常驻） | `< 20 MB` |
| `@builtin/hud-stage` | 桌面 HUD 4 形态 + 多桌宠导演与物理引擎 | `builtin-worker` | `onStartup`（按用户开关） | `< 18 MB` |
| `@builtin/t3-workbench` | 文件树、Diff 流、Git Ref 检查点、Worktree、PTY | `builtin-worker` | `onView:workbench` 或远端请求触发 | `< 35 MB`（空闲自动卸载 PTY 外缓存） |
| `@builtin/im-bus` | 企微/微信客服、QQ 官方/OneBot、B站私信与弹幕 | `builtin-worker` | `onChannelEnabled` | `< 22 MB` |
| `@builtin/wearable-bridge` | Android/iOS 富通知压缩 + Vela/Harmony/Watch 报文桥 | `builtin-worker` | `onMobilePaired` | `< 10 MB` |
| `@builtin/intel-radar` | AIHOT / Si Reset / Vendor Status 多源重置雷达 | `builtin-worker` | `onStartup`（低频 10 分钟唤醒） | `< 8 MB` |
| `@plugin/intel-mp-rss` | 公众号文章订阅情报源（洁净室 TLS + 三层限频） | `community-sandbox` | 用户显式安装并启用 | `< 30 MB`（独立子进程） |

#### 第三方插件安全隔离护栏
1. **权限白名单网关**：社区插件默认运行于无 `fs` 写权限、无直接子进程派生权的受限 Node 子进程（通过 `--permission` 实验标志或定制 RPC 桥拦截系统调用），所有网络访问校验 `allowedHosts`。
2. **沙箱 UI 槽（借鉴 Swarm `NarratorFrameHost`）**：第三方插件贡献的面板视图强制渲染在 `sandbox="allow-scripts"` 且 `connect-src 'none'` 的隔离 iframe 中；父容器仅通过 `postMessage` 推送单向只读视图快照，任何跳转或操作指令必须具备真实 `navigator.userActivation.isActive` 且载荷 `<= 64 KB`。

---

### 4.2 跨客户端真值引擎与 T3 级全功能工作台（Truth Engine & Workbench）

#### 会话真值与风险分级契约

```ts
export type Phase = "running" | "waiting" | "idle" | "ended" | "unknown";
export type SourceKind = "events" | "tap" | "registry" | "transcript" | "mtime" | "none";
export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface UnifiedSession {
  id: string;
  environmentId: string;     // 归属主机持久 ID
  hostLabel: string;         // 如 "Home-4090"
  client: string;            // "claude" | "codex" | "dsh" | "antigravity" | ...
  originMode: "attached-external" | "managed-deck";
  title: string;
  projectPath: string;
  gitBranch?: string;
  worktreePath?: string;
  phase: Phase;
  presence: "online" | "offline" | null;
  source: {
    kind: SourceKind;        // 铁律：kind === "mtime" 时 phase 必须为 "unknown"
    verified: boolean;
    rule?: string;
    seq?: number;
    observedAt: number;
  };
  unknown?: { reason: "no-truth-source" | "no-evidence" | "unread" | "tap-mismatch" | "decode" | `decode:${string}` | "seq-gap" | `seq-gap:${string}` };
  tokens24h?: { in: number; out: number; cacheRead: number; costUsd: number | null; quality: "exact" | "backfilled" | "approximate" };
}

export interface UnifiedAsk {
  askId: string;
  sessionId: string;
  environmentId: string;
  kind: "approval" | "question" | "plan-review";
  fenceToken: number;        // 单调递增栅栏令牌，防多端并发重放
  toolName: string;
  summary: string;
  rawArguments: string;
  riskLevel: RiskLevel;      // 静态 AST/正则分析：如 rm -rf / git push --force / DROP TABLE -> critical
  riskReasons: string[];
  createdAt: number;
  expiresAt: number;         // 默认 10 分钟后平滑交还本地终端，绝不卡死 Agent
}
```

#### T3 级工作台四大核心能力实现规范（严守「不碰模型配置」）
1. **双模会话启动与接管**：对已打开的外部 IDE/终端会话以 `attached-external` 旁路接管；从手机或桌面甲板点「+ 新建会话」时，由 `@builtin/t3-workbench` 调用本机已有 CLI（如 `claude`、`codex`、`opencode`、`gemini`、`qwen`）原生二进制，使用用户本地既有登录态与工作区启动，绝不覆盖或注入供应商配置。
2. **Git 隐藏引用检查点（Checkpoints）**：每次 Turn 结束由 `EffectWorker` 创建 `refs/magpie-deck/checkpoints/<sessionId>/<turnSeq>`；前端提供时间轴一键「对比快照 Diff」与「代码+会话同步回退」（若该 Agent 不支持对话状态回退，明确提示仅回退工作区文件或新建分支保底）。
3. **Git Worktree 并发舱**：支持手机/桌面一键为同一仓库派生隔离 Worktree（`.magpie-worktrees/<slug>`）并直接在该目录启动新 Agent，多个 Agent 互不踩踏文件，完成后在工作台统一 Review Diff 后合并。
4. **流式 Diff 与远程 PTY 终端**：Diff 采用行级增量虚拟列表（仅传输折叠上下文窗口，单帧 `< 16KB`）；PTY 支持调整移动端虚拟键盘快捷栏（`Ctrl+C`、`Tab`、`Esc`、方向键、`y/n`）。

---

### 4.3 多 PC 对等穿透网格协议（P2P Multi-Node Mesh over Tailscale & Tunnels）

```mermaid
sequenceDiagram
    participant Phone as "移动端 App (React Native)"
    participant PC_A as "主力 PC (magpie-deckd · Tailscale 100.64.0.10)"
    participant PC_B as "公司 PC (magpie-deckd · Tailscale 100.64.0.22)"

    Note over PC_A,PC_B: 启动时调用 tailscale status --json 自动探测同 Tailnet 对等节点
    Phone->>PC_A: 扫码解析 URL Fragment 一次性密钥 + 交换 Ed25519 公钥
    PC_A-->>Phone: 签发多节点网格拓扑与 PC_B 信任凭证 (仅经 HTTPS/WSS)
    par 并行建立加密长连
        Phone->>PC_A: WSS /mesh/v1 (Ed25519 挑战签名鉴权)
        Phone->>PC_B: WSS /mesh/v1 (直连 100.64.0.22，零云端中转)
    end
    PC_B-->>Phone: 推送事件: Ask(askId="ask_88", fenceToken=42, risk="low")
    PC_B-->>PC_A: 同网段转发 Ask 卡片供主力 PC 桌宠举牌提醒
    Note over Phone,PC_A: 用户在手机上点「批准一次」
    Phone->>PC_B: DecideAsk(askId="ask_88", fenceToken=42, decision="allow-once", sig=Ed25519)
    PC_B->>PC_B: 原子校验 fenceToken==42 未消费 -> 写入 Agent 队列 -> 置为已消费
    PC_B-->>Phone: Ack(accepted=true, resolvedBy="iPhone")
    PC_B-->>PC_A: 广播 AskResolved(askId="ask_88") -> PC_A 桌宠与 HUD 毫秒消卡
```

#### 路由发现与安全铁律（借鉴并强化 `t3code` `docs/internals/05_remote.md`）
1. **多探测后端自动排序**：Daemon 每 `30s` 执行轻量探测：
   - **Tailscale LocalAPI / CLI**：Windows 自动探测 `C:\Program Files\Tailscale\tailscale.exe status --json`（Linux/macOS 走 `/var/run/tailscale/tailscaled.sock`），提取 `Self.TailscaleIPs`、`MagicDNSName` 与在线 `Peer` 节点。
   - **局域网 mDNS**：发布 `_magpie-deck._tcp.local` 服务，同一 Wi-Fi 下免 Tailscale 毫秒直连。
   - **自定义隧道兼容**：允许手动登记 EasyTier / ZeroTier IP、WireGuard 地址或个人自建 FRP / Cloudflare Tunnel WSS 域名。
2. **身份与路由解耦**：每台 PC 拥有全局唯一持久 `environmentId`，路由地址仅作为候选探测提示（Untrusted Hint）。连接前必须验证服务端返回的 `environmentId` 与已配对公钥指纹完全匹配，**绝不允许回落到非加密明文 HTTP 传输配对令牌，也绝不允许将远端配对地址错误回落到客户端自身的 `127.0.0.1`**。

---

### 4.4 移动端与全厂商智能手环双层适配方案（Mobile & Multi-Vendor Wearables）

为兼顾「苹果/小米/华为/OPPO/vivo/荣耀/华米」全硬件生态覆盖与真机腕上体验，设计**双层穿戴适配架构**：

#### 全厂商手环与手表支持分级矩阵

| 厂商 / 系统生态 | 接入层级 | 核心技术通道 | 腕上可见与可交互能力 | 约束与兜底策略 |
| :--- | :--- | :--- | :--- | :--- |
| **小米手环 8 Pro / 9 / 10 & 小米手表** | **Tier 1 + Tier 2 原生快应用** | Android 端直连小米 Vela `@system.interconnect`（或开源 AstroBox 协议插件） | 独立「鹊枢腕端」卡片：看 3 个核心 Agent 状态、剩余额度条、点「批准/拒绝」、显示风险标签 | 超轻量报文 `< 512B/帧`，高危命令腕上禁用批准按钮 |
| **华为手环 / Watch GT / Watch 系列** | **Tier 1 + Tier 2 Wear Engine** | HarmonyOS / Android 侧集成 Huawei Wear Engine P2P SDK | 独立腕端卡片状态同步 + 按钮批复 + 语音转文字快回 | 非华为手机配对华为手环时自动优雅降级为 Tier 1 通知桥 |
| **Apple Watch（watchOS 10+）** | **Tier 2 原生扩展** | `WatchConnectivity`（`WCSession`）+ iOS `ActivityKit` 灵动岛实时活动 | 抬腕语音直接下发新任务（Siri/Dictation -> PC Agent）、表盘复杂功能显示额度环、一键批准 | 无独立 iCloud 云中转依赖，随 iPhone Tailscale 网关直连 PC |
| **OPPO / vivo / 荣耀 / 魅族 / 三星等** | **Tier 1 通用富通知动作桥** | Android 前台长驻服务 + `NotificationCompat.MessagingStyle` + 3 个 `Action`（批准/拒绝/转手机）+ `RemoteInput` | 手环直接弹出通知卡显示「[Home-PC · Claude] 请求运行测试」、点击通知快捷回复预设短语或确认动作 | 结合不同厂商通知字符截断长度（通常 64–120 字）做极简摘要裁剪 |
| **Wear OS / 华米 Zepp OS** | **Tier 2 轻应用插件** | Wear OS `MessageClient` / Zepp OS BLE Side Service | 独立表盘应用看队列与审批、支持快捷语音回复 | 作为独立可插拔 `@builtin/wearable-bridge` 子模块按需启用 |

#### 腕端极简报文压缩契约（`< 512 Bytes`）

针对蓝牙低功耗（BLE）与穿戴互联带宽限制，移动端 `@magpie-deck/wearable-sync` 将 PC 全量快照压缩为极简二进制/短 JSON 帧：

```json
{
  "v": 1,
  "ts": 1796582405,
  "busy": 2,
  "qMin": 34,
  "ask": {
    "id": "a88",
    "ft": 42,
    "nd": "4090",
    "ag": "claude",
    "rk": 1,
    "sm": "Run: npm test (12 files)"
  }
}
```
*字段含义：`busy` 运行中 Agent 数，`qMin` 最低额度剩余百分比，`rk` 风险等级（`0=low, 1=med, 2=high, 3=critical`；`rk >= 2` 时手环端隐藏快速批准按钮）。*

---

### 4.5 多桌宠感知、社交与具身协作引擎（Multi-Pet Stage & Zero-LLM Director）

#### 角色编制与状态协同机

每块显示器渲染一个透明舞台进程窗口，内部由 `PetStageEngine` 统一编排 **1 只主宠管家「小鹊（Pip）」 + 最多 5 只动态绑定活跃 Agent 的分身伙伴**（如绑定 Claude Code 的「赤羽」、Codex 的「蓝羽」、DSH 的「墨羽」、Antigravity 的「星羽」）。

```mermaid
stateDiagram-v2
    [*] --> IdleRoam: 舞台初始化
    IdleRoam --> WorkingTool: 绑定会话进入 running (读取工具名)
    WorkingTool --> IdleRoam: Turn 结束恢复空闲
    WorkingTool --> CollaboratingPaperPlane: 检测到 send_message / Swarm @mention
    CollaboratingPaperPlane --> WorkingTool: 纸飞机动画与递信气泡完成
    WorkingTool --> NeedsYouAlert: 触发 ApprovalAsk / Question
    IdleRoam --> NeedsYouAlert: 跨机/本地待批卡片到达
    NeedsYouAlert --> HappyCelebrate: 用户批准或任务成功结束
    HappyCelebrate --> IdleRoam: 庆祝动作结束 (2.5s)
    IdleRoam --> SocialEncounter: 两只空闲宠物间距小于 64px 且冷却结束
    SocialEncounter --> IdleRoam: 互动打招呼/撞头 Q 弹完成
    IdleRoam --> FocusShieldQuiet: 检测到全屏应用或高强度键鼠输入
    FocusShieldQuiet --> IdleRoam: 退出全屏或输入停顿超过 8s
    IdleRoam --> Sleeping: 夜间免打扰或持续无活动 > 15min
```

#### 零大模型「情景行为树 + 台词导演引擎（DialogueDirector）」

严格恪守「不碰模型配置与供应商」原则，多桌宠之间丰富、鲜活的交互与协同完全不依赖外部大模型 API，而是由确定性事件驱动的状态导演生成：
1. **真实工作事件驱动**：当 Agent A 调用 `send_message` 给 Agent B（或 Swarm 成员 `@mention` 协作）时，宠物 A 在舞台上折出一架对应色系的纸飞机沿着二次贝塞尔曲线飞向宠物 B，宠物 B 接住后头顶冒出「收到来自 `[Office-PC · Codex]` 的代码审查请求！」（完全脱敏，不泄露代码原文）。
2. **工具语义口语化映射**：将枯燥的 Tool Call 实时翻译为活灵活现的动作与气泡（如 `grep/search` → 举放大镜东张西望「TODO 藏哪儿去了」；`cargo test` → 戴安全帽敲打「跑一下 Release 测试咯」；失败错误 → 炸毛惊吓动画）。
3. **双宠日常社交剧本库与防刷屏预算**：内置 60+ 组双宠碰面互动剧本（如撞头互相弹开、一起吃虚拟 Token 小饼干、主宠小鹊巡逻拍拍熬夜干活的伙伴肩膀「额度还剩 62%，稳住！」），受**全局冷却预算（每 15 分钟至多触发 1 次非任务类社交）**约束，确保活泼而不吵闹。
4. **开放 `PetPack v1` 标准与可选 AI 插件口**：支持矢量分层骨骼（SVG Rig）与透明视频（VP9-Alpha `.webm` / Safari HEVC `.mov`）；若极客用户确实想要 AI 自由闲聊，可自行安装社区可选插件 `@community/pet-ollama-chat` 挂载本地对话槽位，内核本身保持零模型配置。

---

### 4.6 IM Bot 标准插件总线（微信 / QQ / B站全渠道接管）

所有 IM 接入均封装在 `@builtin/im-bus` 插件内部，实现**统一消息抽象（`InboundCommand` / `OutboundCard`）**与**严格发送者身份隔离**：

1. **渠道接入矩阵**
   - **微信双轨通道**：
     - **官方零风号直连轨（默认推荐）**：内置企业微信自建应用 Webhook/长连接及微信客服 API。个人微信无需额外装软件，直接扫描企业微信二维码即可在原生微信聊天框里像加了好友一样接收交互式卡片并一键审批、发语音/文字追问。
     - **个人号隔离桥轨（可选扩展）**：提供标准 `OneBot v11 / HTTP Callback` 桥接器，支持用户自托管 Gewechat / Pad / Windows UIA 网关（明确提示风控责任并进程隔离）。
   - **QQ 双协议通道**：同时兼容 **QQ 官方机器人开放平台 API（Markdown 原生交互按钮）** 与社区最普及的 **OneBot v11 WebSocket 正反向协议**（开箱直连 NapCatQQ / Lagrange.Core）。
   - **B站全双工通道**：
     - **私信指令机器人**：通过 B站私信轮询/推送接口，仅对白名单绑定的主号 UID 开放远程会话监控与审批回复。
     - **直播剧场与弹幕联动**：接入 B站直播弹幕流，结合桌面多桌宠「OBS 透明浏览器输出模式」与全局隐私脱敏模式，支持观众发送 `#投喂`、`#加油` 等预设互动弹幕驱动屏幕桌宠演出（**硬性安全隔断：直播弹幕通道物理禁用一切代码执行、文件读取与审批指令**）。
2. **统一极简指令集与防注入护栏**
   - **发送者强绑定鉴权**：首次接入需由本机 PC 端面板生成 6 位一次性配对码，在对应 IM 私聊发送 `/bind <code>` 完成账号 `openId / uin / uid` 唯一绑定；**群聊默认只读或禁用一切 `approvals:decide` 与 `sessions:control` 权限**。
   - **高频指令集**：`/stat`（全局主机与会话状态汇总）、`/quota`（全渠道额度水位）、`/list`（带编号活跃会话）、`#1` / `#1n`（快速批准/拒绝第 1 号待批卡）、`@1 <内容>`（向 1 号会话排队发送指令）。

---

## 第 5 章：超越预期的五大独创亮点建议（Proactive Expert Innovations）

在满足全部显性需求的基础上，从系统工程与交互体验前沿提出 5 项高辨识度创新设计：

1. **跨端审批「单调栅栏锁 + 高危命令手环熔断闸」**
   - 手机、手环、PC HUD、企业微信可能同时收到同一条 `ApprovalAsk`。通过单调递增 `fenceToken` 在宿主节点原子消卡，解决并发重复点击导致错误放行下一条命令的致命隐患。
   - 同时引入静态命令风险分类器：当参数命中 `rm -rf`、`git push --force`、`DROP DATABASE`、修改 `.env`/密钥等 `high/critical` 级操作时，**强制熔断手环/IM 一键数字放行**，只允许弹出提醒并引导至手机 Diff 页或 PC 端经二次确认后批准。
2. **「离席值守模式 + 3D 可交互热敏交接小票 2.0」**
   - 继承并升华 [magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/webapp/shared/receipt3d.mjs) 的热敏小票创意：当用户开启「离开电脑（Away Mode）」后回来解锁桌面，或每日下班时，桌宠自动递出一张 3D 物理光影可拖拽热敏小票——浓缩展示**过去 N 小时各台 PC 上所有 Agent 替你干了多少活、修改了多少文件、命中了多少缓存、折算回本倍率以及哪些任务需要你亲自复核**，一键保存长图即可发朋友圈/B站动态。
3. **「心流护盾（Focus Shield）」无打扰自适应退避算法**
   - 基于操作系统的低开销输入闲置计数器（`GetLastInputInfo`）与全屏窗口探测：当检测到用户正在全屏打游戏/看视频/开腾讯会议投屏，或连续 15 秒保持 >60 WPM 敲代码时，HUD 与桌宠群体自动切换至静默半透明状态并隐藏非阻塞闲聊气泡，彻底杜绝桌面助手变成「屏幕牛皮癣」。
4. **「B站/OBS 极客直播剧场模式」一键脱敏与观众共创**
   - 专门面向技术区主播与独立开发者：提供独立纯净 URL `http://127.0.0.1:<port>/stage/obs`（背景全透明，支持直接拖入 OBS 浏览器源）；开启直播模式后全局自动模糊项目路径、客户仓库名与账单金额，同时允许观众弹幕触发桌宠趣味表情与加油特效，把硬核写代码直播变成极具趣味的「赛博养宠工程秀」。
5. **「腕上触觉摩斯语言（Haptic Vocabulary）」盲操感知**
   - 不必每次震动都抬手看屏幕：为智能手环与手机定义 4 种可区分震动节律——① **单次轻弹**（任务圆满完成）、② **短-短-长三连震**（低/中风险审批等待）、③ **急促双脉冲告警**（高危命令阻塞或额度跌破 10%）、④ **柔和双连震**（跨会话 PaperPlane 协作完成）。闭着眼睛也能靠触感分辨当前发生了什么。

---

## 第 6 章：性能、安全与隐私硬指标（SLAs, Security & Privacy Budgets）

本系统作为全天候常驻后台的跨端中枢，必须用量化指标而不是主观感受约束工程实现。

### 6.1 全端性能与资源预算红线

| 监控维度 | 目标基线（Target SLA） | 熔断红线（Hard Cap） | 工程保障手段 |
| :--- | :--- | :--- | :--- |
| **Daemon 常驻内存（空闲 / 活跃）** | `< 45 MB` / `< 65 MB` | `> 120 MB` 触发自动诊断告警 | 定长环形缓冲、`PRAGMA wal_checkpoint(TRUNCATE)`、大文件尾部增量游标读取、懒加载工作台插件 |
| **Rust 桌面单透明舞台壳内存** | `< 55 MB`（含 WebView2 共享集） | `> 130 MB` | 每显示器至多 1 个舞台进程，共享同一 WebView2 UserDataDir，禁止多窗拷贝 |
| **桌面舞台空闲 CPU / GPU 占用** | `< 0.5%` CPU · `0 fps` 重绘 | 静止时禁止 `requestAnimationFrame` 空转 | CSS/JS 帧时钟事件唤醒；仅当存在运行中动画或拖动时维持 30/60fps |
| **72 小时连续浸泡内存漂移** | `< +10 MB`（相对第 1 小时基线） | `> +25 MB` 判为回归失败 | 禁止无界日志数组、禁止闭包持有旧快照、CI 自动化 2h 压缩模拟浸泡门禁 |
| **WebSocket 增量同步帧体积** | `< 2 KB / 增量包` | 单增量帧 `> 64 KB` 自动分页裁剪 | 字段差分（Delta Patch）、转录全文按需分页拉取、静态 Diff 窗口折叠 |
| **跨机 P2P 审批端到端延迟** | 局域网 `< 40 ms` · Tailscale `< 150 ms` | `> 1500 ms` 触发本地超时保护提示 | 持久化长连接池、Ed25519 轻量帧签名、路由并发预热探测 |
| **穿戴端蓝牙/互联报文体量** | `< 380 Bytes`（典型） | 绝对上限 `< 512 Bytes` | 短字段键名压缩、仅推当前最高优先级 1 条待批摘要 |

### 6.2 安全架构与隐私保护铁律

1. **零凭证外泄边界**：
   - 本地扫描器仅在内存中读取各 Agent 客户端状态文件与官方公开额度字段；**绝不上传任何用户代码、对话内容、API Key 或本地登录 Cookie 至任何第三方云端服务**。
   - 远端配对秘密仅存于扫码 URL Fragment（`#pair=...`），不落服务端 HTTP Access Log；设备握手使用非对称 `Ed25519` 公私钥对，每次切换或新增路由时强制校验 `environmentId` 与服务公钥指纹，绝不从 HTTPS 降级至明文 HTTP。
2. **IM 渠道防提示词注入与防伪造**：
   - 群聊与 B站公屏弹幕默认处于**零执行权限隔离区**（仅允许只读查询或预设桌宠动画互动，物理切断 `approvals:decide` 与 `sessions:control` 路由）。
   - 仅经一次性 6 位验证码在私聊完成强绑定的主号 `openId / uin / uid` 允许下发审批与追问指令，且对 `high/critical` 高危命令强制回退至手机/PC 端二次确认。
3. **一键全局隐私脱敏（Privacy Mode）**：
   - 当用户开启隐私模式或进入 OBS 直播剧场视图时，服务端在出口序列化阶段即对 `projectPath`、`accountEmail`、`costUsd` 与终端路径执行确定性掩码脱敏（`~/proj/***`、`\$**.**`），防止屏幕录像或截图时敏感信息泄漏在 DOM 中。
4. **本地数据绝对控制权与无残留卸载**：
   - 所有状态、账本与设置集中存放在 `~/.magpie-deck/`（支持环境变量 `MAGPIE_DECK_HOME` 重定向，便于多实例隔离测试）。卸载软件时明确区分「仅移除程序二进制」与「清理全部配置与账本」，绝不误删用户宿主工程文件或各 Agent 原生配置目录。

---

## 第 7 章：开源规范、合规治理与商业化路径（`maple-strike` 7 Standards Alignment）

未来独立旗舰仓库 `magpie-deck` 从建仓第一天起，即严格遵循 **`maple-strike` 7 项开源规范** 构建完整仓库治理体系：

### 7.1 `maple-strike` 7 项标准逐条映射落地方案

| 标准序号 | `maple-strike` 规范要求 | `magpie-deck` 仓库精确落地方案 |
| :--- | :--- | :--- |
| **1. 开源协议** | 采用项目专属 **Community License v1.0**（Part I: PolyForm Noncommercial License 1.0.0 + Part II: 强制署名与上游链接、商用须联系作者付费授权、禁止违法用途、免责声明与第三方组件声明，英文正文为准 + 中文参考译文）；所有 `package.json`（含子包）`license` 字段写为 `"SEE LICENSE IN LICENSE"`，每个发布子包均内置 `LICENSE` 文件 | 根目录放置 `LICENSE`（英文正文 + 中文译文），`packages/*` 与 `apps/*` 全部子包 `package.json` 统一声明 `"license": "SEE LICENSE IN LICENSE"`，打包发布脚本自动校验所有分发子包内存在 `LICENSE` 文件 |
| **2. 作者与联系方式** | 作者统一标注为 **鸿枫 / hongmaple**（版权行写 `鸿枫 (hongmaple)`）；官网 `https://scale-os.hongmaple.top/`；商业授权邮箱 `2496155694@qq.com`；QQ 群 `628043364`（注明仅限技术交流，商业授权请走邮箱或官网）；附 GitHub 上游链接（及 Gitee 镜像链接） | 在根 `LICENSE`、`package.json` `author` 字段、官网页脚、软件「关于」弹窗及各端 README 顶部统一固化该署名与联系矩阵，CI 加入作者署名一致性静态门禁 |
| **3. 自愿打赏入口** | 从 `E:\project\maple\maple-strike\docs\assets\` 引入 `wxPay.jpg` 与 `zfb.jpg` 到项目 `docs/assets/`，在各 README 与静态官网展示自愿赞赏入口（注明完全自愿，不影响非商用许可权利） | 将 `wxPay.jpg` 与 `zfb.jpg` 纳入 `docs/assets/`，并在中英文 README 与静态官网页脚设立「☕ 自愿支持作者 / Voluntary Sponsorship」区块，明确标注完全自愿原则 |
| **4. 平台默认双语 README** | `.github/README.md`（英文默认）+ `.github/README.zh-CN.md` 供 GitHub 优先展示；根目录 `README.md`（简体中文默认并链接 `.github/README.md`）供 Gitee 等国内平台展示，两端均支持顶部中英文一键切换 | 构建三份互链入口文档（`README.md` ⇄ `.github/README.md` ⇄ `.github/README.zh-CN.md`），统一覆盖安装指引、多端功能矩阵、架构图、许可边界、作者联系与赞赏说明 |
| **5. 静态官网与 Pages 自动部署** | 在 `docs/` 下构建零构建、默认英文、支持 EN / 中文 与暗/亮色切换、交互式安装配置/文档展示与许可打赏区的静态官网（`index.html`、`site.css`、`site.js`、`.nojekyll`），配置 `.github/workflows/pages.yml` 自动部署，并保证本地 `file://` 直开可用 | 设计专属互动演示官网：含 HUD 4 形态预览切换、多桌宠互动体验区、Tailscale/手环/IM 接入生成向导、Community License 商业授权对比与暗亮双色切换，全相对路径零外部构建依赖 |
| **6. 开源社区与 PR 套件** | 配套双语 `CONTRIBUTING.md`（英文默认）+ `CONTRIBUTING.zh-CN.md`、`.github/PULL_REQUEST_TEMPLATE.md` 以及 `.github/ISSUE_TEMPLATE/{bug_report,feature_request}.md` | 为未来社区贡献者内置插件开发规范、洁净室合规声明勾选项（PR 模板强制确认未引入 AGPL 源码）与复现环境采集模板 |
| **7. 产品内置中英双语** | 插件与应用本体开箱支持中英双语切换（`en / zh`）与本地语言包 | 在 `packages/i18n` 维护全端共享词典（覆盖 PC 驾驶舱、桌面 HUD、多桌宠台词、React Native 移动端、手环短语模板与 IM 机器人回复），支持运行时热切换与系统语言自动跟随 |

### 7.2 第三方参考项目许可证合规审计清单

> [!WARNING]
> **知识产权与洁净室隔离红线**：由于 `Coopanion` 与 `wechat-download-api` 采用强传染性 **AGPL-3.0** 协议，新仓 `magpie-deck` 与现有 `magpie-plugin-pack` 若对外以 Community License v1.0 开源并保留商业授权权利，必须严格执行以下隔离规范：

- **MIT / Apache-2.0 参考项目（`t3code`、`usage-float`、`agent-hud-open`）**：可参考其接口契约、协议逻辑与架构模式；若未来直接引入或改编局部工具代码，必须在 `THIRD_PARTY_NOTICES.md` 中完整保留原作者版权声明与对应许可证文本。
- **AGPL-3.0 参考项目（`Coopanion`、`wechat-download-api`）**：**严格实行黑盒洁净室实现**。本蓝图仅提取其公开可观察的产品交互理念与行业通用反风控工程常识（如鼠标穿透租约、全屏避让、TLS 指纹与限频策略），编码实现过程**严禁查阅、复制或改写其具体源代码、配置文件、提示词模板、美术贴图或音频资产**。

---

## 第 8 章：分阶段演进路线图与多团队协作拆解（Phased Roadmap & `/swarm` Lane Plan）

### 8.1 全景工程目录蓝图（未来新仓 `magpie-deck` Monorepo 拓扑）

```text
magpie-deck/
├── .github/
│   ├── README.md                 # GitHub 默认英文主文档
│   ├── README.zh-CN.md           # GitHub 简体中文文档
│   ├── ISSUE_TEMPLATE/           # bug_report.md & feature_request.md
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/                # ci.yml · release-desktop.yml · pages.yml
├── docs/                         # 零构建双语静态官网 (index.html, site.css, site.js, assets/)
├── packages/
│   ├── contracts/                # TS 跨端协议契约、JSON Schema、事件与报文定义
│   ├── i18n/                     # 中英双语全端词典与手环/IM 短模板
│   ├── core/                     # 微内核五大核心 (TruthEngine / ApprovalGate / UsageLedger / MeshNode / PluginHost)
│   ├── client-runtime/           # Web/Desktop/Mobile 共用的断线重连、增量同步与多节点状态机
│   ├── plugin-sdk/               # 供内置与第三方插件使用的类型安全 SDK 与测试桩
│   └── pet-engine/               # 多桌宠行为树、1D 排斥物理与零大模型 DialogueDirector
├── apps/
│   ├── daemon/                   # Node.js >= 22 后台常驻守护进程 (magpie-deckd + daemon.lock)
│   ├── desktop-rust/             # Rust Tauri 2 / tao+wry 单屏透明舞台壳 + 全局快批热键 + 窗口跳转
│   ├── web-cockpit/              # 桌面驾驶舱 / HUD / 舞台 / OBS 剧场 Vanilla/TS WebApp
│   ├── mobile/                   # React Native (iOS / Android) + Nitro 原生手环桥接模块
│   ├── wear-vela/                # 小米手环/手表 Vela 快应用微端
│   ├── wear-harmony/             # 华为 HarmonyOS Wear Engine 微端
│   └── wear-watchos/             # Apple Watch (WatchConnectivity + ActivityKit) 原生扩展
├── plugins/
│   ├── builtin-agent-scanners/   # 27+ Coding Agent 适配器与 Hook 探针
│   ├── builtin-hud-stage/        # HUD 4 形态与多桌宠舞台插件
│   ├── builtin-t3-workbench/     # Diff / Git 隐藏 Ref 检查点 / Worktree / 隔离 PTY
│   ├── builtin-im-bus/           # 企微/微信客服 + QQ 官方/OneBot v11 + B站私信/弹幕
│   └── builtin-intel-radar/      # 官方重置雷达与价格表同步
├── LICENSE                       # Community License v1.0 (英文正文 + 中文译文)
├── README.md                     # Gitee / 国内平台默认简体中文主文档
└── CONTRIBUTING.md / CONTRIBUTING.zh-CN.md
```

### 8.2 六阶段里程碑与可复跑验收判据（M0–M5）

| 里程碑 | 核心交付内容 | 可复跑出口验收判据（Exit Criteria） | 预计周期 |
| :--- | :--- | :--- | :--- |
| **M0：创世骨架与微内核立柱** | 初始化 `magpie-deck` Monorepo、`maple-strike` 7 项开源规范套件、`@magpie-deck/contracts`、`TruthEngine` + `ApprovalGate` + `UsageLedger`（移植并硬化自 `magpie-hud`）与双级 `PluginHost` | 1) 全仓单元测试 `100% pass`；2) 诚实性检查脚本（`mtime` 禁止产出 `phase`）违例为 `0`；3) `daemon.lock` 与 `magpie-hud` 薄桥接协议握手冒烟通过；4) 72h 压缩模拟浸泡内存漂移 `< 10MB` | 1.5 周 |
| **M1：PC 独立端 HUD 与多桌宠舞台** | 完成 `desktop-rust` 每屏单透明舞台壳（Hitbox 穿透租约、`Alt+1..9` 无失焦快批、`WindowJumpResolver`）、HUD 4 形态、`PetStageEngine`（小鹊 + 活跃 Agent 分身编队、纸飞机传话、`DialogueDirector`）及 OBS 脱敏剧场 | 1) Windows/macOS 单屏透明穿透与无边框 `cargo test --release` 全绿；2) 双宠同屏开启冒泡无重叠碰撞；3) 触发 MCP `send_message` 实测折纸飞机飞递动画；4) 空闲帧率降至 `0 fps`、Rust 壳内存 `< 60MB` | 2 周 |
| **M2：T3 Code 级按需工作台插件** | 交付 `@builtin/t3-workbench`：项目文件树、增量折叠 Diff、Git 隐藏引用 `refs/magpie-deck/checkpoints/*` 快照与回滚、Git Worktree 并发舱管理、隔离 `node-pty` 终端 | 1) 懒加载验证：未打开工作台时工作台 Worker 内存占用为 `0`；2) 含未追踪文件的脏工作区创建 Checkpoint 后，`git status` 与用户暂存区保持零污染，回滚后文件内容逐字节一致；3) PTY 断线重连增量游标无乱码 | 2 周 |
| **M3：Tailscale P2P 多 PC 网格与移动端** | 交付 `MeshNode`（`tailscale.exe status --json` / LocalAPI 自动发现 + mDNS + 自定义隧道）、Ed25519 扫码配对、跨机审批 `fenceToken` 同步及 React Native 移动 App（会话、Diff、审批、终端） | 1) 两台 PC（含 Windows Tailscale 节点）+ 1 台手机组成 P2P Mesh，断掉公网仅留局域网/Tailnet 仍可双向收发；2) 手机端批准卡片后 PC 端 `150ms` 内自动消卡且同一 `fenceToken` 二次提交返回 `409 Conflict`；3) 遵循防降级规则，明文 HTTP 拒绝传 Token | 2.5 周 |
| **M4：全厂商智能手环双层适配** | 交付 Android 通用富通知桥（`MessagingStyle` + `RemoteInput` + 震动摩斯节律）、小米 Vela 快应用、华为 Wear Engine 与 Apple Watch 抬腕语音扩展 | 1) 压缩报文实测体积 `< 512B`；2) 高危命令（如 `rm -rf`）推送至手环时物理隐藏「批准」动作按钮；3) 小米/通用 Android 通知实机完成「抬腕看状态 -> 点批准 -> PC 执行」全链路闭环 | 2 周 |
| **M5：IM Bot 总线与生态开放** | 交付 `@builtin/im-bus`（企微/微信客服、QQ 官方/OneBot v11、B站私信 + 直播弹幕 OBS 联动）与第三方沙箱插件示例 + 双语静态官网上线 | 1) 未绑定 UID 或群聊尝试发送审批指令 `100%` 被鉴权拦截；2) 企微与 QQ 实测卡片审批与 `@1` 定向追问端到端闭环；3) B站模拟弹幕仅触发桌宠互动且严格脱敏项目路径；4) 第三方崩溃子进程不影响 `magpie-deckd` 存活 | 2 周 |

### 8.3 后续实施 `/swarm` 多智能体并行分工表

当进入代码实现阶段时，可直接按以下边界在独立仓库启动 `/swarm`（严禁跨边界修改共享契约而不通知协调者）：

| Swarm 分工角色 | 负责目录边界 | 核心职责与独占产出 | 独立验证命令 |
| :--- | :--- | :--- | :--- |
| **`@contracts`**（串行前置） | `packages/contracts/**`, `packages/i18n/**` | 冻结事件、Mesh、手环压缩包、插件 Manifest 与双语词典契约 | `pnpm --filter @magpie-deck/contracts test` |
| **`@kernel`** | `packages/core/**`, `apps/daemon/**` | 微内核五大域、`node:sqlite` WAL、Tailscale P2P Mesh 与 `daemon.lock` | `pnpm --filter @magpie-deck/core test` + 浸泡检查 |
| **`@rust-stage`** | `apps/desktop-rust/**` | 单屏透明壳、Hitbox 穿透、`Alt+1..9` 无失焦热键与跨 IDE 窗口前置跳转 | `cargo test --release && cargo build --release` |
| **`@hud-pets`** | `packages/pet-engine/**`, `apps/web-cockpit/**`, `plugins/builtin-hud-stage/**` | HUD 4 形态、多桌宠编队物理、`DialogueDirector`、3D 热敏小票与 OBS 舞台 | Web 单测 + Playwright 布局/防重叠回归 |
| **`@workbench`** | `plugins/builtin-t3-workbench/**` | 文件树、Diff、Git 隐藏引用 Checkpoints、Worktree 与 PTY Worker | 真实临时 Git 仓库集成测试 |
| **`@mobile-wear`** | `packages/client-runtime/**`, `apps/mobile/**`, `apps/wear-*/**` | RN 多节点客户端、双层手环协议与 Vela/Harmony/Watch 腕端微应用 | `pnpm --filter mobile test` + 真机/模拟器联调 |
| **`@im-plugins`** | `plugins/builtin-im-bus/**`, `plugins/builtin-intel-radar/**` | 企微/QQ/B站机器人适配器、UID 白名单鉴权与官方重置雷达 | Mock Webhook/OneBot 协议契约测试 |
| **`@magpie-bridge`**（本仓库） | [plugins/magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud) | 将现有鹊楼改造为优先复用 `daemon.lock`、无独立端时平滑降级的薄桥接插件 | `npm test` + `cd plugins/magpie-hud && npm run check` |
| **`@verifier`**（独立只读） | 全仓库只读评审 | 使用不同模型核对路径行号、审查 AGPL 洁净室隔离与重跑全量验收门禁 | 全仓测试 + `maple-strike` 合规清单逐条核验 |

---

> [!TIP]
> **下一步启动建议**：若准备正式进入代码落地阶段，建议先在 `E:\project\maple\magpie-deck` 创建独立仓库并完成 **M0 创世骨架（Contracts + 微内核 + `maple-strike` 合规套件）**；可直接在会话中使用 `/swarm` 按上表分工并行推进，并在 M1 完成后回到本仓库升级 [plugins/magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs) 为双栖薄桥接形态。


---

## 第 9 章：核心工程协议与接口契约附录（Engineering Schemas & Appendices）

本章提供可直接用于 M0–M4 建仓落地的底层数据表 DDL、Rust 原生壳 IPC 协议、`PetPack v1` 资产清单及 [magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs) 10 个 MCP 工具的薄桥接代理契约。

### 9.1 `node:sqlite` WAL 事件与账本表结构（`magpie-deck.sqlite`）

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

-- 1. 本机与已配对对等设备节点表
CREATE TABLE IF NOT EXISTS mesh_peers (
  environment_id TEXT PRIMARY KEY,
  host_label     TEXT NOT NULL,
  public_key_hex TEXT NOT NULL,
  routes_json    TEXT NOT NULL, -- JSON: [{ type: "tailscale"|"mdns"|"custom", url: "wss://...", latencyMs: 12 }]
  trust_hash     TEXT NOT NULL, -- 路由集合变更时强制重算并吊销旧会话信任
  last_seen_at   INTEGER NOT NULL,
  created_at     INTEGER NOT NULL
);

-- 2. 会话投影表（仅由 EventSink 单事务写入）
CREATE TABLE IF NOT EXISTS sessions (
  session_id     TEXT PRIMARY KEY,
  environment_id TEXT NOT NULL,
  client         TEXT NOT NULL,
  origin_mode    TEXT NOT NULL CHECK (origin_mode IN ('attached-external', 'managed-deck')),
  title          TEXT NOT NULL,
  project_path   TEXT NOT NULL,
  worktree_path  TEXT,
  phase          TEXT NOT NULL CHECK (phase IN ('running', 'waiting', 'idle', 'ended', 'unknown')),
  source_kind    TEXT NOT NULL CHECK (source_kind IN ('events', 'tap', 'registry', 'transcript', 'mtime', 'none')),
  verified       INTEGER NOT NULL CHECK (verified IN (0, 1)),
  unknown_reason TEXT,
  last_seq       INTEGER NOT NULL DEFAULT 0,
  updated_at     INTEGER NOT NULL
);

-- 3. 跨端幂等审批与问题队列
CREATE TABLE IF NOT EXISTS approval_asks (
  ask_id         TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
  environment_id TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('approval', 'question', 'plan-review')),
  fence_token    INTEGER NOT NULL,
  tool_name      TEXT NOT NULL,
  summary        TEXT NOT NULL,
  raw_args       TEXT NOT NULL,
  risk_level     TEXT NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  status         TEXT NOT NULL CHECK (status IN ('pending', 'resolved', 'expired')),
  decision_json  TEXT,          -- { action: "allow-once"|"allow-always"|"deny", bySurface: "vela"|"rn"|"wecom", actorId: "..." }
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  resolved_at    INTEGER
);

-- 4. 不可变 Token 与价格快照台账（按事件发生时刻锁定价格）
CREATE TABLE IF NOT EXISTS usage_ledger (
  entry_id       TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL,
  provider       TEXT NOT NULL,
  model          TEXT NOT NULL,
  tokens_in      INTEGER NOT NULL DEFAULT 0,
  tokens_out     INTEGER NOT NULL DEFAULT 0,
  cache_read     INTEGER NOT NULL DEFAULT 0,
  cache_write    INTEGER NOT NULL DEFAULT 0,
  cost_usd       REAL,
  cost_quality   TEXT NOT NULL CHECK (cost_quality IN ('exact', 'backfilled', 'approximate', 'unknown')),
  price_snap_at  TEXT,
  observed_at    INTEGER NOT NULL
);

-- 5. IM 渠道强绑定白名单（防群聊/弹幕指令注入）
CREATE TABLE IF NOT EXISTS im_bindings (
  binding_id     TEXT PRIMARY KEY,
  channel        TEXT NOT NULL CHECK (channel IN ('wecom', 'wechat-kf', 'qq-official', 'qq-onebot', 'bilibili-dm')),
  external_uid   TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  can_decide     INTEGER NOT NULL DEFAULT 1,
  bound_at       INTEGER NOT NULL,
  UNIQUE(channel, external_uid)
);

CREATE INDEX IF NOT EXISTS idx_sessions_phase ON sessions(phase, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_asks_pending ON approval_asks(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_usage_time ON usage_ledger(observed_at DESC, provider);
```

### 9.2 Rust 原生舞台壳与前端舞台 IPC 契约（`apps/desktop-rust`）

```ts
// 前端 Stage (WebView2/WKWebView) -> Rust Native Shell
export type StageToRustMsg =
  | { cmd: "stage_ready"; monitorId: string }
  | {
      cmd: "update_hit_rects";
      monitorId: string;
      /** 仅在桌宠移动、气泡开闭或 HUD 展开时发送逻辑像素碰撞盒 */
      rects: Array<{ id: string; x: number; y: number; w: number; h: number; interactive: boolean }>;
    }
  | { cmd: "request_focus_for_input"; reason: "reply-box" | "search" }
  | { cmd: "restore_previous_foreground" }
  | { cmd: "jump_to_session"; sessionId: string; client: string; projectPath: string; pid?: number }
  | { cmd: "set_click_through_lock"; locked: boolean }
  | { cmd: "set_hide_from_capture"; hidden: boolean }; // OBS / 录屏隐身开关

// Rust Native Shell -> 前端 Stage
export type RustToStageMsg =
  | { evt: "hotkey_decision"; slot: number; action: "allow-once" | "deny" | "allow-always" }
  | { evt: "focus_shield_state"; active: boolean; reason: "fullscreen" | "typing-burst" | "none" }
  | { evt: "cursor_hover_state"; hoveredRectId: string | null; modifierUnlockHeld: boolean }
  | { evt: "foreground_screen_luma"; avgLuma: number }; // 供桌宠自动亮起对比度柔光描边
```

### 9.3 开放桌宠资产包规范（`PetPack v1`）

兼容从 [dsh-pet](file:///E:/project/maple/tmp/dsh-pet/README.md) 风格透明视频资产与矢量分件骨骼（SVG Rig）两类创作路径，社区创作者仅需提交一个目录或 `.zip` 包即可导入：

```json
{
  "schema": "magpie-deck.petpack.v1",
  "id": "pip-cyber-magpie",
  "name": { "en": "Pip (Cyber Magpie)", "zh": "小鹊 · 赛博灵鹊" },
  "author": "鸿枫 / hongmaple",
  "license": "SEE LICENSE IN LICENSE",
  "renderer": "svg-rig",
  "fallbackMedia": {
    "webmAlpha": "assets/webm/",
    "movHevc": "assets/mov/"
  },
  "metrics": {
    "baseWidth": 96,
    "baseHeight": 96,
    "groundOffsetY": 6,
    "bubbleAnchorY": -14,
    "hitboxPolygon": [[16, 12], [80, 12], [84, 88], [12, 88]]
  },
  "personality": {
    "archetype": "energetic-steward",
    "voicePreset": "magpie",
    "pitchHz": 420
  },
  "vocab": {
    "idle": ["breath", "blink", "look-around"],
    "working": ["type-fast", "read-scroll", "search-lens"],
    "waiting": ["jump-alert", "hold-sign"],
    "collaborate": ["fold-paper-plane", "catch-plane", "high-five"],
    "happy": ["spin-cheer", "sparkle"],
    "sleep": ["curl-nap", "snore-z"]
  }
}
```

### 9.4 腕上触觉摩斯节律词典（Haptic Vocabulary）

| 场景类别 | 震动波形序列（毫秒：震动 / 停顿） | 视觉同步动效 | 安全行为约束 |
| :--- | :--- | :--- | :--- |
| **任务圆满完成** | `[60]`（单次清脆短振） | 绿条闪 1 次，展示结果摘要首句 | 无需人工操作，5 秒后自动恢复表盘 |
| **低/中风险审批到达** | `[80, 90, 80, 90, 220]`（短-短-长） | 琥珀顶栏 + 「批准」「拒绝」大按钮 | 10 分钟未操作自动回退本地终端 |
| **高危命令 / 额度告急（< 10%）** | `[280, 80, 280, 80, 280]`（急促三长振） | 珊瑚红闪烁 + 危险命令关键字标红 | **强制禁用腕端批准按钮**，提示掏手机看 Diff |
| **跨会话 PaperPlane 协作** | `[45, 70, 45]`（轻柔双连振） | 显示「A -> B 递信中」双图标徽章 | 纯告知事件，零打扰自动消隐 |

### 9.5 `magpie-hud` 现有 10 个 MCP 工具的薄桥接升级映射

当前 [plugins/magpie-hud/lib/tools.mjs](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/lib/tools.mjs) 已对外注册 10 个标准 MCP 工具（`list_sessions`、`send_message`、`start_session`、`get_message`、`list_quotas`、`get_usage_summary`、`update_hud_settings`、`get_reset_radar`、`get_ai_briefing`、`get_free_token_deals`）。在双栖演进阶段，须严格保持**出口工具名、参数 Schema 与返回 JSON 契约 100% 向后兼容**，同时按如下规则路由：

1. **只读工具（`list_sessions` / `get_message` / `list_quotas` / `get_usage_summary` / `get_reset_radar` / `get_ai_briefing` / `get_free_token_deals`）**：探测到存活 `daemon.lock` 时经本机 IPC 管道直读 `magpie-deckd` 内存快照（`list_sessions` 默认可附带 `environmentId` 与远端对等节点会话标识，不破坏既有必填字段）；无独立端时无缝回落内置核心。
2. **控制工具（`send_message` / `start_session` / `update_hud_settings`）**：由 `magpie-deckd` 的 `ApprovalGate` 与 `EffectWorker` 统一串行化投递，避免插件进程与独立守护进程同时写同一 `channel/` 队列或 `hud-settings.json` 造成竞态覆盖。
3. **跨仓边界铁律**：始终遵守 [plugins/magpie-hud/index.mjs](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs) 的**单函数导出契约**（绝不导出辅助函数），以及 `honesty.mjs` 对 `source.kind === "mtime"` 强制 `phase === "unknown"` 的零违例红线。

---

*Copyright (c) 2026 鸿枫 (hongmaple). Released under Community License v1.0 (`maple-strike` 开源规范).*
