// 鹊楼 (magpie-hud)：本机 AI coding agent 的桌面 HUD，一个插件两半。
//
// 面板半：magpie 窗口里的页面 + 本地 HTTP 服务（lib/pageservice.mjs，
// 安全形状与启动协议见彼处注释）。
// 工具半：五个 MCP 工具（lib/tools.mjs）经 magpie 的插件工具 MCP 服务
// 器（internal/gateway/tools_mcp.go，/mcp/magpie/tools）对所有能接 MCP
// 的 agent 可用：list_sessions / send_message / start_session /
// get_message / list_quotas。语义照 Agent HUD（F:/maple/agent-hud-open，
// 仅参考不修改）的 messaging crate。
// 数据引擎（会话扫描 / journal / 额度）在本插件 lib 里，两半共用；
// 引擎加载失败只降级面板（requires），工具半照常返回。
//
// 入口只导出这一个插件函数：host 把入口导出的每个函数都当作一个插件
// 运行（magpie-nest 同款约定），多导出一个辅助函数都会被当成插件跑掉。
import { AGENTS_TOOLS, createAgentsTools } from "./lib/tools.mjs";
import { pageServicePort, startPageService, stopPageServices } from "./lib/pageservice.mjs";
import { bridgeEngine, startQuotaSampler } from "./lib/engine.mjs";
import { probeDeckBridge } from "./lib/deck-bridge.mjs";
import {
  desktopAlive,
  desktopBinary,
  desktopStatus,
  desktopWanted,
  ensureAndLaunchDesktop,
  launchDesktop,
  noteLaunch,
  stopDesktop,
} from "./lib/desktop.mjs";

let shutdownHooked = false;
function registerShutdownCleanup() {
  if (shutdownHooked) return;
  shutdownHooked = true;
  const cleanup = () => {
    try { stopDesktop({ keepWanted: true }); } catch { /* ignore */ }
    Promise.resolve(stopPageServices()).catch(() => {});
  };
  for (const sig of ["SIGTERM", "SIGINT"]) {
    try { process.once(sig, cleanup); } catch { /* ignore */ }
  }
}

export const MagpieHudPlugin = async (input, options) => {
  registerShutdownCleanup();
  const deckBridge = await probeDeckBridge();
  if (deckBridge) {
    noteLaunch({ wanted: false, started: false, reason: "delegated to magpie-deckd" });
    const wantedPort = pageServicePort(options);
    if (wantedPort != null && wantedPort !== deckBridge.httpPort) {
      const fallbackEngine = await bridgeEngine();
      const service = await startPageService(options, fallbackEngine, { deckBridge });
      if (service?.error) console.error("magpie-hud page service:", service.error);
    }
    return { tool: createAgentsTools({ deckBridge }) };
  }

  const engine = await bridgeEngine();
  const service = await startPageService(options, engine);
  if (service?.error) console.error("magpie-hud page service:", service.error);
  if (engine) startQuotaSampler(engine); // 额度时序：10 分钟一采

  // 原生 HUD 桥：装好插件就把系统级桌面 HUD 拉起来（option desktop:false 可关）
  // enabled:false 是持久开关（用户在设置页关掉 HUD），优先级高于默认开启
  let hudSettings = null;
  try {
    const { readSettings } = await import("./lib/settings.mjs");
    hudSettings = readSettings();
  } catch { /* 设置读不到就当没关 */ }
  if (service?.port && !service?.error && desktopWanted(options, hudSettings)) {
    if (desktopBinary()) {
      const hud = noteLaunch({ wanted: true, ...launchDesktop({ port: service.port }) });
      if (hud.started) {
        console.error("magpie-hud desktop: started pid " + hud.pid + " (" + hud.bin + ")");
        // 创建了进程 ≠ 窗口出现了：2 秒后回看一眼；单实例复用已有 HUD 时会以 exit 0 退出且无 failMark，不误报。
        setTimeout(() => {
          const st = desktopStatus();
          if (!desktopAlive(hud.pid) && st.failMark) {
            console.error(
              "magpie-hud desktop: process exited abnormally (code " + (st.failMark.code ?? "?") + "); check the .failed mark beside the plugin",
            );
          }
        }, 2000).unref?.();
      } else {
        console.error("magpie-hud desktop: " + hud.reason);
      }
    } else if (process.env.MAGPIE_HUD_OFFLINE !== "1" && process.env.MAGPIE_HUD_INTEL_OFFLINE !== "1") {
      // 轻量 npm 包首次装载：后台按需从 GitHub Releases 拉取当前系统原生 HUD 二进制，不阻塞插件装载
      noteLaunch({ wanted: true, started: false, reason: "正在按需获取当前平台桌面 HUD…" });
      ensureAndLaunchDesktop({ port: service.port })
        .then((res) => {
          if (res?.started) console.error("magpie-hud desktop: downloaded & started pid " + res.pid);
          else if (res?.error) console.error("magpie-hud desktop download: " + res.error);
        })
        .catch(() => {});
    } else {
      noteLaunch({ wanted: true, started: false, reason: "离线模式未下载桌面引擎" });
    }
  } else if (service?.port) {
    // 用户关掉了（或环境变量/option 禁用）：面板上要能看出「不是坏了，是关了」
    noteLaunch({ wanted: false, started: false, reason: "已按设置关闭" });
  }
  return { tool: AGENTS_TOOLS };
};
