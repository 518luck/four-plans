# AI 聊天与多云

[聊天页](../../web/src/AiChatPage.tsx)和[看板输入框](../../web/src/BoardChatInput.tsx)通过 [sendAiChatMessage](../../web/src/api.ts) 请求 `POST /api/chat/send`。Worker 使用 D1 的 `ai_chat_sessions` 存储会话设置与摘要，`ai_chat_messages` 保存完整消息。

## 会话与上下文

- [aiChat.ts](../../cloudflare/src/aiChat.ts) 的 `sendAiChatMessage` 按会话所属的 `space` 选择路径。普通聊天可新建或按 ID 续聊。多云使用 [mascotSessionId](../../cloudflare/src/mascotConversation.ts) 按北京时间日期确定当天会话，看板接话也写入这条会话。
- `includeContext` 控制是否由 [buildAssistantContext](../../cloudflare/src/assistant.ts) 加入今天、三天计划及戒烟摘要。多云还会单独读取[已保存的多云日记](diary.md)。跨天后从新的会话读取聊天历史。
- [loadChatContext](../../cloudflare/src/chatCompaction.ts) 根据输入预算选取历史和摘要，为工具声明预留空间。压缩请求出现供应商错误时可继续使用旧摘要和近期原文。[runChatAgent](../../cloudflare/src/chatAgent.ts) 处理模型及工具调用，结束时释放 [MCP 连接](../../cloudflare/src/mcpTools.ts)。

## 回复何时生效

1. 默认返回 JSON。请求 NDJSON 时，[streamAiChatSend](../../cloudflare/src/index.ts) 在首个事件前保留 HTTP 错误。开始传输后，前端 `readChatStream` 逐段显示 `delta`，收到 `done` 才确认成功，收到 `error` 或提前断流则报错。
2. 生成成功后，Worker 批量写入会话、适用的摘要进度和本轮消息。若有主动开场，连同开场一起保存。传入的 `requestId` 作为回复 ID，避免重试重复写入。已保存的多云开场可由 `completedOpening` 取回。
3. 聊天页停止生成时，`cancelAiChatSend` 用请求 ID 记录取消。取消先完成则迟到回复不能写入。回复已保存时取消接口返回 409，前端保留已完成的发送结果。

## 验证

运行 `make test`，重点看[前端流式解析与取消](../../web/test/ai-chat.test.mjs)、[会话写入与压缩](../../cloudflare/test/ai-chat.test.mjs)、[每日会话](../../cloudflare/test/mascot-conversation.test.mjs)、[上下文](../../cloudflare/test/assistant.test.mjs)、[技能加载](../../cloudflare/test/ai-chat-skills.test.mjs)和 [MCP 工具](../../cloudflare/test/mcp-chat.test.mjs)。
