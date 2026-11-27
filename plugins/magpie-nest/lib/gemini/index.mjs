// Gemini Code Assist as a magpie provider.
//
// Three things have to be right or the gateway refuses: the v1internal
// envelope, the client identity headers, and a model name carrying a tier.
// The access token lasts an hour, so a refresh token is not optional.

import {
  ID,
  NAME,
  NPM,
  ENDPOINT_DAILY,
  ENDPOINT_SANDBOX,
  STREAM_PATH,
  IDENTITY_HEADERS,
  DEFAULT_PROJECT,
  modelRows,
  resolveModel,
} from "./constants.mjs";
import { credOf, isExpired, refresh, probeProject } from "./credential.mjs";
import { geminiOAuthMethod } from "./oauth.mjs";
import { newState, foldFrame, parseFrame, drain, completionBody } from "./stream.mjs";
import { createHash } from "node:crypto";

const projectCache = new Map();
const QUOTA_PATH = "/v1internal:retrieveUserQuotaSummary";

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = sortKeys(value[key]);
  return out;
}

export function marshalAlphabetical(value) {
  return JSON.stringify(sortKeys(value));
}

function safeParseArgs(raw) {
  if (raw && typeof raw === "object") return raw;
  if (typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** LRU cache for Gemini thoughtSignature across multi-turn tool calls. */
const signatureStore = new Map();
const SIGNATURE_LIMIT = 2000;

function signatureKey(name, args) {
  return `${name}:${marshalAlphabetical(safeParseArgs(args))}`;
}

export function storeThoughtSignature(name, args, signature) {
  if (!name || !signature) return;
  const key = signatureKey(name, args);
  signatureStore.delete(key);
  signatureStore.set(key, { name, signature });
  while (signatureStore.size > SIGNATURE_LIMIT) {
    const oldest = signatureStore.keys().next().value;
    if (oldest === undefined) break;
    signatureStore.delete(oldest);
  }
}

export function lookupThoughtSignature(name, args) {
  const exact = signatureStore.get(signatureKey(name, args))?.signature;
  if (exact) return exact;
  let latest;
  for (const entry of signatureStore.values()) {
    if (entry.name === name) latest = entry.signature;
  }
  return latest;
}

function expired(message) {
  return Object.assign(new Error(message || "gemini: sign in again"), { status: 401, signIn: "expired" });
}

function errorResponse(error) {
  const status = Number(error?.status) || 500;
  const headers = { "content-type": "application/json" };
  if (error?.signIn) headers["x-magpie-sign-in"] = String(error.signIn);
  return new Response(
    JSON.stringify({
      error: {
        message: String(error?.message ?? error),
        type: error?.signIn === "expired" ? "authentication_error" : "gemini_error",
      },
    }),
    { status, headers },
  );
}

function chunkText(model, delta, finish, usage) {
  return "data: " + JSON.stringify({
    id: "",
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish ?? null }],
    ...(usage ? { usage } : {}),
  }) + "\n\n";
}

/** The web client names a conversation by a hash of its opening, so a retry reuses its cache. */
function sessionIdOf(project, firstUserText) {
  return createHash("sha256").update(project + "\u0000infer\u0000" + firstUserText).digest("hex").slice(0, 32);
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (typeof part === "string" ? part : part?.text ?? "")).join("");
}

/** OpenAI messages to v1internal contents, supporting native tool_calls, thoughtSignature replay, and tool responses. */
export function contentsOf(messages, { dropSignatures = false } = {}) {
  const contents = [];
  const systems = [];
  const callIdToName = new Map();

  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || typeof message !== "object") continue;
    const text = textOf(message?.content).trim();
    if (message?.role === "system" || message?.role === "developer") {
      if (text) systems.push(text);
      continue;
    }

    if (message?.role === "tool") {
      const toolName =
        String(message.name ?? "").trim() ||
        callIdToName.get(String(message.tool_call_id ?? "")) ||
        "tool";
      const part = {
        functionResponse: {
          name: toolName,
          response: { content: text },
        },
      };
      const last = contents[contents.length - 1];
      if (last && last.role === "user") last.parts.push(part);
      else contents.push({ role: "user", parts: [part] });
      continue;
    }

    const parts = [];
    if (text) parts.push({ text });
    if (message?.role === "assistant" && Array.isArray(message.tool_calls)) {
      for (const tc of message.tool_calls) {
        const name = tc?.function?.name;
        if (!name) continue;
        if (tc.id) callIdToName.set(String(tc.id), name);
        const args = safeParseArgs(tc.function.arguments);
        const fcPart = { functionCall: { name, args } };
        if (!dropSignatures) {
          const sig = lookupThoughtSignature(name, args);
          if (sig) fcPart.thoughtSignature = sig;
        }
        parts.push(fcPart);
      }
    }
    if (parts.length === 0) continue;

    const role = message?.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  return { contents, systems };
}

