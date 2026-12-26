# 账号与会话

每个部署最多有一个账号。登录名和密码摘要保存在 D1 的 `users` 中，显示资料由 [accountProfile.ts](../../cloudflare/src/accountProfile.ts) 的 `saveAccountProfile` 单独写入 `settings`。修改昵称、简介或头像不改变登录名。

## 从启动到退出

1. [App.tsx](../../web/src/App.tsx) 的 `bootstrap` 读取 `GET /api/session`。有 `user` 时进入应用，否则 `AuthScreen` 根据 `configured` 显示登录或首次设置。读取失败时保留重连入口。
2. [账号路由](../../cloudflare/src/routes/account.ts) 在 `POST /api/setup` 校验初始化密钥并创建唯一用户。已有账号时返回 409。之后通过 `POST /api/login` 登录，连续失败的次数和限流期限保存在 D1。
3. 设置或登录成功后，`newSession` 将令牌摘要与过期时间写入 `sessions`，通过 [sessionCookie](../../cloudflare/src/auth.ts) 返回 Cookie。[Worker 路由](README.md#worker-路由)通过 `currentUser` 校验会话，登录失效时返回 401。
4. [修改密码](../../web/src/PasswordSettingsPanel.tsx)成功后保留当前会话并清除其他会话。退出时 Worker 删除当前会话并清除 Cookie。两种操作都通知聊天宿主断开被撤销登录的[聊天订阅](chat.md#dsh-session-controller-客户端)，改密保留当前登录的连接。
5. 主动退出时，如果会话已失效（401），前端仍完成退出。[导出计划](../../web/src/SettingsPage.tsx)或[刷新资源用量](../../web/src/ResourcePanel.tsx)收到 401 时立即返回登录页。前端在退出或会话过期时通过 `clearBoard` 清空看板和待确认更新，关闭计划编辑器和删除确认框，使旧请求的结果失效。重新登录后从最新看板打开计划。

## 验证

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[初始化、登录限制与改密](../../cloudflare/test/api.test.mjs)、[资料独立保存](../../cloudflare/test/account-profile.test.mjs)、[刷新资源用量](../../web/test/board-refresh.test.mjs)和[退出后的迟到响应](../../web/test/board-updates.test.mjs)。

保持页面在前台，从另一设备修改密码使当前会话失效。在看板自动刷新前分别尝试退出登录、导出计划和刷新资源用量，每次都应立即回到登录页。普通服务错误应保留当前页面并提示失败。
