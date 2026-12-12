# AI 聊天与多云

[聊天页](../../web/src/AiChatPage.tsx)和[看板输入框](../../web/src/BoardChatInput.tsx)通过 [sendAiChatMessage](../../web/src/api.ts) 请求 `POST /api/chat/send`。Worker 使用 D1 的 `ai_chat_sessions` 存储会话设置与摘要，`ai_chat_messages` 保存完整消息。

## 会话与上下文

- [aiChat.ts](../../cloudflare/src/aiChat.ts) 的 `sendAiChatMessage` 按会话所属的 `space` 选择路径。普通聊天可新建或按 ID 续聊。多云使用 [mascotSessionId](../../cloudflare/src/mascotConversation.ts) 按北京时间日期确定当天会话，看板接话也写入这条会话。
- `includeContext` 控制这一轮能否使用内置的计划和戒烟记录。多云还会单独读取[已保存的多云日记](diary.md)。跨天后从新的会话读取聊天历史。
- [loadChatContext](../../cloudflare/src/chatCompaction.ts) 根据输入预算选取历史和摘要，为工具声明预留空间。压缩请求出现供应商错误时可继续使用旧摘要和近期原文。

## 更多与聊天能力

[更多](../../web/src/ChatMorePanel.tsx) 分别挂载工具、MCP、技能和角色。切换标签保留未提交的 MCP 草稿。输入栏和助手配置的「管理角色」直接打开角色页。[角色](../../cloudflare/src/aiChatRoles.ts) 提供身份与指令，不决定工具和技能的开关。

- [内置工具](../../cloudflare/src/chatTools.ts) 在服务端注册。[工具页](../../web/src/AiChatToolsPanel.tsx) 通过 `GET /api/chat/tools` 读取开关，`PATCH` 一次只改一个工具，保存在 `settings.chat_tool_modes`。接口只接受开启（`on_demand`）和关闭（`off`）。未设置或原先选了自动附带的工具均按开启处理。开启时仅提供工具声明，模型调用后才读取记录。关闭的工具不会进入本轮工具列表，也不会读取或附带对应记录。若本轮 `includeContext` 为假，两项均不加载。已有对话和日记按各自的规则保留。计划沿用看板的持久计划补齐规则，只返回今天和三天计划中的前六条。
- [MCP](../../cloudflare/src/mcpTools.ts) 单独从 [mcp_config](../../cloudflare/src/mcpConfig.ts) 读取服务。仅连接已启用、有授权列表的 Streamable HTTP 服务，只暴露获准且未声明为可写的工具。单个服务连接失败时，其他来源仍可用。
- [技能](../../cloudflare/src/aiChatSkills.ts) 通过 `PATCH /api/chat/skills` 更新单项开关。[迁移 0034](../../cloudflare/migrations/0034_ai_chat_skill_enabled.sql) 将已有技能保留为启用，同名导入保留当前值。只有已启用且能放入预算的元数据会进入目录。`load_skill` 只接受本轮目录中的名称，读取正文时再次检查启用状态。
- [角色页](../../web/src/AiChatRolesPanel.tsx) 通过 `PATCH /api/chat/roles/:id` 单独更新 `enabled`。[迁移 0035](../../cloudflare/migrations/0035_ai_chat_role_enabled.sql) 默认开启已有和新建角色。停用后仍能编辑，保存内容不改变开关。[角色选项](../../web/src/aiChatRoles.ts) 仅为已保存的选择保留停用标记，不能再选用。Worker 拒绝显式指定已停用的角色，保留设置和历史会话中的角色 ID。普通聊天、多云对话和[主动搭话](../../cloudflare/src/mascotSmallTalk.ts) 跳过已停用角色的身份与指令，重新启用后恢复。全部关闭也可继续聊天。

[prepareChatExtensions](../../cloudflare/src/chatExtensions.ts) 逐轮收集各来源的工具和说明。历史压缩前预留空间，压缩后再按实际剩余预算选择工具。只在选中该来源的工具时附上一次对应说明。[runChatAgent](../../cloudflare/src/chatAgent.ts) 在模型明确拒绝工具且尚未回复或调用时重试纯文本，不会把按需记录改为直接附上。请求结束或出错时均关闭 MCP 连接。

## 回复何时生效

1. 默认返回 JSON。请求 NDJSON 时，[streamAiChatSend](../../cloudflare/src/index.ts) 在首个事件前保留 HTTP 错误。开始传输后，前端 `readChatStream` 逐段显示 `delta`，收到 `done` 才确认成功，收到 `error` 或提前断流则报错。
2. 生成成功后，Worker 批量写入会话、适用的摘要进度和本轮消息。若有主动开场，连同开场一起保存。传入的 `requestId` 作为回复 ID，避免重试重复写入。已保存的多云开场可由 `completedOpening` 取回。
3. 聊天页停止生成时，`cancelAiChatSend` 用请求 ID 记录取消。取消先完成则迟到回复不能写入。回复已保存时取消接口返回 409，前端保留已完成的发送结果。

## 验证

运行 `make test`，重点看[前端流式解析与取消](../../web/test/ai-chat.test.mjs)、[会话写入与压缩](../../cloudflare/test/ai-chat.test.mjs)、[每日会话](../../cloudflare/test/mascot-conversation.test.mjs)、[上下文](../../cloudflare/test/assistant.test.mjs)、[工具模式和来源隔离](../../cloudflare/test/chat-tools.test.mjs)、[技能加载](../../cloudflare/test/ai-chat-skills.test.mjs)和 [MCP 工具](../../cloudflare/test/mcp-chat.test.mjs)。
