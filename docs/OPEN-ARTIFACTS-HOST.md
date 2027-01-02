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
| `OPEN_ARTIFACTS_MCP_TOKEN` | Host 为门户签发的长期 agent 令牌，AI 的 `Artifact` 工具用它连接 `/mcp`。由 `node scripts/open-artifacts-mcp-token.mjs --user <owner email> --print` 生成后设为 Worker secret。 |
| `OPEN_ARTIFACTS_OWNER_KEY` | 与 Host 的 `OA_OWNER_KEY` 相同。用来在服务端建立 Host 浏览器会话，让编辑器自动登录；单用户自部署使用。 |

Host（独立 Node 进程，生产可用 Docker 包装）：

| 名称 | 说明 |
| --- | --- |
| `OA_APP_ORIGIN` | 必须等于四格计划对外源（门户源），例如 `https://four-plans.example.com`。 |
| `OA_CONTENT_ORIGIN` | 内容源，例如 `https://{id}.oa-content.example.net`，必须能解析并终止 TLS。默认本机 `http://{id}.content.localhost:4900`。 |
| `OA_FRAME_ANCESTORS` | 必须包含四格计划源。Host 只允许名单内的门户嵌入 `/a/<id>`。 |
| `OA_TRUST_PROXY` | 设为 `1`。Worker 转发时设置 `X-Forwarded-Host` / `X-Forwarded-Proto`，Host 仅应监听回环或私有网络，不能直接暴露到公网。 |
| `OA_DATA_DIR` | Host 的目录数据库和作品文件目录，独立于四格计划的数据。 |
| `OA_SIGNING_KEYS` | 生产域名必须配置。本机回环会自动生成到数据目录。 |
| `OA_OWNER_KEY` | 与 Worker 的 `OPEN_ARTIFACTS_OWNER_KEY` 相同。本机由启动脚本生成到数据目录的 `four-plans-owner-key`，不需要手动设置。 |
| `OA_OWNERS`、`OA_AUTH`、`OA_SIGNUP` 等 | Host 自己的账号与登录配置。浏览器登录 Host 后，嵌入页沿用其原有角色。门户不会获得额外 API 权限。 |


本地 Vite 把这些路径交给 Worker，开发脚本把 `OPEN_ARTIFACTS_ORIGIN`、`OPEN_ARTIFACTS_PUBLIC_ORIGIN`、内部 MCP 令牌和 owner key 传给 Wrangler。生产还需独立部署 Host、配置内容域名、持久化目录、签名密钥、上述内部凭据和 Worker 可达的 Host 地址。发布门户不会自动部署 Host。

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

本机启动时，`scripts/open-artifacts-host.mjs` 会在数据目录生成 `four-plans-owner-key`（缺省 `OA_OWNER_KEY`）和 `four-plans-mcp-token.json`（内部 MCP 令牌），`dev.mjs` 把它们和 `OPEN_ARTIFACTS_PUBLIC_ORIGIN` 一起传给 Worker。**用户只需登录四格计划**：浏览器没有 Host 会话时，Worker 会在服务端用 owner key 登录 Host，并把 Host 的 `oa_*` Cookie 下发给浏览器；AI 通过内部令牌调用 `/mcp`。进入作品后由 Host 处理画布、单元格、历史与导出。窗口回到前台时会刷新状态。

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

## 聊天改写与内部认证

自部署的单用户场景不再要求门户用户单独登录 Host 或点击 MCP 的 OAuth 授权页。门户在服务端完成两件事：

