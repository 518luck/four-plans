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
          function: { name, arguments: "{}" },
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