function geminiToolsOf(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  const declarations = [];
  for (const t of tools) {
    const fn = t?.function;
    if (!fn?.name) continue;
    declarations.push({
      name: fn.name,
      ...(fn.description ? { description: fn.description } : {}),
      parameters: fn.parameters ?? { type: "object", properties: {} },
    });
  }
  return declarations.length ? [{ functionDeclarations: declarations }] : undefined;
}

async function* frames(response) {
  if (!response?.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.replace(/\r$/, "");
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload) yield payload;
    }
  }
}

function project(upstream, model) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const state = newState();
      let wroteRole = false;
      try {
        for await (const payload of frames(upstream)) {
          const grew = foldFrame(state, parseFrame(payload), storeThoughtSignature);
          if (!wroteRole && (grew.text || grew.reasoning || grew.toolCalls.length)) {
            controller.enqueue(encoder.encode(chunkText(model, { role: "assistant" })));
            wroteRole = true;
          }
          if (grew.reasoning) controller.enqueue(encoder.encode(chunkText(model, { reasoning_content: grew.reasoning })));
          if (grew.text) controller.enqueue(encoder.encode(chunkText(model, { content: grew.text })));
          for (const tc of grew.toolCalls) {
            controller.enqueue(encoder.encode(chunkText(model, { tool_calls: [tc] })));
          }
        }
        controller.enqueue(encoder.encode(chunkText(model, {}, state.finishReason || "stop", state.usage)));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (error) {
        controller.enqueue(
          encoder.encode("data: " + JSON.stringify({ error: { message: String(error?.message ?? error) } }) + "\n\n"),
        );
      } finally {
        controller.close();
      }
    },
  });
}

