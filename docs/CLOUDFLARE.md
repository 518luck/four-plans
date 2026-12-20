# Cloudflare 部署

项目使用一个 Worker 同时提供前端静态资源和 `/api/*` 接口，D1 保存数据（本地开发通过 Wrangler 模拟运行时和本地 D1）。云端创建了独立的生产数据库，不会导入本地测试账号和计划。

## 本地服务检查

按[项目复用规则](../AGENTS.md#本地服务复用)，在准备书库、构建或迁移之前检查。根目录的 `pnpm dev` 和 `pnpm start` 先检查目标端口。端口占用时在书库准备和迁移前退出，不接管进程。确认兼容后直接访问已有地址。自定义端口和独立入口仍需主动检查。

| 入口 | 核对已有服务时要区分的行为 |
| --- | --- |
| [`pnpm dev`](../scripts/dev.mjs) | 准备书库并应用本地 D1 迁移，再启动 Wrangler（8792）和 Vite（5178，严格端口）。[Vite](../web/vite.config.ts) 将 API 转到 `127.0.0.1:8792`。 |
| [`pnpm start`](../scripts/start.mjs) | 要求已有 `web/dist/index.html`，准备书库并迁移，再由 Wrangler 提供构建产物和 API。检查 `HOST`、`PORT`（默认 8792）和构建版本。 |
| [`pnpm --dir web dev`](../web/package.json) | 单独启动 Vite，仍会访问固定的 API 目标。 |
| [`pnpm --dir cloudflare dev`](../cloudflare/package.json) 或直接运行 Wrangler | 前者准备书库并以顶层配置启动 8792，不走根脚本的迁移和 Docker 检测。直接调用时核对实际参数、环境和持久化目录。 |

1. 在 macOS 用 `lsof -nP -iTCP -sTCP:LISTEN` 查实际监听，包括自定义端口。用 `lsof -a -p PID -d cwd` 核对工作区，沿父进程核对启动方式、环境和绑定，避免输出密钥。检查代码版本、未提交改动和热更新影响。容器可用 `docker ps -a --filter name=four-plans` 辅助定位，不能凭名称或端口判断归属。
2. 确认目标是本地项目后，匿名请求实际地址的 [`GET /api/health`](../cloudflare/src/index.ts)，例如 `curl -q --noproxy '*' --max-time 3 http://127.0.0.1:8792/api/health`。检查 Vite 时也核对代理目标和前端内容。返回 200 和 `{"status":"ok"}` 只能证明 API 与 D1 可读，不能证明构建、迁移或沙盒能力匹配。
3. 核实其他任务是否允许共享，尤其注意热更新、重建 `web/dist` 和迁移。换端口不会隔离默认 D1，同主机不同端口也共享 Cookie。用独立浏览器会话，写入测试使用独立数据，不在借用实例上初始化、迁移或重置。保留[测试 fixture](../cloudflare/test/fixture.mjs) 的临时 D1 和下述每次技能执行的独立容器，不把 workerd 的 proxy 当作应用入口。

## 聊天技能沙盒

[本地启动脚本](../scripts/wrangler.mjs)检测 `docker info`，可用时 `pnpm dev` 和 `pnpm start` 选择 [Wrangler 的 sandbox 环境](../cloudflare/wrangler.jsonc)。首次运行需下载和构建[镜像](../cloudflare/Dockerfile)，其中的 `sandbox-shim` 与 [Sandbox SDK](https://developers.cloudflare.com/sandbox/reference/files/) 版本保持一致。启动日志应出现 `SKILL_SANDBOX`。Docker 未运行时使用默认配置。已启动的默认实例不会因 Docker 上线而自动获得沙盒绑定。两种配置使用同一份本地 D1。

[技能工具](../cloudflare/src/skillSandbox.ts)每次调用 `run_skill` 都用随机 ID 获取独立实例。[沙盒 Worker](../cloudflare/src/sandboxWorker.ts) 在 `run` 中启动容器，在 `finally` 中调用 `container.destroy()`。本地 workerd 另建一个配对的网络代理，即使任务禁用互联网也会出现。正常情况下代理在执行容器之后才删除。此期间重载或退出可能留下代理。

根脚本为每次运行生成唯一的本地 Worker 名称。[清理脚本](../scripts/sandbox.mjs)只处理该实例。执行容器销毁后，等待 30 秒让 workerd 回收代理。收到代理销毁事件就取消等待。若仍只剩配对代理，核对完整 ID、镜像、状态、挂载和重启策略，停止后检查写入层，仅有临时证书或没有写入时删除。

Wrangler 正常退出、报错或被中断时，启动脚本取消等待并按本次实例标识复查，补上漏掉的销毁事件。先处理与代理共享网络的本次执行容器，再复查代理。执行容器只允许临时进程标记。发现其他文件时保留容器并报告。本实例无剩余容器后，只清理其随机名称对应的 SkillSandbox 元数据目录。先核对文件和 SQLite 表，发现未知内容则保留。直接运行 Wrangler、强制杀死启动脚本或 Docker 不可用时无法保证自动收尾，按[项目手册](../AGENTS.md#本地服务复用)检查原始 ID。保留共享镜像、D1 和持久卷。

用[本地服务测试](../cloudflare/test/local-services.test.mjs)检查端口冲突与清理范围。真实验证使用独立工作区与测试数据，记录完整任务 ID，分别检查正常完成、命令失败后立即重载、执行期间中断。退出后核对全部容器（包括已停止的容器）和原有会话。

镜像构建时安装 Python 3、python-docx、python-pptx、openpyxl、XlsxWriter、Pillow、LibreOffice、Poppler、Chromium 和中文字体。修改 Dockerfile 后需重新构建镜像，先确认重启不会打断其他任务。执行时容器断网，无法临时下载依赖。可在普通聊天中请求生成 Word、PPT、Excel 和 PDF，检查回复中的单文件和 ZIP 下载。

线上使用 [`production` 环境](../cloudflare/wrangler.jsonc)的 `SKILL_SANDBOX` [服务绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)。私有 Worker `four-plans-skills` 通过 [Workers VPC](https://developers.cloudflare.com/workers-vpc/get-started/) 和 Cloudflare Tunnel 访问京东云。主站保留 Workers Free，D1、浏览器、定时触发器和静态资源沿用原配置。VPC 在公测期间对所有 Workers 套餐免费，公测结束时复查定价。京东云主机按原套餐计费。

[部署脚本](../cloudflare/package.json)和 CI 使用 `--env production`。顶层用于无 Docker 的本地开发，`sandbox` 用于有 Docker 的本地开发，两者都不会调用京东云。修改 D1、浏览器或变量时同步核对三处配置。用 `pnpm --dir cloudflare run pretest` 检查生产绑定。仅在检查本地容器构建时，先执行 `pnpm build` 和 `node web/scripts/prepareHealthBooks.mjs`，再运行 `pnpm --dir cloudflare exec wrangler deploy --env sandbox --dry-run`。

私有 Worker 和京东云服务单独维护。首次部署、密钥轮换、更新执行镜像和故障排查见[沙盒运维说明](../sandbox/README.md)。应用的 GitHub Actions 沿用 Workers 脚本和 D1 编辑权限。私网绑定权限和任务密钥只在部署私有 Worker 时需要。

## 一次性 Docker 资源

任务脚本在启动子进程前就监听 SIGINT 和 SIGTERM，收到中断时转发给任务，等它退出后再按本次标识清理。用[中断测试](../cloudflare/test/docker-task.test.mjs)核对清理范围和退出码。

根启动脚本继续自动检测 Docker。使用默认 Docker 命令时，[本地构建入口](../scripts/wrangler-docker.sh)给 Wrangler 的 SkillSandbox 临时镜像标记运行 ID 和原始标签，并限制按镜像查找容器的范围。每次根服务退出后，[清理脚本](../scripts/docker-task.mjs)复查标签及所有容器的引用。仅删除同一任务、原始单标签、无引用的临时镜像。保留基础镜像、代理镜像、构建缓存和交付物。自定义 `WRANGLER_DOCKER_BIN` 继续使用原配置，不接管其构建。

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

`pnpm dev`、`pnpm start` 和 `pnpm --dir cloudflare run deploy` 启动前运行[书库准备脚本](../web/scripts/prepareHealthBooks.mjs)。首次在干净的工作区运行需要访问 WHO 和国家卫健委。脚本只补缺失的书目。已有 `cloudflare/health-originals/books.json` 时复用项目文件。可单独执行 `node web/scripts/prepareHealthBooks.mjs` 检查或补齐。需要在另一台主机部署相同版本时，可私下复制这份文件。

书库文件由 Git 忽略，只在打包 Worker 时编入服务端。公开仓库和前端构建产物不含这些原文。自动部署在独立的部署任务中从原站生成书库，若准备失败则停止发布，保留现有部署。测试使用[简短样例](../cloudflare/test/health-books.json)，不访问原站。发布检查验证未登录访问私人书库、最新入库、分类目录和文章正文均返回 401。

[循证健康知识库](subsystems/health.md#循证健康知识库)通过独立的 Cron `5 10,16 * * *` 每天北京时间 18:05 和 00:05 检查 Cochrane 中文站，并通过 Europe PMC 核对 PubMed。D1 迁移 [0061](../cloudflare/migrations/0061_health_reviews.sql) 删除旧的医院稿件归档和同步时间，启用系统综述表。核验失败时不新增条目，外站恢复后再次检查。macOS 本地 Wrangler 通过[启动脚本](../scripts/wrangler.mjs)使用 Node 内置的受信根证书，保留已有的 `NODE_EXTRA_CA_CERTS` 设置。

## 自动部署

仓库 `518luck/four-plans` 的 `main` 分支推送触发 `.github/workflows/cloudflare.yml`。检查通过后才会部署。Pull Request 不部署、不读取部署令牌。部署按顺序执行 D1 新增迁移和 Worker 发布，随后检查首页、健康接口、匿名会话，以及未登录访问计划、人生地图、攒钱、定时任务、语录和资源接口均被拒绝。

仓库配置：

| 类型             | 名称                    | 内容                                         |
| ---------------- | ----------------------- | -------------------------------------------- |
| Actions Secret   | `CLOUDFLARE_API_TOKEN`  | 限定部署账号的 Workers 脚本编辑、D1 编辑令牌 |
| Actions Variable | `CLOUDFLARE_ACCOUNT_ID` | `wrangler.jsonc` 中的部署账号                |
| Worker Secret    | `BOOTSTRAP_TOKEN`       | 首次创建个人账号的私密初始化密钥             |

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

`pnpm deploy` 可用于后续手动发布，复用 D1，不清空历史数据。迁移文件已执行后不要修改，应添加新的迁移文件。对生产数据做变更前可使用 D1 导出，并将备份保存在仓库之外；应用内 JSON 导出不含回收站，也不提供整库恢复。

## 云端行为与验证

- 日期按北京时间自然日计算；每日任务读取时事务补齐已到来的日期，不依赖页面一直开启。未来日期不提前计入统计。
- D1 唯一约束、事务和触发器避免并发生成重复任务；永久删除的每日任务保留生成标记，不会复活。任务编辑使用版本号拒绝过期写入。
- 会话 Cookie 使用 HTTPS Secure、HttpOnly、SameSite=Strict；跨站写入拒绝。密码使用随机盐的 Web Crypto PBKDF2；登录失败限流保存在 D1，不依赖单个 Worker 内存。
- 接口类型位于 `shared/contracts.ts`，前端和云端共用。`cloudflare/test/api.test.mjs` 通过 Miniflare 在 Workers/SQLite 运行时测试初始化、登录、任务生命周期、并发、持久目标、历史统计、语录缓存和导出。
- 资源面板的 D1 存储来自数据库返回的实际大小；Worker 已用内存无法读取，明确标记未知。128 MiB 是运行上限，不是实时使用量。
- 公开的是前端和登录页；计划、统计、资源、导出和语录接口都要求登录。没有公开注册、多人空间、密码找回或本地数据自动迁移。

参考：[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)、[Workers 静态资源](https://developers.cloudflare.com/workers/static-assets/)。本项目没有启用付费套餐。
