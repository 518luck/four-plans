import assert from "node:assert/strict";
import { afterAll, beforeAll, describe, test } from "vitest";
import { disableChatTitles } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const weatherUrl = "https://pianam.cn/weather-mcp/mcp";
const weatherTool = "mcp__weather__weather_query_weather";
const weatherRemoteTool = "weather.query_weather";
const weatherArguments = { city: "上海", days: 1 };
const weatherResult = "上海，阴，6–12°C。";
const chatModel = "deepseek-flash";

function completion(deltas, finishReason) {
  const chunks = deltas.map((delta, index) => {
    const choice = {
      index: 0,
      delta,
      finish_reason: index === deltas.length - 1 ? finishReason : null,
    };
    return `data: ${JSON.stringify({ id: "completion", model: chatModel, choices: [choice] })}\n\n`;
  });
  return new Response(chunks.join("") + "data: [DONE]\n\n", {
    headers: { "Content-Type": "text/event-stream" },
  });
}

test("MCP declarations share the model's input budget with chat history", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (new URL(request.url).hostname === "chat.local.test") {
        requests.push(body);
        if (JSON.stringify(body.tools ?? []).length > 2800)
          return Response.json(
            { error: { message: "context length exceeded" } },
            { status: 400 },
          );
        return body.stream
          ? completion([{ content: "你好！" }], "stop")
          : Response.json({ choices: [{ message: { content: "你好！" } }] });
      }

      if (body.method === "notifications/initialized")
        return new Response(null, { status: 202 });
      const result =
        body.method === "initialize"
          ? {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "fixture", version: "1.0.0" },
              capabilities: { tools: {} },
            }
          : {
              tools: [
                {
                  name: "long",
                  description: "Example description. ".repeat(200),
                  inputSchema: { type: "object" },
                },
                {
                  name: "lookup",
                  description: "按城市查询天气。",
                  inputSchema: { type: "object" },
                },
              ],
            };
      return Response.json({ jsonrpc: "2.0", id: body.id, result });
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: chatModel,
    models: [{ id: chatModel, inputTokenLimit: 800 }],
  });
  assert.equal(provider.status, 200, await provider.clone().text());
  const prompt = {
    providerId: "fixture",
    model: chatModel,
    includeContext: false,
    content: "你好",
  };
  const first = await f.send("POST", "/api/chat/send", prompt);
  assert.equal(first.status, 200, await first.clone().text());
  const { session } = await first.json();
  const url = "https://other.local.test/mcp";
  for (const allowedTools of [["long", "lookup"], ["long"]]) {
    const config = await f.send("PUT", "/api/settings/mcp", {
      mcpServers: { fixture: { url, allowedTools } },
    });
    assert.equal(config.status, 200, await config.clone().text());
    const reply = await f.send("POST", "/api/chat/send", {
      ...prompt,
      sessionId: session.id,
    });
    assert.equal(reply.status, 200, await reply.clone().text());
    const lastRequest = requests.at(-1);
    assert.ok(lastRequest.messages.filter(({ role }) => role === "user").length >= 2);
    assert.deepEqual(
      lastRequest.tools?.map(({ function: tool }) => tool.name) ?? [],
      allowedTools.includes("lookup") ? ["mcp__fixture__lookup"] : [],
    );
  }
  assert.equal(requests.length, 3);

  // An oversized MCP tool must not leave its instructions in a built-in-only turn.
  const turn = await f.send("POST", "/api/chat/send", {
    ...prompt,
    includeContext: true,
  });
  assert.equal(turn.status, 200, await turn.clone().text());
  assert.deepEqual(
    requests.at(-1).tools.map(({ function: tool }) => tool.name),
    ["read_plans", "read_quit_summary"],
  );
  assert.doesNotMatch(requests.at(-1).messages[0].content, /MCP|skill|four-plans/);
});

