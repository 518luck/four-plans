# Cloudflare 部署

项目使用一个 Worker 同时提供前端静态资源和 `/api/*` 接口，D1 保存数据（本地开发通过 Wrangler 模拟运行时和本地 D1）。云端创建了独立的生产数据库，不会导入本地测试账号和计划。

## 聊天技能沙盒

[本地启动脚本](../scripts/wrangler.mjs)检测 `docker info`，可用时 `pnpm dev` 和 `pnpm start` 选择 [Wrangler 的 sandbox 环境](../cloudflare/wrangler.jsonc)。首次运行需下载和构建[镜像](../cloudflare/Dockerfile)，其中的 `sandbox-shim` 与 [Sandbox SDK](https://developers.cloudflare.com/sandbox/reference/files/) 版本保持一致。启动日志应出现 `SKILL_SANDBOX`。Docker 未运行时使用默认配置，启动 Docker 后重启项目即可。两种配置使用同一份本地 D1。

镜像构建时安装 Python 3、python-docx、python-pptx、openpyxl、XlsxWriter、Pillow、LibreOffice、Poppler、Chromium 和中文字体。修改 Dockerfile 后重启本地服务以重新构建。执行时容器断网，无法临时下载依赖。可在普通聊天中请求生成 Word、PPT、Excel 和 PDF，检查回复中的单文件和 ZIP 下载。

默认发布和 CI 使用顶层配置，支持选择技能和按需读取资料。线上执行脚本和生成文件需要 [Workers Paid 和 Cloudflare Containers](https://developers.cloudflare.com/containers/platform/pricing/) 并启用沙盒绑定。本地启用 Docker 不会更改云端套餐。

需要检查容器构建时，先执行 `pnpm build` 和 `node web/scripts/prepareHealthBooks.mjs`，再运行 `pnpm --dir cloudflare exec wrangler deploy --env sandbox --dry-run`。这一步只在本地打包。若确定线上要启用容器，先核对套餐、令牌权限和用量预算，再把 [deploy 脚本](../cloudflare/package.json)最后一步改为 `wrangler deploy --env sandbox`。两个环境指向同名 Worker 和同一生产 D1，修改域名、浏览器或数据库绑定时需同步更新两处。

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
