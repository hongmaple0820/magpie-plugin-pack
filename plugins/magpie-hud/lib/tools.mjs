// 鹊楼的 5 个工具（magpie tool 钩子：{name: {description, args, execute}}）。
//
// args 用完整 JSON Schema（host.js 的 argsSchema 原样放行，工具自查）；
// execute 返回字符串（原样）或对象（JSON 序列化）。
// 语义照 Agent HUD 的 messaging/tools.rs；list_quotas 是 v2.1 追加的额度工具
// （M-U2 已实现 Claude + Codex，协议照 agents crate 的 account 读取器）。
import { listSessions } from "./sessions.mjs";
import { listQuotas } from "./usage/index.mjs";
import { tokenUsage } from "./usage/tokens.mjs";
import { providerQuotas } from "./usage/provider-quotas.mjs";
import { recommendQuotas } from "./usage/recommendations.mjs";
import { readSettings, writeSettings, HUD_MODES, POSITIONS, POLARITIES, CURRENCIES } from "./settings.mjs";
import { createMessaging } from "./messaging.mjs";

const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };

export const AGENTS_TOOLS = {
  list_sessions: {
    description:
      "List the AI coding agent sessions on this computer that this plugin sees across magpie-supported agents (Claude Code, Codex, DeepSeek Harness, Antigravity, Gemini CLI, OpenCode, MiMo Code, Kilo Code, Qwen Code, CodeBuddy, WorkBuddy, WorkBuddy AI, Cline, Roo Code, Qoder, Qoder CN, ZCode, Kimi Code, OpenClaw, Pi, omp, Goose, Hermes, Droid, Copilot CLI, Devin): id, client, title, project folder, state/phase, source honesty metadata, reachable (Claude: plugin check-in within 20 s; Codex: queue delivery; others: read-only) and self. startFolders says where start_session can open a session for each client. Read-only.",
    args: NO_ARGS,
    execute: async () => JSON.stringify(await listSessions(), null, 2),
  },
  send_message: {
    description:
      "Send text to another agent session on this computer (an id from list_sessions). It never interrupts a turn in progress: a Claude Code recipient with the magpie-agents plugin installed takes it as a new turn once it is idle; a Codex recipient takes it through its own queue once it opens the thread. Returns at once with a message id and state queued, or refused with the reason; read the answer later with get_message. Pass reply_to with the id of a message you received to answer it: the reply goes back to its sender. After a number of passes back and forth with no word from the user (10 unless changed), further messages are refused until the user steps in.",
    args: {
      type: "object",
      properties: {
        to: { type: "string", description: "The recipient session's id from list_sessions; with reply_to it may be left out to answer the sender." },
        text: { type: "string", description: "What to send, whole." },
        reply_to: { type: "string", description: "The id of a message you received that this answers." },
      },
      required: ["text"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const messaging = createMessaging();
      const rows = (await listSessions()).sessions;
      // MCP 参数是蛇形（reply_to），send 收驼峰（replyTo）。
      const out = await messaging.send(
        { to: args.to, text: args.text, replyTo: args.reply_to },
        { allSessions: rows },
      );
      return JSON.stringify(out, null, 2);
    },
  },
  start_session: {
    description:
      "Start a new Claude Code or Codex session with text as its first user prompt, and return the new session's id. The folder argument opens it in a project folder that exists on this computer; without one it starts in its own task folder. Counts as one pass, like send_message. Returns a message id with state started; get_message gives the new session's id and its first answer. Besides started it answers state refused with a reason (no text, unknown client, the client's folder does not exist, the per-user message limit is reached) or state uncertain with a reason (the client's command could not be run, or it ran without reporting a job id) — uncertain means the turn may or may not have started, check list_sessions before retrying.",
    args: {
      type: "object",
      properties: {
        client: { type: "string", description: "Which client to start: claude or codex." },
        folder: { type: "string", description: "Project folder to open the session in (optional)." },
        text: { type: "string", description: "The first prompt for the new session." },
        withoutFolder: { type: "boolean", description: "Start without a folder even when folder is given." },
      },
      required: ["client"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const messaging = createMessaging();
      const listing = await listSessions();
      const out = await messaging.start(args, { allSessions: listing.sessions, startFolders: listing.startFolders });
      return JSON.stringify(out, null, 2);
    },
  },
  get_message: {
    description:
      "Read where a message you sent stands and, once its recipient's turn ended, that turn's last answer. state: queued (waiting for the recipient to take it), taken, started (the recipient is working on it), done (answer below), replied (the recipient answered with send_message), refused, expired, unknown. Read-only.",
    args: {
      type: "object",
      properties: {
        id: { type: "string", description: "The message id send_message returned." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const messaging = createMessaging();
      return JSON.stringify(messaging.get(args.id), null, 2);
    },
  },
  list_quotas: {
    description:
      "Read usage quotas for both local coding agents (Claude Code, Codex) and all configured magpie providers (from ~/.config/magpie/quotas.json, including inkstone, gemini-code-assist, raccoon, loomy, qoder, etc.): plan limits, usage percentages, remaining balances, and reset times. Read-only.",
    args: NO_ARGS,
    execute: async () => JSON.stringify(await listQuotas(), null, 2),
  },
  get_usage_summary: {
    description:
      "Summarize local AI usage, estimated spend, cache hit rate & savings, gateway TTFT/error health, top providers/models, and smart quota recommendations for a time window (24h, 7d, 30d, or 90d). Read-only.",
    args: {
      type: "object",
      properties: {
        period: { type: "string", enum: ["24h", "7d", "30d", "90d"], description: "Time period to aggregate (default 24h)." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const period = ["24h", "7d", "30d", "90d"].includes(args?.period) ? args.period : "24h";
      const usage = tokenUsage(period);
      const wide = providerQuotas();
      const recommendations = recommendQuotas({ providers: wide.providers });
      return JSON.stringify({
        period,
        source: usage.source,
        totals: usage.totals,
        cost: usage.cost,
        health: usage.health ?? null,
        byProvider: usage.byProvider ?? {},
        topModels: (usage.byModel ?? []).slice(0, 6),
        recommendations,
      }, null, 2);
    },
  },
  update_hud_settings: {
    description:
      "Read or update Magpie HUD (鹊楼) desktop HUD & cockpit settings: switch HUD mode (bar, orb, dock), screen position, theme (auto, dark, light), opacity, quota polarity (remaining or used), currency (USD or CNY), privacy mode, or active-only filter. Call with empty object to read current settings.",
    args: {
      type: "object",
      properties: {
        enabled: { type: "boolean", description: "Enable or disable the desktop HUD window." },
        hudMode: { type: "string", enum: HUD_MODES, description: "HUD layout mode: bar, orb, or dock." },
        position: { type: "string", enum: POSITIONS, description: "Screen anchor position." },
        theme: { type: "string", enum: ["auto", "dark", "light"], description: "Color theme." },
        opacity: { type: "number", minimum: 0.4, maximum: 1, description: "HUD glass background opacity (0.4 to 1)." },
        notch: { type: "boolean", description: "Flush top notch style in bar mode." },
        alwaysOnTop: { type: "boolean", description: "Keep desktop HUD above other windows." },
        quotaPolarity: { type: "string", enum: POLARITIES, description: "Show remaining (default) or used percentage." },
        currency: { type: "string", enum: CURRENCIES, description: "Display currency: USD or CNY." },
        privacyMode: { type: "boolean", description: "Blur sensitive costs, accounts, and paths." },
        onlyActive: { type: "boolean", description: "Show only active/waiting sessions." },
        showAllProviders: { type: "boolean", description: "Show all providers in quota view." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const hasPatch = args && typeof args === "object" && Object.keys(args).length > 0;
      const next = hasPatch ? writeSettings(args) : readSettings();
      return JSON.stringify({ updated: hasPatch, settings: next }, null, 2);
    },
  },
};
