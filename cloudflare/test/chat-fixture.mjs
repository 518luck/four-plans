import assert from "node:assert/strict";

// Pi requests an event stream whenever a tool is available, even for JSON chat clients.
export function completion(
  content,
  { stream, model } = {},
  toolNames = [],
  usage,
) {
  if (!stream)
    return Response.json({ choices: [{ message: { content } }], usage });
  const delta = toolNames.length
    ? {
        tool_calls: toolNames.map((name, index) => ({
          index,
          id: `call_${index}`,
          type: "function",
          function:
            typeof name === "string"
              ? { name, arguments: "{}" }
              : { name: name.name, arguments: JSON.stringify(name.args) },
        })),
      }
    : { content };
  const finish_reason = toolNames.length ? "tool_calls" : "stop";
  const chunk = {
    id: "reply",
    model,
    choices: [{ index: 0, delta, finish_reason }],
  };
  const trailer = usage
    ? `data: ${JSON.stringify({ choices: [], usage })}\n\n`
    : "";
  return new Response(
    `data: ${JSON.stringify(chunk)}\n\n${trailer}data: [DONE]\n\n`,
    {
      headers: { "Content-Type": "text/event-stream" },
    },
  );
}

// Keep tests that script a specific sequence of reply requests focused on that sequence.
export async function disableChatTitles(f) {
  const response = await f.send("PATCH", "/api/chat/runtime-plugins", {
    name: "SessionTitleService",
    enabled: false,
  });
  assert.equal(response.status, 200, await response.text());
}

export async function* chatEvents(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^application\/x-ndjson/);
  let pending = "";
  for await (const chunk of response.body.pipeThrough(
    new TextDecoderStream(),
  )) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop();
    for (const line of lines) yield JSON.parse(line);
  }
  assert.equal(pending, "");
}

// Decode the plain text transcript sent by the DSH summary request.
export function summaryInput(prompt) {
  const conversation = prompt.match(
    /^<conversation>\n([\s\S]*?)\n<\/conversation>/,
  );
  assert.ok(conversation, "expected the conversation envelope");
  return {
    previousSummary:
      prompt.match(
        /<previous-summary>\n([\s\S]*?)\n<\/previous-summary>/,
      )?.[1] ?? "",
    messages: conversation[1]
      .split(/\n\n(?=\[(?:User|Assistant)\]: )/)
      .map((line) => {
        const [, role, content] = line.match(
          /^\[(User|Assistant)\]: ([\s\S]*)$/,
        );
        return { role: role.toLowerCase(), content };
      }),
  };
}