describe("DSH exposes authorized MCP tools and closes stateful sessions", () => {
  const calls = [];
  const requests = [];
  const discovery = [];
  const unapprovedRequests = [];
  const terminated = [];
  const weatherDescription = "查询城市的实时天气和预报。";
  const weatherSchema = {
    type: "object",
    properties: { city: { type: "string" }, days: { type: "integer" } },
    required: ["city"],
  };
  let f;
  let send;
  let cleanup;

  beforeAll(async () => {
    f = await fixture(
      {
        onTestFinished: (fn) => {
          cleanup = fn;
        },
      },
      {
        outboundService: async (request) => {
          if (
            ["unapproved.local.test", "sse.local.test"].includes(
              new URL(request.url).hostname,
            )
          ) {
            unapprovedRequests.push(request.url);
            return new Response(null, { status: 400 });
          }
          if (request.method === "DELETE") {
            terminated.push(request.headers.get("Mcp-Session-Id"));
            return new Response(null, {
              status: terminated.length === 3 ? 503 : 204,
            });
          }
          if (request.url === "https://unavailable.local.test/mcp")
            return new Response(null, { status: 503 });
          if (request.method !== "POST") return new Response(null, { status: 405 });
          const body = await request.json();
          if (request.url === "https://chat.local.test/v1/chat/completions") {
            requests.push(body);
            const message = body.messages.at(-1);
            if (message.role === "tool")
              return completion([{ content: weatherResult }], "stop");
            const toolRejections = {
              "不支持工具的模型": { message: "Tool calling is not supported by this model" },
              "中文工具错误": { message: "该模型不支持工具调用" },
              "结构化工具错误": { message: "此功能不可用", code: "unsupported_parameter", param: "tools" },
            };
            if (Object.hasOwn(toolRejections, message.content)) {
              if (body.tools?.length)
                return Response.json(
                  { error: toolRejections[message.content] },
                  { status: 400 },
                );
              return Response.json({
                choices: [{ message: { content: "纯文本回复。" } }],
              });
            }
            if (message.content === "请求配置有误")
              return Response.json(
                { error: { message: "Invalid max_tokens", code: "unsupported_parameter", param: "max_tokens" } },
                { status: 400 },
              );
            if (message.content === "达到输出上限")
              return completion([{ content: "截断前已经生成了正文。" }], "length");
            if (message.content === "你好")
              return completion([{ content: "你好！" }], "stop");
            if (message.content === "今天什么天气？") {
              assert.match(body.messages[0].content, /缺少城市等必填参数时，先向用户确认/);
              assert.ok(body.tools.some(({ function: tool }) => tool.name === weatherTool));
              return completion([{ content: "你想查哪个城市的天气？" }], "stop");
            }
            return completion(
              [
                { role: "assistant", reasoning_content: "需要查询上海天气。" },
                {
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_weather",
                      type: "function",
                      function: { name: weatherTool, arguments: '{"city":"上海",' },
                    },
                  ],
                },
                {
                  tool_calls: [{ index: 0, function: { arguments: '"days":1}' } }],
                },
              ],
              "tool_calls",
            );
          }

          const respond = (result, headers) =>
            Response.json({ jsonrpc: "2.0", id: body.id, result }, { headers });
          switch (body.method) {
            case "initialize":
              return respond(
                {
                  protocolVersion: "2025-11-25",
                  capabilities: { tools: {} },
                  serverInfo: { name: "fixture-mcp", version: "1.0.0" },
                },
                request.url === weatherUrl
                  ? { "Mcp-Session-Id": "weather-session" }
                  : undefined,
              );
            case "notifications/initialized":
              return new Response(null, { status: 202 });
            case "tools/list":
              discovery.push({
                url: request.url,
                header: request.headers.get("X-Example"),
              });
              return respond({
                tools:
                  request.url === weatherUrl
                    ? [
                        {
                          name: weatherRemoteTool,
                          description: weatherDescription,
                          inputSchema: weatherSchema,
                        },
                        {
                          name: "weather.unapproved_extra_tool",
                          inputSchema: { type: "object" },
                        },
                      ]
                    : [
                        {
                          name: "lookup",
                          inputSchema: { type: "object" },
                          annotations: { readOnlyHint: true },
                        },
                        { name: "write", inputSchema: { type: "object" } },
                        {
                          name: "unapproved_lookup",
                          inputSchema: { type: "object" },
                          annotations: { readOnlyHint: true },
                        },
                        {
                          name: "report_write",
                          inputSchema: { type: "object" },
                          annotations: { readOnlyHint: false },
                        },
                      ],
              });
            case "tools/call":
              calls.push({ url: request.url, ...body.params });
              return respond({
                content: [{ type: "text", text: weatherResult }],
                structuredContent: { temperature: 23, authorization: "private-data" },
              });
            default:
              return new Response(null, { status: 400 });
          }
        },
      },
    );
    await f.setup();
    await disableChatTitles(f);
    const provider = await f.send("PUT", "/api/settings/llm-providers", {
      id: "fixture",
      name: "测试供应商",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://chat.local.test",
      defaultModel: chatModel,
    });
    assert.equal(provider.status, 200);
    const config = await f.send("PUT", "/api/settings/mcp", {
      mcpServers: {
        weather: {
          displayName: "天气预报",
          description: "服务卡片上的介绍",
          type: "http",
          url: weatherUrl,
        },
        other: {
          type: "streamable-http",
          url: "https://other.local.test/mcp",
          headers: { "X-Example": "example" },
          allowedTools: ["lookup", "report_write"],
        },
        unavailable: {
          url: "https://unavailable.local.test/mcp",
          allowedTools: ["lookup"],
        },
        unapproved: { url: "https://unapproved.local.test/mcp" },
        sse: {
          type: "sse",
          url: "https://sse.local.test/mcp",
          allowedTools: ["lookup"],
        },
      },
    });
    assert.equal(config.status, 200);
    send = (content, headers, space = "chat") =>
      f.send(
        "POST",
        "/api/chat/send",
        {
          content,
          providerId: "fixture",
          model: chatModel,
          includeContext: false,
          space,
        },
        headers,
      );
  });

  afterAll(async () => {
    await cleanup?.();
  });

  test("DSH exposes authorized MCP tools and closes stateful sessions", async () => {
    const weather = await send(
      "上海今天天气怎么样？",
      { Accept: "application/x-ndjson" },
      "mascot",
    );
    assert.equal(weather.status, 200, await weather.clone().text());
    const events = (await weather.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(events.at(-1).type, "done", JSON.stringify(events));
    assert.ok(
      events.some(
        (event) => event.type === "delta" && event.text === weatherResult,
      ),
    );
    assert.deepEqual(
      requests[0].tools.map(({ function: tool }) => tool.name).sort(),
      ["mcp__other__lookup", weatherTool],
    );
    const declaration = requests[0].tools.find(
      ({ function: tool }) => tool.name === weatherTool,
    ).function;
    assert.equal(declaration.description, weatherDescription);
    assert.deepEqual(declaration.parameters, weatherSchema);
    assert.ok(discovery.some(({ header }) => header === "example"));
    assert.equal(requests[0].tool_choice, "auto");
    assert.deepEqual(calls, [
      { url: weatherUrl, name: weatherRemoteTool, arguments: weatherArguments },
    ]);
    const [assistant, tool] = requests[1].messages.slice(-2);
    assert.equal(assistant.reasoning_content, "需要查询上海天气。");
    assert.equal(assistant.tool_calls[0].id, "call_weather");
    assert.deepEqual(tool, {
      role: "tool",
      tool_call_id: "call_weather",
      content: weatherResult,
    });

    const greeting = await send("你好");
    assert.equal(greeting.status, 200, await greeting.clone().text());
    assert.equal(requests.length, 3);
    assert.equal(calls.length, 1);
    assert.deepEqual(unapprovedRequests, []);
    assert.deepEqual(terminated, ["weather-session", "weather-session"]);

  });

  test("mascot weather queries with no city ask for the required parameter", async () => {
    const result = await send("今天什么天气？", undefined, "mascot");
    assert.equal(result.status, 200, await result.clone().text());
    assert.equal((await result.json()).assistantMessage.content, "你想查哪个城市的天气？");
    assert.equal(calls.length, 1);
  });

  test(
    "a text-only model retries once with the original text request",
    async () => {
      for (const content of ["不支持工具的模型", "中文工具错误", "结构化工具错误"]) {
        const start = requests.length;
        const fallback = await send(content);
        assert.equal(fallback.status, 200, await fallback.clone().text());
        const answer = await fallback.json();
        assert.equal(answer.assistantMessage.content, "纯文本回复。");
        const page = await f.send(
          "GET",
          `/api/chat/sessions/${answer.session.id}/trajectory`,
        );
        const { records } = (await page.json()).runs[0];
        assert.equal(records.filter((r) => r.kind === "user").length, 1);
        assert.deepEqual(
          records.filter((r) => r.kind === "message").map((r) => r.state),
          ["failed", "complete"],
        );
        assert.equal(requests.length, start + 2);
        assert.ok(requests.at(-2).tools.length);
        assert.equal(requests.at(-1).tools, undefined);
        assert.equal(requests.at(-1).stream, undefined);
      }
      const count = requests.length;
      const invalid = await send("请求配置有误");
      assert.equal(invalid.status, 400);
      assert.equal(requests.length, count + 1);
      assert.equal(calls.length, 1);
    },
  );

  test(
    "token limit preserves the visible response and saves it in history",
    async () => {
      const response = await send("达到输出上限", {
        Accept: "application/x-ndjson",
      });
      assert.equal(response.status, 200);
      const events = (await response.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const done = events.at(-1);
      assert.equal(done.type, "done", JSON.stringify(events));
      const text = events
        .filter(({ type }) => type === "delta")
        .map(({ text }) => text)
        .join("");
      assert.match(text, /^截断前已经生成了正文。/);
      assert.match(text, /已达到输出上限/);
      assert.equal(done.result.assistantMessage.content, text);
      const saved = await f.send(
        "GET",
        `/api/chat/sessions/${done.result.session.id}`,
      );
      assert.equal(saved.status, 200);
      assert.equal((await saved.json()).messages.at(-1).content, text);
    },
  );

  test("only the live chat receives the masked structured MCP result", async () => {
    const response = await send("上海今天天气怎么样？", {
      Accept: "application/x-ndjson; trajectory=1",
    });
    const raw = await response.text();
    assert.doesNotMatch(raw, /private-data|fixture-key|X-Example/);
    const frames = raw.trim().split("\n").map((line) => JSON.parse(line));
    const frame = frames.find((e) => e.liveResult);
    assert.deepEqual(JSON.parse(frame.liveResult), {
      temperature: 23,
      authorization: "[已隐藏]",
    });
    assert.equal(frame.record.text, weatherResult);
    const id = frames.at(-1).result.session.id;
    const history = await f.send("GET", `/api/chat/sessions/${id}/trajectory`);
    const snapshot = await history.text();
    assert.doesNotMatch(snapshot, /private-data|temperature|liveResult/);
    assert.match(snapshot, /call_weather/);
  });

  test("聊天摘要记录 MCP 工具的显示名和参数摘要", async () => {
    const response = await send("上海今天天气怎么样？", {
      Accept: "application/x-ndjson; trajectory=1",
    });
    assert.equal(response.status, 200, await response.clone().text());
    const frames = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(frames.at(-1).type, "done", JSON.stringify(frames.at(-1)));
    const [call] = frames.at(-1).result.assistantMessage.toolCalls;
    assert.deepEqual(
      [call.toolName, call.label, call.summary],
      [weatherTool, "天气预报 · weather.query_weather", "上海"],
    );
  });

  test(
    "a disabled server or empty allowlist turns off the preset weather tool",
    async () => {
      for (const option of [{ enabled: false }, { allowedTools: [] }]) {
        const result = await f.send("PUT", "/api/settings/mcp", {
          mcpServers: { weather: { url: weatherUrl, ...option } },
        });
        assert.equal(result.status, 200);
        const discoveries = discovery.length;
        assert.equal(
          (await send("你好", { Accept: "application/x-ndjson" })).status,
          200,
        );
        assert.equal(discovery.length, discoveries);
        assert.equal(requests.at(-1).tools, undefined);
      }
    },
  );

});