- **AI 调用 Host MCP**：[open-artifacts-mcp-token.mjs](../scripts/open-artifacts-mcp-token.mjs) 用 Host 自己的数据库签发一个长期 agent 令牌（`harness = mcp`，scope 为 `artifacts.read`、`artifacts.write`，并写入对应 `oauth_grants`）。Host 启动脚本在启动 Host 前确保令牌存在，`dev.mjs` 把 `OPEN_ARTIFACTS_MCP_TOKEN` 传给 Worker。聊天扩展在 `OPEN_ARTIFACTS_ORIGIN` 和令牌都就绪时，直接在内存中合并一个名为 `artifacts` 的内部 MCP 服务（`.../mcp`、`Authorization: Bearer ...`、仅 `Artifact` 工具），不读取用户 MCP 设置里的 `artifacts` 条目。请求经 `mcpTools` 转到 Host 内部地址并带上门户的 `X-Forwarded-Host`，避免 Host 返回 421。
- **浏览器里的 Host 编辑器**：`scripts/open-artifacts-host.mjs` 生成并复用 `four-plans-owner-key`（0600），启动 Host 时设为 `OA_OWNER_KEY`；`dev.mjs` 把它作为 `OPEN_ARTIFACTS_OWNER_KEY` 传给 Worker。浏览器请求没有 Host 的 `oa_*` Cookie 时，[Worker 代理](../cloudflare/src/openArtifacts.ts)调用 Host 的 `/auth/owner-key` 在服务端登录，把 `oa_*` Cookie 附加到响应；`/api/open-artifacts` 状态读取也会在未登录时先自动登录。已有的 Host 会话 Cookie 会被复用。

这些凭据按**单用户自部署**设计：门户的登录用户等同于 Host owner。多用户部署需要为每个用户映射独立的 Host 身份，不能共用 owner key 和内部令牌。生产部署请把 `OA_OWNER_KEY` 设为与 Worker 的 `OPEN_ARTIFACTS_OWNER_KEY` 相同；在 Host 环境执行 `node scripts/open-artifacts-mcp-token.mjs --user <owner email> --print` 得到令牌，设为 Worker secret `OPEN_ARTIFACTS_MCP_TOKEN`，并把 `OPEN_ARTIFACTS_PUBLIC_ORIGIN` 设为门户对外源。未配置内部令牌时，仍可在「更多 → 插件 → MCP」手动添加 `artifacts` 服务并使用 OAuth 授权，供外部或多人 Host 使用；单机自部署不需要这一步。

聊天在普通会话里为模型提供最近 20 件已关联作品的索引；会话还没有作品时也保留 `Artifact` 工具，供 AI 新建。工具按调用检查会话关联与参数：只允许 read（含读取类型说明的 `reference/` 文件）、history、带逐文件 if_match 的 publish、创建三种内置类型（publish 带 `type_url` 和 `title`），以及 call 中的表格 read/update/batch/refresh 和设计、幻灯片的 check；不开放任意 call、删除、分享或移动。AI 创建的作品由 Worker 写入 `ai_chat_host_artifacts` 关联当前会话；新聊天首条消息创建的作品先挂在待关联列表里，随会话行在提交时一起写入 D1。冲突后可重读同一作品，仍有重试上限。结果过长时保留可解析的 JSON 并标明截断。用户手改与模型修改涉及同一字段时，提示词要求先确认，Host 负责比较文件版本。表格的公式由 Host 的表格引擎重算，AI 通过 read/update/batch/refresh 填写单元格与公式；删除、分享、导出仍由用户在作品页或界面完成。

## 验收

先完成 Host setup，再运行 `make setup`、`make check`、`make build` 和 `make test`。真实 Host 测试按锁文件定位源码，缺少源码时跳过。可单独运行以下检查。

```sh
pnpm --dir cloudflare run pretest
pnpm --dir cloudflare exec vitest run test/chat-host-artifacts.test.mjs test/chat-artifacts-agent.test.mjs test/chat-artifacts-agent-host.test.mjs test/mcp-oauth.test.mjs test/mcp-oauth-host.test.mjs
pnpm --dir web exec vitest run test/chat-artifacts-design.test.mjs test/chat-slides.test.mjs test/chat-artifacts-sheets.test.mjs
```

浏览器里分别验证中文画板、放映封面和求和公式。切换摘要、切换会话并重开，确认宽度与内容。用含图片的作品归档并恢复，对比历史和素材，再编辑副本确认原作不变。用临时账号完成授权，验证工具发现和局部写入，检查旧版本写入被拒绝。
