# Cloudflare 部署

项目使用一个 Worker 同时提供前端静态资源和 `/api/*` 接口，D1 保存数据（本地开发通过 Wrangler 模拟运行时和本地 D1）。云端创建了独立的生产数据库，不会导入本地测试账号和计划。

## 本地服务检查

按[项目复用规则](../AGENTS.md#本地服务复用)，在准备书库、构建或迁移之前检查。根目录的 `pnpm dev` 和 `pnpm start` 先检查目标端口。端口占用时在书库准备和迁移前退出，不接管进程。确认兼容后直接访问已有地址。自定义端口和独立入口仍需主动检查。

| 入口                                                                          | 核对已有服务时要区分的行为                                                                                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [`pnpm dev`](../scripts/dev.mjs)                                              | 准备书库并应用本地 D1 迁移，再启动 Wrangler（8792）和 Vite（5178，严格端口）。[Vite](../web/vite.config.ts) 将 API 转到 `127.0.0.1:8792`。 |
| [`pnpm start`](../scripts/start.mjs)                                          | 要求已有 `web/dist/index.html`，准备书库并迁移，再由 Wrangler 提供构建产物和 API。检查 `HOST`、`PORT`（默认 8792）和构建版本。             |
| [`pnpm --dir web dev`](../web/package.json)                                   | 单独启动 Vite，仍会访问固定的 API 目标。                                                                                                   |
| [`pnpm --dir cloudflare dev`](../cloudflare/package.json) 或直接运行 Wrangler | 前者准备书库并以顶层配置启动 8792，不走根脚本的迁移。直接调用时核对实际参数、环境和持久化目录。                                            |

1. 在 macOS 用 `lsof -nP -iTCP -sTCP:LISTEN` 查实际监听，包括自定义端口。用 `lsof -a -p PID -d cwd` 核对工作区，沿父进程核对启动方式、环境和绑定，避免输出密钥。检查代码版本、未提交改动和热更新影响。
2. 确认目标是本地项目后，匿名请求实际地址的 [`GET /api/health`](../cloudflare/src/index.ts)，例如 `curl -q --noproxy '*' --max-time 3 http://127.0.0.1:8792/api/health`。检查 Vite 时也核对代理目标和前端内容。返回 200 和 `{"status":"ok"}` 只能证明 API 与 D1 可读，不能证明构建、迁移或沙盒能力匹配。
3. 核实其他任务是否允许共享，尤其注意热更新、重建 `web/dist` 和迁移。换端口不会隔离默认 D1，同主机不同端口也共享 Cookie。用独立浏览器会话，写入测试使用独立数据，不在借用实例上初始化、迁移或重置。

Worker 测试使用[临时 D1](../cloudflare/test/fixture.mjs)，避免写入日常开发库。测试文件在顶层导入 fixture，默认从已执行全部迁移的模板复制独立数据库。每个用例结束后释放自己的副本，整个文件执行完后由 Vitest 的 `afterAll` 清理模板。显式传入持久化目录时，由调用方负责清理。

## 本地日志

从仓库根目录启动服务后，可按时间和 `event` 查看 `.logs/` 下的逐行 JSON。[应用日志](subsystems/README.md#应用日志)保留脱敏后的上游响应、请求编号、异常堆栈和原因链。

- `pnpm dev` 和 `pnpm start` 由[本地启动脚本](../scripts/wrangler.mjs)保留终端输出，只把 Worker 的 Pino 日志写入 `.logs/worker.log`。单独运行 Wrangler 时没有这一步。
- `pnpm dev` 或 `pnpm --dir web dev` 下，[Vite 插件](../web/scripts/browserLogs.ts)通过热更新连接接收浏览器的 Pino 日志，首次收到时打开 `.logs/browser.log`。浏览器仍保留控制台输出。`pnpm start` 使用生产构建，浏览器 warn/error 会经 `/api/client-logs` 脱敏采样上报，再由本地 Worker 写入 `.logs/worker.log`；浏览器控制台仍保留输出。
- [文件写入](../scripts/localLogs.mjs)使用 `rotating-file-stream`。两份日志各自在本地午夜或写满 10 MiB 时轮转，重启后重新打开文件也检查是否跨日。单条日志完整写入，可能略超阈值。每次轮转结束后，各自最多保留 7 份归档，归档总量各不超过 50 MiB，超限自动删除最早的归档。当前文件另计。
- 本地 `.logs/worker.log` 中的堆栈保留 Wrangler 打包后的脚本位置。部署配置开启 `upload_source_maps`，Cloudflare Workers Logs 中的堆栈可映射回源文件。

Git 忽略整个 `.logs/` 目录，[Vite](../web/vite.config.ts) 禁止直接读取其中的文件。验证见[浏览器日志测试](../web/test/browser-logs.test.mjs)和[本地日志测试](../cloudflare/test/local-logs.test.mjs)。

## 聊天文件存储

[Wrangler 配置](../cloudflare/wrangler.jsonc)的开发和生产环境都声明了 `FILES` 绑定。开发环境使用本地模拟的 R2，测试使用独立的 Miniflare 实例。生产环境使用私有的 `four-plans-files` 桶。无需配置公开域名或把 S3 密钥交给前端。

首次发布前，在目标账号确认已启用 R2，创建名为 `four-plans-files` 的私有标准存储桶，并确认部署凭据可绑定该桶。若使用已有私有桶，先调整配置中的桶名。保留 D1 和聊天宿主原数据，在同一次发布中应用 0073 并部署新 Worker。

每五分钟自动处理旧文件和待删除对象。每次每张 D1 文件表最多迁移一条，聊天宿主最多迁移两个旧对象。旧文件在迁移期间仍可打开。新部署后可检查各表 `object_key IS NULL` 的数量是否逐步降至零，以及 `chat_file_gc` 中已到期对象是否正常清理。对尚未发布的对象预留 24 小时。原件是否可读可通过已有聊天的下载入口验证。校验失败时保留源数据，排查 `FILES` 绑定和定时任务日志后重试。

文件内容迁出后，单独导出 D1 无法备份附件。备份和恢复应同时覆盖 D1、私有 R2 和聊天宿主的引用数据。旧版本 Worker 无法读取已迁移的内容。

Open Artifacts Host 管理原生幻灯片、设计、表格文件、历史和素材，四格计划 D1 只保存会话关联与业务索引。Host 作品归档也使用同一私有 R2 桶：`POST /api/chat/sessions/:sessionId/host-artifacts/:artifactId/archive` 将上游 `artifact.archive` 返回的原始 ZIP 按大小直接或分片保存到 `open-artifacts/archives/<artifactId>/`，`GET .../archives` 与 `GET .../archives/:name` 列出和下载。用 `POST .../archives/:name/restore` 恢复到新作品。归档不参与聊天文件 GC，也不在编辑时双写。Host 整站备份由上游 `deploy/backup.sh` 在 Host 侧生成目录库 + `artifacts/` + `keys.json` 的 `.tar.gz`，可按运维配置通过 `BACKUP_S3` 上传到同一 R2 桶的 S3 兼容前缀（如 `open-artifacts/host-backups/`），Worker 不执行该备份。按作品原 ID 的完整恢复缺少上游公共接口，见[私有 Host 说明](OPEN-ARTIFACTS-HOST.md#存储归档与恢复)。

## 聊天技能沙盒

本地和生产环境共用私有 Worker `four-plans-skills` 和京东云的精简版 AIO Sandbox。可选网页抓取和脚本执行分属两个按顺序销毁的容器，脚本始终断网。每个任务使用全新的工作目录，两端共用一个执行名额。运行脚本时会把本次任务、输入文件和选中的完整技能包发给京东云。只使用可信技能，避免把凭据写入技能或脚本。

[顶层配置](../cloudflare/wrangler.jsonc)只对 `SKILL_SANDBOX` 设置 [`remote: true`](https://developers.cloudflare.com/workers/local-development/#remote-bindings)。`pnpm dev` 和 `pnpm start` 使用本地 Wrangler，聊天、D1、静态资源和浏览器绑定在本机运行，无需启动 Docker。不要使用 `wrangler dev --local`，它会禁用远程绑定。也不要使用 `--remote`，它会将整个 Worker 放到远端。

首次运行先用 `pnpm --dir cloudflare exec wrangler whoami` 确认 Wrangler 有权访问项目账号。已有有效登录可直接使用。需要独立授权时，在仓库根目录运行以下命令，按浏览器提示完成登录。命名配置仅在本机绑定到当前项目的 `cloudflare` 目录，该目录选择不会收窄账号本身的授权范围。

```sh
pnpm --dir cloudflare exec wrangler auth create four-plans-local --scopes account:read user:read workers_scripts:write
pnpm --dir cloudflare exec wrangler auth activate four-plans-local
pnpm --dir cloudflare exec wrangler whoami
```

启动日志应显示 `DB` 为 `local`、`SKILL_SANDBOX (four-plans-skills)` 为 `remote`。连接失败时检查网络、登录和项目账号。用[本地服务测试](../cloudflare/test/local-services.test.mjs)检查端口和启动参数，用[绑定测试](../cloudflare/test/skill-gateway.test.mjs)核对两端配置。实际验证用独立本地 D1，在普通聊天请求 Word、PPT、Excel 和 PDF，在轨迹中核对 `run_skill` 并下载原件和 ZIP。

线上使用 [`production` 环境](../cloudflare/wrangler.jsonc)的 `SKILL_SANDBOX` [服务绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)。私有 Worker `four-plans-skills` 通过 [Workers VPC](https://developers.cloudflare.com/workers-vpc/get-started/) 和 Cloudflare Tunnel 访问京东云。主站保留 Workers Free，D1、浏览器、定时触发器和静态资源沿用原配置。VPC 在公测期间对所有 Workers 套餐免费，公测结束时复查定价。京东云主机按原套餐计费。

[部署脚本](../cloudflare/package.json)和 CI 使用 `--env production`。修改 D1、浏览器或变量时同步核对顶层和生产配置。用 `pnpm --dir cloudflare run pretest` 检查生产绑定。

京东云沙盒运行环境有改动时，主站发布前在有京东云 SSH 权限的构建机执行 `make deploy-sandbox`。脚本更新复用服务器镜像。镜像输入变化时在本机构建，按 SHA-256 经 SSH 补齐缺少的 OCI 层。镜像和脚本按同一版本切换，每次都执行完整自检，切换或自检失败恢复上一版。首次部署、日常更新、密钥轮换和故障排查见[沙盒运维说明](../sandbox/README.md)。应用的 GitHub Actions 沿用 Workers 脚本和 D1 编辑权限。私网绑定权限和任务密钥只在部署私有 Worker 时需要。

## 一次性 Docker 资源

任务脚本在启动子进程前就监听 SIGINT 和 SIGTERM，收到中断时转发给任务，等它退出后再按本次标识清理。用[中断测试](../cloudflare/test/docker-task.test.mjs)核对清理范围和退出码。

项目沙盒当前不创建 Docker 数据卷。另做 Docker 测试时，用 `node scripts/docker-task.mjs sh 测试脚本路径` 包裹一次任务。脚本内只给一次性资源添加标记，记录创建命令返回的 ID 和名称。按需使用下列命令，测试容器自行用 `--rm` 或在退出处理里按 ID 删除，先释放卷引用。

```sh
anonymous=$(docker volume create --label "$FOUR_PLANS_TEMP_LABEL")
named=$(docker volume create --label "$FOUR_PLANS_TEMP_LABEL" "$FOUR_PLANS_TASK-scratch")
tag="$FOUR_PLANS_TASK:test"
docker build --label "$FOUR_PLANS_TEMP_LABEL" --label "io.four-plans.build-tag=$tag" -t "$tag" .
```

命令成功、失败或收到 SIGINT / SIGTERM 后，入口按任务标记复查。只检查本任务明确创建的本地卷，包括 Docker 标记的匿名卷和本次运行命名的卷。已停止的容器也算引用。检查空卷时使用本机已有的 `python:3.12-slim-bookworm` 启动断网、只读、自动删除的短时检查容器，禁止拉取。非空、无法核验、外部驱动、额外标签或挂载选项的卷保留并报告。不要给共享资源或交付物加临时标签。带 `io.four-plans.keep` 的资源保留。

未标记的历史资源、绕过入口创建的资源、进程被强杀或 Docker 失联时，创建者按[手册](../AGENTS.md#本地服务复用)用原始记录复查。核对 `docker ps -a --no-trunc`、`docker image inspect` 和 `docker volume inspect`，对无法确认的数据逐项报告。见[清理范围测试](../cloudflare/test/docker-task.test.mjs)。

## 静态资源缓存

[静态响应头](../web/public/_headers)对 Vite 生成的 `/assets/*` 和戒烟图集 `/quit-thumbnails/*` 设置一年不可变缓存。两个目录只存放文件名含内容哈希的资源，修改内容时同步更换 URL。入口 HTML、固定地址的 PDF.js 文件和 `/api/*` 不使用这条规则。

用本地 Wrangler 检查构建后的脚本、样式、插图及缩略图响应头。在同一浏览器会话再次打开页面，确认已缓存的文件不再发起请求，个人记录仍按原有接口读取。

## 健康科普私人书库

`pnpm dev`、`pnpm start` 和 `pnpm --dir cloudflare run deploy` 先运行[书库准备脚本](../web/scripts/prepareHealthBooks.mjs)。脚本按原文网址复用 `cloudflare/health-originals/books.json`，只向 WHO 和国家卫健委下载缺项，移除已从目录删除的书目。可单独执行 `node web/scripts/prepareHealthBooks.mjs` 检查或补齐。需要在另一台主机部署相同版本时，可私下复制这份文件。

[生产部署](../.github/workflows/cloudflare.yml)先恢复最近一份解析器版本匹配的缓存。[缓存脚本](../web/scripts/cacheHealthBooks.mjs)用 `production` 环境密钥和 AES-256-GCM 校验、解密书库。原文齐全时不访问原站。首次部署、缓存被清理、密钥轮换或解析器变化后会重新下载。书目变化时按网址增删，全部准备成功后才保存新缓存。若原网址不变但需要更新正文，在 GitHub Actions 中删除对应的 `health-books-v1-` 缓存，本地移走 `books.json` 后再运行准备脚本。

公开仓库的 [Pull Request 可以读取默认分支缓存](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)。Actions 只缓存 `cloudflare/health-originals/books.enc`，只在部署任务的书库准备步骤传入密钥。未配置密钥时跳过跨部署缓存。Git 忽略整个书库目录，明文只打包到 Worker，前端构建产物不含原文。

每份资料单次下载超时为 45 秒。网络错误、HTTP 408、429 和 5xx 在 1 秒、2 秒后各重试一次。其他 HTTP 错误和正文解析错误直接报告来源网址。准备失败时不更新缓存，停止发布，不执行 D1 迁移或替换 Worker。用[书库测试](../web/test/health-books.test.mjs)核对加密复用与重试。Worker 测试使用[简短样例](../cloudflare/test/health-books.json)，不访问原站。发布检查验证未登录访问私人书库、最新入库、分类目录和文章正文均返回 401。

[循证健康知识库](subsystems/health.md#循证健康知识库)通过独立的 Cron `5 10,16 * * *` 每天北京时间 18:05 和 00:05 检查 Cochrane 中文站，并通过 Europe PMC 核对 PubMed。D1 迁移 [0061](../cloudflare/migrations/0061_health_reviews.sql) 删除旧的医院稿件归档和同步时间，启用系统综述表。核验失败时不新增条目，外站恢复后再次检查。macOS 本地 Wrangler 通过[启动脚本](../scripts/wrangler.mjs)使用 Node 内置的受信根证书，保留已有的 `NODE_EXTRA_CA_CERTS` 设置。

## 自动部署

仓库 `518luck/four-plans` 的 `main` 分支推送触发 `.github/workflows/cloudflare.yml`。检查通过后才会部署。Pull Request 不部署、不读取部署令牌。部署按顺序执行 D1 新增迁移和 Worker 发布，随后检查首页、健康接口、匿名会话，以及未登录访问计划、人生地图、攒钱、定时任务、语录和资源接口均被拒绝。

仓库配置：

| 类型                   | 名称                     | 内容                                                   |
| ---------------------- | ------------------------ | ------------------------------------------------------ |
| Actions Secret         | `CLOUDFLARE_API_TOKEN`   | 限定部署账号的 Workers 脚本编辑、D1 编辑令牌           |
| production 环境 Secret | `HEALTH_BOOKS_CACHE_KEY` | 独立生成的 32 字节随机密钥，编码为 64 位十六进制字符串 |
| Actions Variable       | `CLOUDFLARE_ACCOUNT_ID`  | `wrangler.jsonc` 中的部署账号                          |
| Worker Secret          | `BOOTSTRAP_TOKEN`        | 首次创建个人账号的私密初始化密钥                       |

Worker Secret 保存在 Cloudflare，常规发布会保留，无需放进 Actions。`BOOTSTRAP_TOKEN` 只在账号尚未创建时使用；创建后初始化接口关闭。生产工作流使用的 GitHub Actions 固定到具体提交版本。令牌过期或撤销后，需要更新 Actions Secret 才能继续部署。

部署位置由 `cloudflare/wrangler.jsonc` 确定。复用到其他账号时，先创建自己的 D1 并替换账号 ID、数据库 ID、部署地址，再配置自己的凭据。不要直接部署到本仓库的资源。

### 人生地图历书

[Worker 配置](../cloudflare/wrangler.jsonc)中的 `17 20 * * *` 每天北京时间 04:17 触发[历书同步](subsystems/life-map.md#历法和放假安排)。发现新册后使用 [Browser Run 绑定](https://developers.cloudflare.com/browser-run/quick-actions/)运行 PDF.js。只向云端浏览器提供紫金山天文台公开 PDF 和本站静态模块。解析、校验或写入出错时可在对应定时任务日志中查看失败原因。

`PUBLIC_ORIGIN` 指向本部署的公网地址，变更域名时一并修改。构建会复制两个 PDF.js 模块到 `/pdfjs/`，仅这两个静态模块允许跨域加载。[发布检查](../scripts/verify-cloudflare.mjs)核对模块的响应头和历书接口的登录要求。

模块检查失败时，脚本每隔 3 秒重试该文件，最多重试两次。收到异常响应时，日志会记录 HTTP 状态、内容类型、跨域响应头和 Cloudflare 请求标识 `CF-Ray`。三次均失败时，线上验证报错。可在 Actions 中单独核对 `Migrate D1 and deploy Worker` 步骤的迁移结果和版本号。

## 首次手动部署

```sh
pnpm install --frozen-lockfile
pnpm --dir cloudflare exec wrangler login
pnpm check
pnpm --dir web build
pnpm test
pnpm --dir cloudflare run deploy
pnpm --dir cloudflare exec wrangler secret put BOOTSTRAP_TOKEN
node scripts/verify-cloudflare.mjs
```

最后一个 Wrangler 命令交互输入随机初始化密钥，不要使用账号密码作为初始化密钥。访问线上页面，输入初始化密钥、登录账号和自行设置的密码，创建自己的空间。不要把初始化密钥写入代码、提交记录、工单或截图。

`pnpm deploy` 可用于后续手动发布，复用 D1，不清空历史数据。迁移文件已执行后不要修改，应添加新的迁移文件。对生产数据做变更前可使用 D1 导出，并将备份保存在仓库之外。

应用内的[导出计划](../cloudflare/src/routes/workspace.ts)生成 JSON 文件。任务列表排除标记为已删除的任务，保留已完成、已搁置和自动过期的任务。持久目标包括回收站中尚未永久删除的目标，方便对照每日打卡记录。应用不提供整库恢复。

## 云端行为与验证

- 日期按北京时间自然日计算；每日任务读取时事务补齐已到来的日期，不依赖页面一直开启。未来日期不提前计入统计。
- D1 唯一约束、事务和触发器避免并发生成重复任务；永久删除的每日任务保留生成标记，不会复活。任务编辑使用版本号拒绝过期写入。
- 会话 Cookie 使用 HTTPS Secure、HttpOnly、SameSite=Strict；跨站写入拒绝。密码使用随机盐的 Web Crypto PBKDF2；登录失败限流保存在 D1，不依赖单个 Worker 内存。
- 接口类型位于 `shared/contracts.ts`，前端和云端共用。`cloudflare/test/api.test.mjs` 通过 Miniflare 在 Workers/SQLite 运行时测试初始化、登录、任务生命周期、并发、持久目标、历史统计、语录缓存和导出。
- 资源面板的 D1 存储来自数据库返回的实际大小；Worker 已用内存无法读取，明确标记未知。128 MiB 是运行上限，不是实时使用量。
- 公开的是前端和登录页；计划、统计、资源、导出和语录接口都要求登录。没有公开注册、多人空间、密码找回或本地数据自动迁移。

参考：[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)、[Workers 静态资源](https://developers.cloudflare.com/workers/static-assets/)。本项目没有启用付费套餐。