export const GeminiPlugin = async () => ({
  async config(cfg) {
    cfg.provider ??= {};
    cfg.provider[ID] ??= {};
    const provider = cfg.provider[ID];
    provider.name ??= NAME;
    provider.npm ??= NPM;
    provider.api ??= ENDPOINT_DAILY;
    provider.models = { ...(provider.models ?? {}), ...modelRows() };
  },

  provider: {
    id: ID,
    async models(provider) {
      return provider?.models ?? modelRows();
    },
  },

  auth: {
    provider: ID,
    maxConcurrency: 2,
    methods: [
      geminiOAuthMethod(),
      {
        type: "api",
        label: "粘贴 Google 凭据 JSON",
        placeholder: '{"access_token":"…","refresh_token":"…","expiry":…}',
      },
    ],

    /** Renew the hour-long access token; the project travels with the account. */
    async refresh(auth) {
      const cred = credOf(auth);
      if (!cred) throw expired("gemini: paste the credential JSON again");
      try {
        const next = await refresh(cred);
        return {
          key: JSON.stringify({
            access_token: next.accessToken,
            refresh_token: next.refreshToken,
            expiry: next.expiry,
            ...(next.project ? { cloudaicompanionProject: next.project } : {}),
          }),
          ...(next.expiry ? { expires: next.expiry } : {}),
        };
      } catch (error) {
        if (error?.signIn) throw expired(error.message);
        throw error;
      }
    },

    async loader(getAuth) {
      return {
        baseURL: ENDPOINT_DAILY,
        apiKey: "",
        async fetch(input, init) {
          const request = new Request(input, init);
          try {
            const path = new URL(request.url).pathname;
            if (request.method !== "POST" || !path.endsWith("/chat/completions")) {
              throw Object.assign(
                new Error("gemini: " + request.method + " " + path + " is not served by this provider"),
                { status: 404 },
              );
            }
            let cred = credOf(await getAuth());
            if (!cred?.accessToken) throw expired("gemini: paste the credential JSON");
            if (isExpired(cred)) cred = await refresh(cred);

            let projectId = cred.project || projectCache.get(cred.accessToken);
            if (!projectId) {
              projectId = (await probeProject(cred.accessToken)) || DEFAULT_PROJECT;
              projectCache.set(cred.accessToken, projectId);
            }

            const body = await request.json();
            const model = resolveModel(body?.model);
            const gTools = body?.tool_choice === "none" ? undefined : geminiToolsOf(body?.tools);

            const sendAttempt = async (endpoint, dropSignatures) => {
              const { contents, systems } = contentsOf(body?.messages, { dropSignatures });
              if (contents.length === 0) {
                throw Object.assign(new Error("gemini: the request had no content to send"), { status: 400 });
              }
              const maxOutputTokens = body.max_tokens ?? 64000;
              const inner = {
                contents,
                generationConfig: {
                  maxOutputTokens,
                  thinkingConfig: { includeThoughts: true },
                  ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
                },
                sessionId: sessionIdOf(projectId, contents[0]?.parts?.[0]?.text ?? ""),
              };
              if (systems.length) inner.systemInstruction = { role: "system", parts: [{ text: systems.join("\n\n") }] };
              if (gTools) {
                inner.tools = gTools;
                inner.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
              }
              const envelope = {
                model,
                project: projectId,
                request: inner,
                requestId: `magpie-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
                userAgent: "antigravity",
              };
              return await fetch(endpoint + STREAM_PATH, {
                method: "POST",
                headers: { ...IDENTITY_HEADERS, Authorization: "Bearer " + cred.accessToken, "Content-Type": "application/json" },
                body: marshalAlphabetical(envelope),
                ...(request.signal ? { signal: request.signal } : {}),
              });
            };

            let upstream = await sendAttempt(ENDPOINT_DAILY, false);
            if (!upstream.ok) {
              let errText = await upstream.text().catch(() => "");
              if (/thought_?signature|signature (?:is )?(?:invalid|missing|required)/i.test(errText)) {
                upstream = await sendAttempt(ENDPOINT_DAILY, true);
                if (!upstream.ok) errText = await upstream.text().catch(() => "");
              }
              if (!upstream.ok && (upstream.status === 403 || upstream.status === 404)) {
                upstream = await sendAttempt(ENDPOINT_SANDBOX, false);
                if (!upstream.ok) errText = await upstream.text().catch(() => "");
              }
              if (!upstream.ok) {
                const out = new Headers(upstream.headers);
                out.delete("content-length");
                out.delete("content-encoding");
                if (upstream.status === 401) out.set("x-magpie-sign-in", "expired");
                const isQuota = upstream.status === 429 || (upstream.status === 400 && /quota|rate limit|resource_exhausted/i.test(errText));
                return new Response(errText, { status: isQuota ? 429 : upstream.status, headers: out });
              }
            }

            if (body.stream === true) {
              return new Response(project(upstream, model), {
                status: 200,
                headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
              });
            }
            const state = await drain(upstream, storeThoughtSignature);
            return Response.json(completionBody(state, model));
          } catch (error) {
            return errorResponse(error);
          }
        },
      };
    },

    async usage(getAuth) {
      let cred = credOf(await getAuth());
      if (!cred?.accessToken) return { error: "请先登录 Gemini Code Assist", windows: [] };
      try {
        if (isExpired(cred)) cred = await refresh(cred);
        const projectId = cred.project || projectCache.get(cred.accessToken) || (await probeProject(cred.accessToken)) || DEFAULT_PROJECT;
        const res = await fetch(ENDPOINT_SANDBOX + QUOTA_PATH, {
          method: "POST",
          headers: { ...IDENTITY_HEADERS, Authorization: "Bearer " + cred.accessToken, "Content-Type": "application/json" },
          body: marshalAlphabetical({ project: projectId }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          return { error: `额度查询失败（HTTP ${res.status}）`, windows: [], signIn: res.status === 401 ? "expired" : "kept" };
        }
        const payload = await res.json().catch(() => ({}));
        const labels = { "gemini-5h": ["5 小时", 5 * 3600], "gemini-weekly": ["7 天", 7 * 24 * 3600] };
        const windows = [];
        for (const row of Array.isArray(payload?.buckets) ? payload.buckets : []) {
          const meta = labels[row?.bucketId];
          if (!meta) continue;
          const rem = typeof row.remainingFraction === "number" && Number.isFinite(row.remainingFraction) ? row.remainingFraction : null;
          if (rem === null) continue;
          const usedPct = Math.round(Math.max(0, Math.min(1, 1 - rem)) * 100);
          windows.push({
            name: meta[0],
            amount: usedPct,
            limit: 100,
            unit: "%",
            span: meta[1],
            display: `剩余 ${Math.round(rem * 100)}%`,
            ...(typeof row.resetTime === "string" && !Number.isNaN(Date.parse(row.resetTime)) ? { resetsAt: row.resetTime } : {}),
          });
        }
        return { plan: "Code Assist", windows };
      } catch (error) {
        return { error: String(error?.message ?? error), windows: [], signIn: "kept" };
      }
    },
  },
});
