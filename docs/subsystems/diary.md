# 个人日记与多云日记

[DiaryPage](../../web/src/DiaryPage.tsx) 复用 `useDiaryNote` 管理读取、草稿和保存。两类日记共用 [Markdown 编辑器](../../web/src/DiaryMarkdownEditor.tsx)，由 [Worker 路由](../../cloudflare/src/index.ts) 分开存储。日期均不能晚于北京时间今天。

| 行为 | 个人日记                                                                  | 多云日记                                                               |
| ---- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 标识 | `personal_diary_entries.id`，同日可有多篇，改期保留原 ID                  | `mascot_notes.note_key`，每个日期一篇                                  |
| 写入 | `POST /api/diary` 新建，`PUT /api/diary/{id}` 按版本令牌编辑              | `PUT /api/assistant/diary?date=…`，版本 0 首次保存，之后按整数版本更新 |
| 浏览 | [日记列表](../../web/src/DiaryGallery.tsx)按日期、ID 倒序分页，可按月筛选 | [日记墙](../../web/src/DiaryWall.tsx)按月显示，有活动的日期可展示预览  |

日记和[计划编辑器](../../web/src/TaskEditor.tsx)共用 Markdown 菜单的开合动画。按 Esc 时优先收起斜杠菜单或代码语言列表，保留编辑窗口和草稿。语言列表在收起时立即停止交互，动画结束后移除。

## 保存与冲突

- [createPersonalDiary](../../cloudflare/src/diaryNotes.ts) 拒绝空白新稿。[创建请求唯一索引](../../cloudflare/migrations/0026_personal_diary_create_request.sql) 让相同 `requestId` 的重试取回已保存的条目。若首次提交未收到响应、重试前又修改了草稿，前端先核对首次提交，再按 ID 和版本更新。
- [savePersonalDiary 和 saveMascotDiaryNote](../../cloudflare/src/diaryNotes.ts) 在版本冲突时返回 409，前端保留草稿。清空已保存的正文后，该条目从列表或日记墙隐藏。

## 多云记忆

[loadDiaryDays](../../cloudflare/src/mascotDiary.ts) 在没有已保存版本时，用当日完成计划和多云聊天生成预览。保存后以用户正文为准，保存空白也不会重新生成预览。[聊天扩展](../../cloudflare/src/chatExtensions.ts) 只为多云接入 [diaryExtension](../../cloudflare/src/mascotDiary.ts)。它通过 `loadDiaryContext` 按日期从新到旧读取最多 30 篇已保存的非空多云日记，合计最多 4,000 字符。[聊天上下文](chat.md#会话与上下文)空间不足时优先保留较新的内容，必要时省略日记，已保存的正文保持不变。普通聊天不加载这项记忆，个人日记和未保存的预览也不会进入其中。

## 验证

运行 `make test`，重点看[同日多篇、重试与改期](../../cloudflare/test/personal-diary.test.mjs)、[多云预览与记忆](../../cloudflare/test/mascot-diary.test.mjs)和 [Markdown 编辑](../../web/test/diary-markdown.test.mjs)。
