# 子系统设计参考文档

按要修改的行为选择设计页，再沿页面中的链接核对源码和测试。前端和 Worker 共用 [TypeScript 契约](../../shared/contracts.ts)，HTTP 与定时处理入口在 [Worker](../../cloudflare/src/index.ts)。

| 子系统        | 设计页与适用范围                                                    |
| ------------- | ------------------------------------------------------------------- |
| 账号与会话    | [首次设置、登录、资料与会话失效](account.md)                        |
| 计划看板      | [任务位置、乐观更新、搁置箱、回收站与统计](board.md)                |
| 标签管理      | [计划与博客的标签分类、编辑、关联和删除](board.md#标签管理)         |
| 持久计划      | [每日任务生成、换日、打卡与恢复](recurring.md)                      |
| 飞书提醒      | [计划提醒和戒烟回访的触发与发送](reminders.md)                      |
| 定时任务      | [自动发送聊天消息、运行记录、通知和多云日记](scheduled-tasks.md)    |
| AI 聊天与多云 | [会话、文档、作品、摘要、侧聊、文件与后台生成](chat.md)             |
| 博客          | [个人文章、标签筛选、Markdown 编辑与搜索](blog.md)                  |
| 日记          | [个人日记、多云日记与记忆](diary.md)                                |
| 人生地图      | [节日日历、插旗、地点与引用个人日记](life-map.md)                   |
| 戒烟          | [事件、救急记录与回访状态](quit.md)                                 |
| 攒钱          | [收支、工资时钟、存款与贷款](savings.md)                            |
| 健康          | [健康导航、每日健康、循证健康知识库、四组记录与健康趋势](health.md) |
| 运行与部署    | [Cloudflare 部署、迁移和线上验证](../CLOUDFLARE.md)                 |

各设计页的「验证」列出可选的回归用例和手动场景。按[分级测试](../code-standards.md#分级测试)选择本次受影响的部分，覆盖相关调用方。

## Worker 路由

[Worker 入口](../../cloudflare/src/index.ts)只把 `/api` 和 `/api/` 下的请求交给 Hono，其他路径交给静态资源绑定。[本地代理](../../web/vite.config.ts)沿用这个边界，`/api-client.js` 等资源仍由 Vite 提供。定时触发器仍由 `scheduled` 处理。每个 API 请求共用一份 [D1 会话和请求时间](../../cloudflare/src/http.ts)，写请求先检查来源。`GET /api/health` 和[账号模块](../../cloudflare/src/routes/account.ts)中的 `GET /api/session`、`POST /api/setup`、`POST /api/login` 允许匿名访问。其余业务路由都在会话校验后挂载。

在[业务路由目录](../../cloudflare/src/routes)查找接口时，先看入口中 `api.route` 的路径前缀，再看对应模块的方法和子路径。例如 `POST /api/chat/send` 由 `/api/chat` 和 [chatRoutes.post("/send")](../../cloudflare/src/routes/chat.ts) 组成。新增业务路由时沿用 [input](../../cloudflare/src/auth.ts) 的字段和大小限制。业务错误由 `onError` 统一返回 `{ error, code }`。登录前访问受保护或未知路径返回 401，登录后未匹配的方法或路径返回 404。`HEAD` 不执行 `GET` 业务逻辑。见[路由边界测试](../../cloudflare/test/routes.test.mjs)。

[工作区路由](../../cloudflare/src/routes/workspace.ts)提供资源信息和数据导出。[每日语录](../../cloudflare/src/routes/quotes.ts)负责读取和更换语录。其余业务接口见上表各子系统的设计页。

## 应用日志

前端和 Worker 通过[共享入口](../../shared/logger.ts)使用 Pino，默认记录警告和错误。开发时，浏览器日志通过 [Vite 热更新通道](../../web/scripts/browserLogs.ts)写入 `.logs/browser.log`，[本地 Worker](../../scripts/wrangler.mjs) 的日志写入 `.logs/worker.log`。两份日志各自按大小和日期轮转，详见[本地日志](../CLOUDFLARE.md#本地日志)。Worker 使用 [Cloudflare 日志采集](../../cloudflare/wrangler.jsonc)。浏览器还会记录未捕获异常和未处理的 Promise 拒绝（`ui.uncaught_error`、`ui.unhandled_rejection`），根渲染错误记 `ui.root_failed`，分区错误 `ui.section_failed` 附带 `componentStack` 和可选的 `boundary` 名称。

生产构建的浏览器 warn/error 在[客户端上报器](../../web/src/clientLogs.ts)中脱敏后上报：warn 采样 25%，error 全量；每个级别还有客户端每分钟上限。请求 `POST /api/client-logs`，需要已登录；Worker [接口](../../cloudflare/src/routes/clientLogs.ts)限制 16 KiB 请求体、字段层级和事件格式，按用户在每个 Worker 实例内每分钟最多 60 条限流，再次脱敏后以 `browser.<原事件>` 写入 Pino，并附 `clientTime` 与本次上报的 `reportRequestId`。原记录里的 `httpRequestId` 保留用于关联最初失败的请求。上报失败只在浏览器静默丢弃，不会递归产生新日志；登录前或会话失效时的浏览器日志仍只留在控制台。开发模式不启用上报，继续走上面的 Vite 通道。

[共享异常字段](../../shared/logger.ts)保留原始异常类型 `errorType`、消息 `message` 和堆栈 `stack`，通过 `cause` 逐层查看包装前的错误，批量失败的子错误在 `errors` 中。`location` 标出首个脚本位置，`causeType`、`causeLocation` 和 `sourceCode` 便于按底层类型、位置和错误码查找。见[异常字段测试](../../web/test/logger.test.mjs)。

[脱敏规则](../../shared/logRedaction.ts)把凭证、用户输入等敏感字段和调用方指定的敏感值替换为 `[REDACTED]`。解析器回显的用户片段、SQL 字符串值、URL 凭证和查询参数也需要遮盖。堆栈中每帧保留函数、脚本名和行列号，去掉本地目录和网址。自由文本中的任意私人内容无法仅凭格式可靠识别，新增调用点时要传入已知的敏感值。

[浏览器请求](../../web/src/api.ts)用 `client.request_failed` 区分断网、超时、响应读取和聊天流解析失败。未按约定返回错误的网关响应也保留脱敏后的报错文本。日志附带脱敏的 `route` 模板和 `httpRequestId`，请求同时通过 `X-Request-Id` 发送该编号；DSH 会话传输的失败单独记录为 `chat.dsh_transport_failed`。主动取消和服务端返回的业务错误不重复记录。[聊天任务](../../web/src/chatRuns.ts)重试后仍失败时，才记录本次提交或快照读取的故障。浏览器存储、文件、音频和资源加载失败保留原有提示或降级路径。见[浏览器异常测试](../../web/test/client-errors.test.mjs)。

[API 异常处理](../../cloudflare/src/http.ts)在返回错误时记录一次失败。意外异常使用 `api.unexpected_error`。5xx 和带有上游状态、具体原因或底层异常的 `HttpError` 使用 `api.request_failed`，其中[戒烟劝告](../../cloudflare/src/routes/quit.ts)沿用 `quit.advice_failed`。HTTP 请求附带方法、路由模板和与响应头 `X-Request-Id` 相同的 `httpRequestId`，[后台聊天](../../cloudflare/src/chatSessions/business.ts)附带 `sessionId` 和 `requestId`。定时聊天的宿主错误同时带 `taskId`、`requestId` 和 `stage`，宿主未记录的失败记 `chat.scheduled_run_failed`。后台维护、账户会话撤销、作品服务状态、DSH 流和后台聊天收尾失败分别记 `scheduled.files_maintenance_failed`、`account.chat_revoke_failed`、`open_artifacts.status_failed`、`chat.session_stream_failed` 和 `chat.background_run_failed`。普通输入校验、未登录和主动取消保持静默。见[路由测试](../../cloudflare/test/routes.test.mjs)和[后台聊天测试](../../cloudflare/test/chat-runs.test.mjs)。

排查[日记生成](scheduled-tasks.md#多云日记)、[提醒发送](reminders.md#两种发送结果)、[语音合成](../../cloudflare/test/speech.test.mjs)或[戒烟救急](../../cloudflare/test/quit-advice.test.mjs)时，先按事件和时间查找。`status` 和 `errorCode` 表示应用响应，`upstreamStatus` 和 `upstreamCode` 表示上游 HTTP 状态和数字业务码，`reason` 表示具体原因。[上游错误字段](../../shared/upstream.ts)中的 `upstreamBody` 保存脱敏后的第三方报错原文，最多 4096 字符，超出时追加截断标记并带 `upstreamBodyTruncated`；`upstreamRequestId` 优先取响应头，缺失时从 JSON 的 `request_id` 或 `requestId` 读取。第三方没有返回正文、请求编号或连接未建立时，对应字段可能为空。业务层通过 [HttpError](../../cloudflare/src/domain.ts) 的 `cause` 保留原异常，内外错误码不同时用 `causeCode` 保留内层码。Worker 部署时上传 source map，Cloudflare Workers Logs 中的堆栈可映射回源文件；本地 `.logs/worker.log` 仍保留打包后的脚本位置。

排查[每日语录](../../cloudflare/src/routes/quotes.ts)时，结合 `reason` 和 `upstreamStatus` 区分内容缺失与上游 HTTP 失败。[主动关心](../../cloudflare/test/mascot-actions.test.mjs)返回 `silent` 时保持静默，无法解析或结构错误时记录 `mascot.care_decision_failed`。

## 按需加载

[入口 HTML](../../web/index.html)在首屏绘制前读取本机主题和配色。[生产构建](../../web/vite.config.ts)合并多页共用的图标、基础控件和动画依赖，页面功能保留独立入口。[构建测试](../../web/test/static-loading.test.mjs)检查入口脚本数量、各页实际依赖与[静态资源缓存](../CLOUDFLARE.md#静态资源缓存)。

本地开发时，[Vite](../../web/vite.config.ts) 使用工作区的 `web/.cache/vite`。Node 测试使用独立的 `web/.cache/vite-test`，关闭客户端依赖自动扫描。[前端测试](../../web/package.json)按文件串行运行，避免多个 Vite 实例同时预构建依赖。验证时保持开发服务开启，运行日记和[聊天插件测试](../../web/test/chat-plugins.test.mjs)，再打开聊天页检查脚本请求。DSH 插件运行时随聊天页加载，由[构建测试](../../web/test/static-loading.test.mjs)确认不会进入应用首屏。

切换页面时，[DeferredSection](../../web/src/LazySection.tsx) 先显示导航和加载提示，代码就绪后再展示内容。计划、持久计划和个人日记共用[按需加载的编辑器](../../web/src/LazyMarkdownEditor.tsx)。列表和预览无需下载正文编辑器。

[页面与弹窗](../../web/src/App.tsx)用[局部错误边界](../../web/src/LazySection.tsx)隔离加载失败。页面加载或渲染失败时，在内容区居中显示四格标志、一句说明「它可能刚更新完，或者网络信号溜号了。」和「重新加载页面」，保留导航。首次打开时连接不上服务，也显示同一套提示和「重新加载页面」。四格的小眼睛每 3.8 秒一轮左右张望、眨眼，右上角的虚线块会探出半个身子并冒出一个问号；悬停按钮时眼睛往下看，按下时眨眼。开启「减少动态效果」后显示原来的静态四格标志。视口高度不超过 420px 时收起标志，优先显示操作按钮。计划编辑器和每日任务过期时间选择器使用紧凑提示，保留弹窗的关闭操作。多云气泡在富文本加载失败时显示原文。由用户决定何时重新加载页面，以免打断其他编辑。

[工作区布局](../../web/src/styles.css)跟随入口加载，聊天脚本和聊天样式都未下载时也能让提示占满可用空间。页面脚本和首批数据加载时共用[四格加载提示](../../web/src/PageLoading.tsx)。在内容区居中显示，保留导航和读屏状态。默认等待 150 毫秒再淡入图标，超过 1.2 秒再显示文字。开启「减少动态效果」后直接显示静态图标和文字。计划总览首次读取只显示一处提示，有数据时后台刷新保留看板。

整页提示沿用主栏底色。收起的提问气泡不占一整行，展开输入框时在上方的可用区域居中显示提示。页面已有工具栏、日期表盘或足迹列表时，提示只占剩余空间。切换页面后，保留在后台的日记和画卷不影响当前页面。

验证时延迟看板请求，检查计划统计、标签管理和搁置箱在手机横屏下的加载提示及数据返回后的切换。分别拦截聊天、持久计划、[画卷和节日日历](../../web/src/LifeMapPage.tsx)的脚本请求，在宽屏、手机竖屏和横屏下检查提示居中、按钮可见、慢网文字、四格表情动作和减少动态效果时的静态回退。展开再收起提问输入框，切换到其他页面，确认没有残留的提示或额外留白。恢复网络后点击「重新加载页面」再打开对应页面。拦截计划编辑器脚本时，检查关闭弹窗后看板仍可操作。

## 工作区导航与刷新

桌面和手机共用[导航清单](../../web/src/SidebarQuickRail.tsx)的 `navigation`。[App](../../web/src/App.tsx) 切换栏目时用 `viewHash` 更新地址，首次打开、刷新和浏览器前进或后退时用 `viewFromHash` 读取当前栏目。计划总览使用根地址，其余栏目使用 `#` 加栏目名，例如 `#statistics`、`#diary` 和 `#settings`。未知地址显示计划总览。进入、切换或离开[健康分组](health.md)时新增历史记录，其他切换替换当前记录。

[自动刷新](../../web/src/workspaceRefresh.ts)在进入需要数据的栏目时立即读取，之后仅在页面可见时每 30 秒读取一次。窗口重新聚焦或页面恢复可见也会触发读取，同一资源有自动请求在途时不重复发起。离开后停止监听。[计划看板](board.md)、[博客标签](blog.md#文章标签)和[飞书设置](reminders.md)分别按需请求。见[栏目刷新测试](../../web/test/workspace-board.test.mjs)。

[刷新测试](../../web/test/board-refresh.test.mjs)覆盖导航清单中所有栏目的地址。桌面和手机分别从导航打开计划统计、持久计划、搁置箱、标签管理、我的日记和个人设置，刷新后核对面包屑与页面内容，确认日记列表正常显示。点面包屑返回计划总览，检查地址保留原查询参数。

[滚动位置](../../web/src/workspaceScroll.ts)在 `pagehide` 时写入当前标签页的 `sessionStorage`，同一账号刷新同一栏目时读取一次。桌面记录主内容区，手机也记录整页。用 `data-scroll-area` 标记独立滚动的四格计划列表、统计热力图、持久计划、搁置箱和攒钱的最近记录与待记支出。聊天消息仍由[聊天页](chat.md)控制滚动。位置不包含筛选、分页、弹窗或编辑内容。

恢复时等列表挂载和工作区内容增高，内容变短时最多滚到末尾。用户滚动、按键、点按或离开栏目后停止等待。浏览器存储不可用时仍可正常导航。见[滚动恢复测试](../../web/test/workspace-scroll.test.mjs)。在桌面和手机分别滚动页面和内部列表后刷新，核对横向和纵向位置。延迟统计明细请求，加载中手动滚动，确认明细返回时页面不跳动。

## 桌面快捷导航

[快捷栏](../../web/src/SidebarQuickRail.tsx)的计划总览、AI 聊天、健康、其他、博客和个人设置共用[动态图标](../../web/src/icons.tsx)。鼠标移入按钮、按下或键盘聚焦时触发动效，离开或失焦时复位。系统开启「减少动态效果」后显示静态图标。验证时检查整个按钮的触发范围、Tab 聚焦、跳转和选中状态。

快捷栏按钮（含使用规则和账号）共用[悬停提示](../../web/src/components/ui/tooltip.tsx)。首次悬停 250 毫秒后在按钮右侧居中显示名称，移到相邻按钮或用 Tab 聚焦时无需等待。动画沿用[悬停提示](#悬停提示)的共用样式。检查快速划过时不闪现提示，按 Esc 可收起提示并保留焦点，打开账号菜单时提示消失。

账号菜单在「个人资料」和「退出登录」之间显示「切换到浅色」或「切换到深色」。菜单与[外观与体验](../../web/src/ThemeSettings.tsx)共用 [useThemePreferences](../../web/src/useThemePreferences.ts) 的 `chooseTheme`。跟随系统时按当前显示的主题切换，选择后在当前浏览器记住指定模式，保留浅色和深色各自的配色。用鼠标和键盘分别切换，检查菜单收起、刷新后主题保留，再从设置恢复「跟随系统」。开启「减少动态效果」时，两处都应立即切换。

[「我的空间」侧栏](../../web/src/App.tsx)按 `workspaceNavigation` 渲染五个按钮，其他、健康、戒烟分组的导航项和[设置分组](../../web/src/SettingsPage.tsx)也沿用[动态图标](../../web/src/icons.tsx)和快捷栏的触发方式、系统动效偏好。依次检查四格缩放、柱形起伏、箭头沿轨道前进半圈、箱盖抬起和标签摆动；悬停「其他 → 素材库」、健康分组和设置条目，确认图标短暂动一下，移开后复位。手机主导航共用这组图标，检查图标和文字对齐。

## 侧栏顶部按钮

[博客](blog.md)的「全部文章」和 [AI 聊天](chat.md)的「新聊天」共用 [SidebarTopAction](../../web/src/SidebarTopAction.tsx)。[工作区样式](../../web/src/styles.css)统一控制顶部间距和轮廓。桌面按钮距顶栏 12px，高 36px，左边缘顺着头像下方的弧线，Doom 64 配色使用折线。手机抽屉使用常规矩形按钮。主按钮可通过 `current` 显示选中状态，右侧的 `trailing` 可放独立操作，菜单、拖放和点击行为由页面提供。

在 901px 和宽屏切换博客和聊天，检查两个按钮的高度、左边缘和顶栏间距。点击弧线外侧空白应无反应。用 Tab 区分主按钮和「＋」，展开菜单再按 Esc，检查焦点和分隔线位置。切换配色并在 900px 以下检查手机抽屉。

## 数据表格

[搁置箱和回收站](../../web/src/PlanReviewList.tsx)、[内置工具](../../web/src/AiChatToolsPanel.tsx)、[收支明细](../../web/src/SavingsTable.tsx)与[健康趋势](../../web/src/HealthReport.tsx)共用 [Table](../../web/src/components/ui/table.tsx)。表格沿用主题圆角，表头高 40px，使用次要背景色和文字色。表格无外框和行分隔线。[公共样式](../../web/src/styles.css)让可点击的行在悬停、聚焦、展开或勾选时高亮。各页面负责列宽、窄屏排布和滚动区域。

在桌面和手机上核对表头，检查工具分类筛选和工具详情、收支按日小计和勾选、搁置箱和回收站排序与空状态。滚动长列表和健康月报时，表头应保持可见。

## 悬停提示

[快捷栏](../../web/src/SidebarQuickRail.tsx)、[博客、日记和计划的编辑模式](../../web/src/DiaryMarkdownEditor.tsx)与[聊天轨迹时间线](../../web/src/trajectory/TrajectoryTimeline.tsx)使用同一个 [Tooltip](../../web/src/components/ui/tooltip.tsx)，箭头继承气泡底色。[统计热力图](../../web/src/statistics.css)和[持久计划打卡墙](../../web/src/recurring.css)保留各自的定位方式，配色同样取自 [styles.css](../../web/src/styles.css) 的 `--tooltip-background` 和 `--tooltip-foreground`。

所有提示共用 [styles.css](../../web/src/styles.css) 的 `popup-motion` 和 `tooltip-motion`。提示从触发器一侧偏移 4px、缩放至 98% 的状态开始，220 毫秒内淡入并回到原位，收起时沿原路用 100 毫秒淡出。各入口保留原有的悬停等待时间。热力图和打卡墙通过 [useCellTooltip](../../web/src/useCellTooltip.ts) 在淡出期间保留最后一个格子的内容与位置。

切换深浅主题，依次悬停快捷栏「博客」、文章顶栏「Markdown 源码」和「可视化编辑」，核对底色、文字和箭头。深色模式下使用比面板稍亮的灰底和浅色文字，浅色模式下使用深底浅字。在编辑弹窗、时间线、热力图和打卡墙上重复检查。快速移出再移回格子，确认提示只显示一份且不会突然消失。用键盘聚焦热力图格子，按 Esc 收起提示，焦点留在原格。打卡墙保留按 Esc 关闭详情弹窗的操作。开启「减少动态效果」后检查所有提示均无过渡。

## 工作区边距

[公共内容容器](../../web/src/WorkspaceContent.tsx)统一包裹工作区页面，包括助手配置、多云日记和「更多」。[工作区输入框](chat.md#对话输入栏)展开时在页面底部相对浏览器窗口水平居中。普通聊天和多云对话保留自己的消息和输入布局。[工作区样式](../../web/src/styles.css)用 `--workspace-gutter` 控制左右留白，内容居中，宽度受可用空间和 `--workspace-content-width` 限制。[我的日记](diary.md)沿用这个上限，桌面日期表盘优先使用居中后留出的左侧空间。上下各留 20px，底部至少留出设备安全区。手机分组导航在容器上方。各页面只设置内部元素间距，不再叠加外层留白。

在桌面和手机上切换计划总览、个人设置、人生地图、多云日记、助手配置和「更多」。检查标题、分隔线和卡片的左右边界，开启常驻滚动条后再切换长短页面，确认内容不会横移。

## 弹窗尺寸

[DialogContent](../../web/src/components/ui/dialog.tsx) 和 [AlertDialogContent](../../web/src/components/ui/alert-dialog.tsx) 在[公共样式](../../web/src/styles.css)中统一尺寸。普通表单和详情（含 [Modal](../../web/src/Modal.tsx)）宽 680px，确认框宽 448px，高度随内容变化。计划和日记编辑器、持久计划详情、回收站、博客历史和桌面端文本附件使用 `size="lg"`，宽 896px、高 704px。需要在不同内容间保持尺寸的 `Modal` 使用 `fixedHeight`，宽 680px、高 704px，标题栏固定。每一页的正文使用独立的 `modal-body` 滚动容器。页面只安排内部内容，不单独设置弹窗尺寸。

窗口较小时，弹窗四边至少留出 12px，长内容在弹窗内滚动。[图片和 PDF 预览、手机上的文本附件](chat.md#图片和文件)保留全屏显示。

在桌面、手机竖屏和横屏切换「编辑 MCP 服务」「自动生成标题」和标签表单，检查左右边界、滚动和保存。点正文或在里面滚动时弹窗应保持打开。点击或轻触弹窗两侧的窄遮罩，确认可以关闭且不会触发底下的操作。再从节日日历的当天详情打开日记，从回收站打开恢复表单，检查 Esc 只关闭最上层。分别打开带说明和不带说明的确认框，检查宽度及操作按钮。

## 共用的折叠区和下拉框

- 页内折叠区使用 [Collapsible](../../web/src/components/ui/collapsible.tsx)。面板负责按实际内容高度过渡，间距放在面板内部，避免开合时相邻内容跳动。需要保留编辑状态的内容可用 `keepMounted`。
- 普通单选使用 [SelectField](../../web/src/SelectField.tsx)，分组选择使用 [Select](../../web/src/components/ui/select.tsx)。[操作菜单](../../web/src/components/ui/dropdown-menu.tsx)、[弹出面板](../../web/src/components/ui/popover.tsx)和[模型自动补全](../../web/src/LlmBindingFields.tsx)共享 [styles.css](../../web/src/styles.css) 的 `popup-motion`，由 Base UI 提供实际弹出方向和开合状态。
- 日期、月份、日期时间和单独时分统一用 [DatePicker](../../web/src/DatePicker.tsx)，通过 `type` 切换 `date`、`month`、`datetime` 和 `time`。选择面板由 [RC Picker](https://github.com/react-component/picker) 提供，使用 Luxon 按北京时间处理，保留各表单的输入格式与日期范围。日记、人生地图标题旁的日期和单独时分用按钮触发同一弹层。人生地图通过 `dayNote` 标记小旗和节日，通过 `panelAction` 打开节日日历。常驻月历使用同一文件的 `CalendarPanel`，日期格可附加内容和读屏说明。弹窗或展开后才出现的日期字段使用 [LazyDatePicker](../../web/src/LazyDatePicker.tsx)。悬停或聚焦日期按钮、展开弹层时才请求[日历面板](../../web/src/datePickerPanel.ts)，节日日历直接并行加载面板和页面脚本。颜色选择参照[标签编辑器](../../web/src/TagDialog.tsx)的 `HexColorPicker`。
- 在[攒钱](savings.md)和[日记](diary.md)中切换年份和月份，检查闰年二月、返回本月和编辑改期后的显示。记账和写日记时禁选未来日期，「我的日记」浏览未来月份时显示空列表。新建持久计划后立即聚焦日期输入框或打开日期面板，正文加载完成时焦点应留在输入框或面板内。手输无效日期和早于开始日期的截止日，确认无法提交。用 Alt + ↓ 打开面板，方向键移动，回车选择，Esc 仅收起最内层。
- [下拉框测试](../../web/test/dropdowns.test.mjs)检查 JSX 中的原生下拉框和输入框的日期、时间、颜色选择类型。在 AI 聊天输入栏分别展开角色和模型菜单，确认选中项有标记，方向键可移动焦点，回车选中，Esc 关闭并保留原值。
- 在[定时聊天和多云日记](scheduled-tasks.md)、[每日任务过期设置](../../web/src/RecurringCutoffSettings.tsx)中展开时间选择器。确认两列都能看到当前值，Tab 切换列，方向键移动焦点，回车选中。点「完成」或按 Esc 只收起时间弹层，单独保存表单后刷新，核对时分。
- 在聊天侧栏连续切换「助手」，检查箭头和下方「更多」的位置。再从看板底部打开「更多输入选项」，在计划编辑器的「飞书提醒」内打开「提前提醒」，确认按 Esc 只关闭最内层。开启系统「减少动态效果」后重复操作，开合应立即完成。

## 已有方案和验证记录

- [AI 聊天「轨迹」1:1 还原计划](../AI-CHAT-TRAJECTORY-PLAN.md)记录 DeepSeek Harness 源码核对、事件采集、回放与验收样本。当前聊天行为见[聊天](chat.md)。
- [多云日记与角色解耦实施计划](../PI-ASSISTANT-PLAN.md)含设计提案和待确认项。当前行为见[聊天](chat.md)和[日记](diary.md)。
- [项目验证记录](../VERIFICATION.md)保留历次手动操作和截图，部分内容对应早期 Go / SQLite 实现。当前验收命令见[代码规范](../code-standards.md)。

## 维护参考文档

每页说明职责边界、权威数据来源、主要运行路径、状态转换、约束、失败行为和验证命令。链接到源文件并标明关键符号。跨模块的同一规则只在一处维护，其他页面链接引用。把提案与当前行为分开记录。

职责、接口、状态、兼容性或失败处理发生变化时，在同一提交中更新对应页面。只改变内部实现时，保持链接和符号有效即可。

## 审查变更

1. 从实际入口追踪受影响的子系统，核对基准版本与待审版本的调用方、读写路径和状态变化。
2. 对照设计页与实现，检查变更后的契约、源码链接和测试是否一致。
3. 核对运行证据能否证明所述行为，按[验收要求](../code-standards.md)报告结果和未验证项。
