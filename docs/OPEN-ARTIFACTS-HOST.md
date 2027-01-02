# 聊天作品与私有 Open Artifacts Host

聊天右栏「创作新内容」用居中的 2×2 网格展示文档、设计、幻灯片和电子表格。后三者从同一目录创建、重开，使用同一 DockKit 面板；未配置或未登录时入口仍显示，点击后提示服务尚未配置或提供 Host 登录入口。普通聊天里也可以直接让 AI 创建设计、幻灯片或电子表格：AI 通过 MCP 的 `Artifact` 工具创建并自动关联当前会话，作品随后出现在右侧创作目录和「此会话的作品」中。已有的 PPTX 预览和 Excel 文件编辑入口仍处理聊天附件，不会自动把下载文件转换为原生作品。

## 上游与固定方式

- 上游：[openartifactsai/open-artifacts](https://github.com/openartifactsai/open-artifacts)，固定提交 `27d043522c2b744b7e05c6106094a76717a1e9fa`（作者名没有连字符）。
- 许可证：[Apache-2.0](../web/public/openartifactsai-host-LICENSE.txt)，随附[上游 NOTICE](../web/public/openartifactsai-host-NOTICE.txt)。
- [锁文件](../open-artifacts-host.lock.json)记录仓库、提交、源码压缩包地址和 SHA-256 `9b6def4becf5f461754deca8fa28c80b621fca5484079121510d7790c9559e7f`。
- [启动脚本](../scripts/open-artifacts-host.mjs)把上游源码解压到 `.cache/open-artifacts-host/<commit>`，校验压缩包 SHA-256，再执行上游自己的 `npm ci` 和 `npm run build`。仓库不复制整仓源码。只有许可证和 NOTICE 进入版本库。
- 编辑器、存储、同步、导出、类型服务器、Agent 协议全部来自上游 Host。四格计划没有重写它们，也没有引入自建幻灯片编辑器或只读截图。

## 运行结构

```text
浏览器（四格计划源）
  ├─ /                       四格计划
  ├─ /api/chat/...           四格计划 Worker
  ├─ /a/<id>                 Worker 反向代理 → 私有 Host 应用源（编辑器 Shell）
  ├─ /oauth/authorize        Worker → Host 授权确认页
  ├─ /auth/*                 Worker 反向代理 → 私有 Host 登录
  ├─ /_open-artifacts/*      Worker 反向代理 → Host 静态资源
  └─ /api/open-artifacts.*   Worker 反向代理 → Host Library API
        │
        └─ /a/<id> 内嵌作品内容来自 Host 的内容源（独立域名）
```

Host 的应用源与四格计划门户同源，内容源仍由 Host 单独提供。这样浏览器只访问一个应用源，Host 的会话 Cookie、登录页、CSRF 来源检查、`frame-ancestors` 和内容源隔离都保持原样。Worker 先验证门户登录，仅向 Host 转发其自己的 Cookie，不转发门户会话或 Authorization。Host 继续验证来源、身份与权限。

### 必需的配置

Worker（四格计划 Cloudflare 部署）：

| 名称 | 说明 |
| --- | --- |
| `OPEN_ARTIFACTS_ORIGIN` | 私有 Host 的内部地址，例如 `http://127.0.0.1:4900` 或内网 HTTPS 地址。只用于 Worker 服务端转发，不返回前端。未设置、格式非源地址或 Host 不可达时入口仍显示，点击后通过浮动提示说明未配置或不可用。 |
| `OPEN_ARTIFACTS_PUBLIC_ORIGIN` | 门户对外源，必须等于 Host 的 `OA_APP_ORIGIN`。内部 MCP 请求转到 Host 内部地址时用它设置 `X-Forwarded-Host`。 |
| `OPEN_ARTIFACTS_SSO_SECRET` | Worker 与 Host `four-plans-sso` 插件共享的密钥（至少 24 字符）。Worker 用它签发每个门户用户的 Host 身份请求头；生产环境设为 Worker secret，并与 Host 使用同一个值。 |

Host（独立 Node 进程，生产可用 Docker 包装）：

| 名称 | 说明 |
| --- | --- |
| `OA_APP_ORIGIN` | 必须等于四格计划对外源（门户源），例如 `https://four-plans.example.com`。 |
| `OA_CONTENT_ORIGIN` | 内容源，例如 `https://{id}.oa-content.example.net`，必须能解析并终止 TLS。默认本机 `http://{id}.content.localhost:4900`。 |
| `OA_FRAME_ANCESTORS` | 必须包含四格计划源。Host 只允许名单内的门户嵌入 `/a/<id>`。 |
| `OA_TRUST_PROXY` | 设为 `1`。Worker 转发时设置 `X-Forwarded-Host` / `X-Forwarded-Proto`，Host 仅应监听回环或私有网络，不能直接暴露到公网。 |
| `OA_DATA_DIR` | Host 的目录数据库和作品文件目录，独立于四格计划的数据。 |
| `OA_SIGNING_KEYS` | 生产域名必须配置。本机回环会自动生成到数据目录。 |
| `OA_SIGNUP` | 设为 `open`（本机脚本默认设置），这样门户用户首次访问时会自动创建自己的 Host 账号。Host 只应经门户代理访问。 |
| `OA_PLUGINS` | 加载 [four-plans-sso 插件](../scripts/open-artifacts-sso-plugin.mjs)，配置 `secret: {"env":"OPEN_ARTIFACTS_SSO_SECRET"}`；本机脚本自动合并，保留已有插件。 |
| `OA_OAUTH_CLIENTS` | 预注册门户内部客户端 `four-plans-portal`，`redirect_uris` 为 `<门户源>/api/open-artifacts/oauth-callback`；本机脚本自动合并。 |
| `OA_OWNERS`、`OA_AUTH` 等 | Host 自己的管理员与登录配置。门户用户通过 SSO 插件登录，不依赖 owner key。 |


本地 Vite 把这些路径交给 Worker，开发脚本把 `OPEN_ARTIFACTS_ORIGIN`、`OPEN_ARTIFACTS_PUBLIC_ORIGIN` 和 `OPEN_ARTIFACTS_SSO_SECRET` 传给 Wrangler。生产还需独立部署 Host、配置内容域名、持久化目录、签名密钥、SSO 插件、门户 OAuth 客户端和共享密钥，以及 Worker 可达的 Host 地址。发布门户不会自动部署 Host。

### 本机启动

```sh
# 首次准备固定版本源码和构建产物（下载、校验、npm ci、npm run build）
node scripts/open-artifacts-host.mjs setup

# 终端一：启动私有 Host。默认匹配 README 的 http://127.0.0.1:5178
OA_OWNERS=you@example.com node scripts/open-artifacts-host.mjs serve

# 终端二：启动四格计划，并把 Worker 指向本机 Host
OPEN_ARTIFACTS_ORIGIN=http://127.0.0.1:4900 pnpm dev
```

完成首次 `setup` 后，也可以只运行 `pnpm dev`：本地源码已构建、`4900` 没有进程且没有配置自定义 Host 地址时，[开发脚本](../scripts/dev.mjs)会自动启动 Host 并随开发服务退出；已经在监听的本机 Host 会被复用。页面上的「作品服务不可用」表示 Worker 已配置但连不上 Host，先确认 `4900` 有进程在监听，再点「重试」。

本机启动时，`scripts/open-artifacts-host.mjs` 会在数据目录生成 `four-plans-sso-secret`，加载 [four-plans-sso 插件](../scripts/open-artifacts-sso-plugin.mjs)，并合并 Host 的 `OA_PLUGINS` 与 `OA_OAUTH_CLIENTS`；`dev.mjs` 把该密钥和 `OPEN_ARTIFACTS_PUBLIC_ORIGIN` 传给 Worker。**用户只需登录四格计划**：Worker 为每个门户用户建立自己的 Host 身份、Host 会话和 MCP 令牌，全程在后台完成，不出现 Host 登录页或 OAuth 授权页。进入作品后由 Host 处理画布、单元格、历史与导出。窗口回到前台时会刷新状态。

## 创建与保存

[公共路由](../cloudflare/src/routes/chatHostArtifacts.ts)的根路径为 `/api/chat/sessions/:sessionId/host-artifacts`。所有关联和归档操作检查当前账号与会话。

| 操作 | 行为 |
| --- | --- |
| GET、POST 根路径 | 列出作品，或把含类型和标题的最小 ZIP 交给 Host 的 `artifacts.import`。成功才写 D1。 |
| GET、PATCH `/:id` | 读取关联，或更新展示标题。正文由 Host 原生编辑器保存。 |
| POST `/:id/archive` | 通过 `artifact.archive` 导出原始 ZIP，按大小直接或分片写入 R2。 |
| GET `/:id/archives`、GET `/:id/archives/:name` | 列出与下载已有归档。 |
| POST `/:id/archives/:name/restore` | 把 ZIP 交给上游导入，获得新 ID 并在当前会话打开副本。 |

[前端入口](../web/src/chatHostArtifacts/plugin.tsx)复用上游 Shell。页面之间用同源消息同步标题，接收端还会验证 iframe、作品 ID 和类型。面板按 ID 区分作品，重名时显示序号。切换标签保留挂载，切换会话隔离目录。

## 存储、归档与恢复

- 编辑时，以 Host 的 `OA_DATA_DIR/artifacts/<artifactId>/` 为准，保留素材和版本。D1 的 `ai_chat_host_artifacts` 只保存归属、会话、类型、标题和时间。
- 手动选择目录中作品旁的归档按钮，等待编辑器完成保存后再创建归档。私有 R2 的 `FILES` 桶按 `open-artifacts/archives/<artifactId>/<时间>-<随机值>.zip` 保存。上游逐文件导出，不能保证编辑中的事务快照。归档不随逐字输入双写，也不参与聊天文件回收。
- 「恢复副本」保留上游 ZIP 中的正文、内嵌素材、评论和历史。外部链接文件、原 ID、分享权限、置顶和原目录记录不随副本恢复。原作保持不变。已存在的 Yjs 文档、附件和导出文件沿用原存储。
- 整站恢复使用上游 `deploy/backup.sh` 生成的目录库、作品和密钥备份，按上游说明停服并恢复到空目录。需另配 Host 侧 `BACKUP_S3`、R2 凭据和定时任务。手动作品归档不会启用整站备份。

## 聊天改写与按用户内部认证

每个登录四格计划的用户都由 Worker 在后台映射为独立的 Host 用户。用户不需要登录 Host，也不需要在 MCP 页面授权。

- **身份映射**：Host 加载 [four-plans-sso 插件](../scripts/open-artifacts-sso-plugin.mjs)。Worker 验证门户会话后，在转发给 Host 的请求上写入共享密钥与 `x-four-plans-user`、`x-four-plans-email`、`x-four-plans-name`（分别是 `portal-user-<门户用户ID>`、`user-<ID>@four-plans.local` 和 URL 编码的用户名）。插件校验共享密钥后返回身份，Host 的 `OA_SIGNUP=open` 会为首次访问的门户用户自动创建自己的 Host 账号（provider 为 `plugin:four-plans-sso`）。Worker 会移除客户端传入的同名请求头，Host 必须只经门户 Worker 访问。
- **Host 会话**：Worker 在 D1 的 `open_artifacts_users` 中保存每个门户用户自己的 Host 会话 Cookie（加密）。代理请求始终用该用户的 Cookie 和 SSO 请求头覆盖浏览器带来的 Host Cookie，因此同一浏览器切换门户用户不会串号；Host 返回的新 Cookie 会更新存储。
- **Host MCP 令牌**：需要时，Worker 以该门户用户的 Host 会话向 Host 提交 OAuth 批准（预注册的内部客户端 `four-plans-portal`，PKCE），换取该用户的 MCP 访问令牌和刷新令牌，加密存入 `open_artifacts_users.mcp_tokens`。过期先刷新，刷新失败后重新自动批准。聊天扩展用该用户令牌注入 `artifacts` MCP 服务，[mcpTools](../cloudflare/src/mcpTools.ts)把请求转到 Host 内部地址并带门户 `X-Forwarded-Host`。用户不需要在「更多 → 插件 → MCP」中配置 `artifacts`。
- **隔离**：每个令牌只属于对应的 Host 用户；工具守卫仍只允许当前会话已关联的作品和受控的创建/写入。一个门户用户不能读取另一个用户的 Host 作品。删除、分享和导出仍在作品页或界面完成。
- **配置**：本机脚本生成 `four-plans-sso-secret` 并配置 `OA_PLUGINS`、`OA_OAUTH_CLIENTS`、`OA_SIGNUP=open`，`dev.mjs` 把 `OPEN_ARTIFACTS_SSO_SECRET` 和 `OPEN_ARTIFACTS_PUBLIC_ORIGIN` 传给 Worker。生产环境在 Host 侧设置相同的 `OPEN_ARTIFACTS_SSO_SECRET`、插件与 OAuth 客户端，在 Worker 侧设置 `OPEN_ARTIFACTS_PUBLIC_ORIGIN` 和 `OPEN_ARTIFACTS_SSO_SECRET` 两个 secret。OAuth 客户端注册的 `redirect_uris` 必须是 `<门户对外源>/api/open-artifacts/oauth-callback`。
- **门户账号模型**：四格计划当前的 `users` 表仍限制为单个账号（`id=1`），但 Host 身份、会话和令牌都按门户 `users.id` 隔离存储；门户以后支持多用户注册时，每个新用户会自动获得独立的 Host 账号与凭据，Host 认证逻辑无需改动。

聊天在普通会话里为模型提供最近 20 件已关联作品的索引；会话还没有作品时也保留 `Artifact` 工具，供 AI 新建。工具按调用检查会话关联与参数：只允许 read（含读取类型说明的 `reference/` 文件）、history、带逐文件 if_match 的 publish、创建三种内置类型（publish 带 `type_url` 和 `title`），以及 call 中的表格 read/update/batch/refresh 和设计、幻灯片的 check；不开放任意 call、删除、分享或移动。AI 创建的作品由 Worker 写入 `ai_chat_host_artifacts` 关联当前会话；新聊天首条消息创建的作品先挂在待关联列表里，随会话行在提交时一起写入 D1。冲突后可重读同一作品，仍有重试上限。结果过长时保留可解析的 JSON 并标明截断。用户手改与模型修改涉及同一字段时，提示词要求先确认，Host 负责比较文件版本。表格的公式由 Host 的表格引擎重算，AI 通过 read/update/batch/refresh 填写单元格与公式；删除、分享、导出仍由用户在作品页或界面完成。

## 验收

先完成 Host setup，再运行 `make setup`、`make check`、`make build` 和 `make test`。真实 Host 测试按锁文件定位源码，缺少源码时跳过。可单独运行以下检查。

```sh
pnpm --dir cloudflare run pretest
pnpm --dir cloudflare exec vitest run test/chat-host-artifacts.test.mjs test/chat-artifacts-agent.test.mjs test/chat-artifacts-agent-host.test.mjs test/mcp-oauth.test.mjs test/mcp-oauth-host.test.mjs
pnpm --dir web exec vitest run test/chat-artifacts-design.test.mjs test/chat-slides.test.mjs test/chat-artifacts-sheets.test.mjs
```

浏览器里分别验证中文画板、放映封面和求和公式。切换摘要、切换会话并重开，确认宽度与内容。用含图片的作品归档并恢复，对比历史和素材，再编辑副本确认原作不变。用临时账号完成授权，验证工具发现和局部写入，检查旧版本写入被拒绝。
