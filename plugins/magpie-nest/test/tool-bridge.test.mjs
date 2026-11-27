import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyToolsToCompletion,
  flattenTranscript,
  hasToolsActive,
  parseToolCallsFromText,
  wrapStreamWithToolBridge,
} from "../lib/bridge/toolBridge.mjs";

const SAMPLE_TOOLS = [
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a file from disk",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
];

test("flattenTranscript preserves multi-turn history, assistant tool_calls, and tool results", () => {
  const out = flattenTranscript(
    [
      { role: "system", content: "You are a coding assistant." },
      { role: "user", content: "Inspect app.js" },
      {
        role: "assistant",
        content: "Let me read it.",
        tool_calls: [{ id: "c1", type: "function", function: { name: "read_file", arguments: '{"path":"app.js"}' } }],
      },
      { role: "tool", tool_call_id: "c1", name: "read_file", content: "console.log('hi')" },
      { role: "user", content: "What does it print?" },
    ],
    { tools: SAMPLE_TOOLS },
  );

  assert.match(out, /You are a coding assistant\./);
  assert.match(out, /## Available Tools/);
  assert.match(out, /\[call:read_file\]\{"path":"app\.js"\}\[\/call\]/);
  assert.match(out, /\[TOOL_RESULT for c1 \(read_file\)\]\nconsole\.log\('hi'\)/);
  assert.match(out, /User: What does it print\?/);
});

test("hasToolsActive respects tool_choice none", () => {
  assert.equal(hasToolsActive(SAMPLE_TOOLS, "auto"), true);
  assert.equal(hasToolsActive(SAMPLE_TOOLS, "none"), false);
  assert.equal(hasToolsActive([], "auto"), false);
});

test("parseToolCallsFromText parses balanced nested JSON inside [function_calls]", () => {
  const raw = 'Sure!\n[function_calls]\n[call:edit_file]{"path":"a.js","meta":{"nested":"{brace}"}}[/call]\n[/function_calls]';
  const { content, toolCalls } = parseToolCallsFromText(raw);
  assert.equal(content, "Sure!");
  assert.equal(toolCalls.length, 1);
  assert.equal(toolCalls[0].function.name, "edit_file");
  assert.deepEqual(JSON.parse(toolCalls[0].function.arguments), { path: "a.js", meta: { nested: "{brace}" } });
});

test("parseToolCallsFromText supports XML <tool_use> and bare JSON array fallbacks", () => {
  const xml = '<tool_use><name>run_cmd</name><arguments>{"cmd":"ls"}</arguments></tool_use>';
  const r1 = parseToolCallsFromText(xml);
  assert.equal(r1.toolCalls.length, 1);
  assert.equal(r1.toolCalls[0].function.name, "run_cmd");

  const arr = '[{"name":"read_file","arguments":{"path":"README.md"}}]';
  const r2 = parseToolCallsFromText(arr);
  assert.equal(r2.toolCalls.length, 1);
  assert.equal(r2.toolCalls[0].function.name, "read_file");
});

test("applyToolsToCompletion converts tool call text into OpenAI tool_calls message", () => {
  const comp = {
    choices: [{ index: 0, message: { role: "assistant", content: '[function_calls][call:read_file]{"path":"x.js"}[/call][/function_calls]' }, finish_reason: "stop" }],
  };
  const next = applyToolsToCompletion(comp, true);
  assert.equal(next.choices[0].finish_reason, "tool_calls");
  assert.equal(next.choices[0].message.content, null);
  assert.equal(next.choices[0].message.tool_calls[0].function.name, "read_file");
});

test("wrapStreamWithToolBridge converts split-chunk [function_calls] into delta.tool_calls and finish_reason tool_calls", async () => {
  const encoder = new TextEncoder();
  const sseLines = [
    'data: {"id":"1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}\n\n',
    'data: {"id":"1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"Checking "},"finish_reason":null}]}\n\n',
    'data: {"id":"1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"[func"},"finish_reason":null}]}\n\n',
    'data: {"id":"1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"tion_calls][call:read_file]{\\"path\\":\\"index.mjs\\"}[/call][/function_calls]"},"finish_reason":null}]}\n\n',
    'data: {"id":"1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
    "data: [DONE]\n\n",
  ];
  const upstream = new ReadableStream({
    start(c) {
      for (const l of sseLines) c.enqueue(encoder.encode(l));
      c.close();
    },
  });

  const wrapped = wrapStreamWithToolBridge(upstream, { model: "m", hasTools: true });
  const text = await new Response(wrapped).text();
  const chunks = text
    .split("\n\n")
    .filter((b) => b.startsWith("data: ") && b !== "data: [DONE]")
    .map((b) => JSON.parse(b.slice(6)));

  const contentText = chunks.map((c) => c.choices?.[0]?.delta?.content ?? "").join("");
  const emittedCalls = chunks.flatMap((c) => c.choices?.[0]?.delta?.tool_calls ?? []);
  const finishReasons = chunks.map((c) => c.choices?.[0]?.finish_reason).filter(Boolean);

  assert.equal(contentText, "Checking ");
  assert.equal(emittedCalls.length, 1);
  assert.equal(emittedCalls[0].function.name, "read_file");
  assert.equal(emittedCalls[0].function.arguments, '{"path":"index.mjs"}');
  assert.equal(finishReasons.at(-1), "tool_calls");
});
